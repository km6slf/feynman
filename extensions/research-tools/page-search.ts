import { appendFileSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

import { getAgentDir } from "@earendil-works/pi-coding-agent";

import { arrayValue, recordValue, stringValue } from "./science-database-utils.js";

const CONTEXT = 250, MAX_CHARS = 12_000;
const FIGURE = /[$€£¥]\s?\d|\d\s?(?:%|percent\b|basis points\b|(?:thousand|million|billion|trillion)\b)/gi;

/** Passages around a term, in page order. When they do not all fit, those with the most figures are kept. */
export function passages(page: string, terms: string[], maxChars = MAX_CHARS): { text: string; shown: number; total: number } {
	const text = page.toLowerCase(), ranges: { start: number; end: number }[] = [];
	const starts = terms.map((term) => term.trim().toLowerCase()).filter(Boolean).flatMap((term) => {
		const found: { start: number; end: number }[] = [];
		for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + term.length)) found.push({ start: at, end: at + term.length });
		return found;
	}).sort((left, right) => left.start - right.start);
	for (const match of starts) {
		const last = ranges.at(-1), start = Math.max(0, match.start - CONTEXT), end = Math.min(page.length, match.end + CONTEXT);
		// Long runs are split, so that one crowded section cannot use up all the room. The parts overlap, so that no sentence is cut.
		if (last && start <= last.end && end - last.start <= 1500) last.end = end;
		else ranges.push({ start, end });
	}
	const read = ranges.map(({ start, end }) => page.slice(start, end).replace(/\s+/g, " ").trim());
	const figures = read.map((passage) => passage.match(FIGURE)?.length ?? 0);
	const kept = new Set<number>();
	let size = 0;
	for (const index of read.map((_, index) => index).sort((left, right) => figures[right]! - figures[left]! || left - right)) {
		if (size + read[index]!.length > maxChars) continue;
		kept.add(index);
		size += read[index]!.length;
	}
	return { text: read.filter((_, index) => kept.has(index)).map((passage) => `…${passage}…`).join("\n\n"), shown: kept.size, total: read.length };
}

const cacheFolder = (): string => resolve(process.env.PI_WEB_ACCESS_CACHE_ROOT || getAgentDir(), "web-search-cache");

/** The complete pages behind a fetch. The tool shows the agent only parts of a long one. */
export function storedPages(id: string | undefined, cacheDir = cacheFolder()): { url: string; title?: string; content: string }[] {
	if (!id || !/^[\w-]+$/.test(id)) return [];
	try {
		return arrayValue(recordValue(JSON.parse(readFileSync(resolve(cacheDir, `${id}.json`), "utf8"))).urls).map(recordValue).flatMap(({ url, title, content, error }) =>
			typeof url === "string" && typeof content === "string" && !error ? [{ url, title: stringValue(title), content }] : []);
	} catch {
		return [];
	}
}

/** The pages fetched in the last day, by the id that `storedPages` takes. */
export function storedPageIds(cacheDir = cacheFolder()): string[] {
	try {
		return readdirSync(cacheDir).filter((name) => name.endsWith(".json") && Date.now() - statSync(resolve(cacheDir, name)).mtimeMs < DAY).map((name) => name.slice(0, -5));
	} catch {
		return [];
	}
}

/** The raw text of all recent fetches and searches of this Feynman home, and of the page-search log. */
export function readingRecord(cacheDir = cacheFolder(), log = searchLog()): string {
	const read = (path: string) => { try { return readFileSync(path, "utf8"); } catch { return ""; } };
	let names: string[] = [];
	try { names = readdirSync(cacheDir); } catch { /* Nothing has been fetched yet. */ }
	return [log, ...names.map((name) => resolve(cacheDir, name))].map(read).join("\n");
}

/**
 * A search for a common word in a long page returns the word without the text around it. This gives
 * the passages instead, from the page that pi-web-access stored, or undefined when nothing is missing.
 */
export function missingPassages(event: { toolName: string; input: Record<string, unknown>; content: { type: string; text?: string }[]; details?: unknown }, cacheDir = cacheFolder()): string | undefined {
	const { input } = event, details = recordValue(event.details), matches = Number(details.matchCount ?? 0);
	const terms = (Array.isArray(input.findText) ? input.findText : [input.findText]).filter((term): term is string => typeof term === "string");
	const length = event.content.reduce((sum, part) => sum + (part.text?.length ?? 0), 0);
	const id = stringValue(input.responseId), url = stringValue(details.url);
	if (event.toolName !== "get_search_content" || !terms.length || input.findMode === "fuzzy" || !id || !url || matches < 6 || length > matches * 200) return undefined;
	const { text, shown, total } = passages(storedPages(id, cacheDir).find((page) => page.url === url)?.content ?? "", terms);
	return shown ? `Passages with their surrounding text (${shown} of ${total}${shown < total ? "; those with the most figures" : ""}):\n\n${text}` : undefined;
}

type SearchEvent = Parameters<typeof missingPassages>[0];
const searchLog = (): string => resolve(getAgentDir(), "page-searches.jsonl");
const DAY = 86_400_000;

/** Records which words were searched in which page, so that "not disclosed" can be checked in a later session. */
export function logSearch(event: SearchEvent, path = searchLog()): void {
	const { findText } = event.input, details = recordValue(event.details), url = stringValue(details.url);
	const terms = (Array.isArray(findText) ? findText : [findText]).filter((term): term is string => typeof term === "string" && Boolean(term.trim()));
	if (event.toolName !== "get_search_content" || !terms.length || !url) return;
	try { appendFileSync(path, `${JSON.stringify({ at: Date.now(), url, terms, matches: Number(details.matchCount ?? 0) })}\n`); } catch { /* The log is a record; reading the page matters more. */ }
}

/** The terms searched in full pages in the last day, in lower case. */
export function searchedTerms(path = searchLog()): Set<string> {
	const terms = new Set<string>();
	try {
		for (const line of readFileSync(path, "utf8").split("\n").filter(Boolean)) {
			const entry = recordValue(JSON.parse(line));
			if (Date.now() - Number(entry.at) < DAY) for (const term of arrayValue(entry.terms)) terms.add(String(term).trim().toLowerCase());
		}
	} catch { /* No search has been recorded yet. */ }
	return terms;
}
