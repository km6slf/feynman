import { readFileSync } from "node:fs";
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

/**
 * A search for a common word in a long page returns the word without the text around it. This gives
 * the passages instead, from the page that pi-web-access stored, or undefined when nothing is missing.
 */
export function missingPassages(event: { toolName: string; input: Record<string, unknown>; content: { type: string; text?: string }[]; details?: unknown }, cacheDir = resolve(process.env.PI_WEB_ACCESS_CACHE_ROOT || getAgentDir(), "web-search-cache")): string | undefined {
	const { input } = event, details = recordValue(event.details), matches = Number(details.matchCount ?? 0);
	const terms = (Array.isArray(input.findText) ? input.findText : [input.findText]).filter((term): term is string => typeof term === "string");
	const length = event.content.reduce((sum, part) => sum + (part.text?.length ?? 0), 0);
	const id = stringValue(input.responseId), url = stringValue(details.url);
	if (event.toolName !== "get_search_content" || !terms.length || input.findMode === "fuzzy" || !id || !/^[\w-]+$/.test(id) || !url || matches < 6 || length > matches * 200) return undefined;
	try {
		const stored = recordValue(JSON.parse(readFileSync(resolve(cacheDir, `${id}.json`), "utf8")));
		const page = arrayValue(stored.urls).map(recordValue).find((entry) => entry.url === url)?.content;
		if (typeof page !== "string") return undefined;
		const { text, shown, total } = passages(page, terms);
		return shown ? `Passages with their surrounding text (${shown} of ${total}${shown < total ? "; those with the most figures" : ""}):\n\n${text}` : undefined;
	} catch {
		return undefined;
	}
}
