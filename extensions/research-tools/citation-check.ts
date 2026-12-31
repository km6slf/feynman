import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import { testableScienceDatabases } from "./science-databases.js";
import { arrayValue, formatText, recordValue, stringValue, withTimeout } from "./science-database-utils.js";
import { sourceKey } from "./source-text.js";

const MAX_DOI_LOOKUPS = 30;
// When arXiv is down, the fallback indexes look up at most 10 IDs per call.
const ARXIV_BATCH = 10;
const MAX_URL_CHECKS = 40;
const URL_TIMEOUT_MS = 15_000;
const REGISTER_PAUSE_MS = 1_500;
const SOURCES_HEADING = /^#{1,6}\s*(?:\d+\.\s*)?(?:sources|references|bibliography|also mentioned)\b/i;
const ARXIV_ID = /(?:arxiv\.org\/(?:abs|pdf|html)\/|alphaxiv\.org\/(?:abs|overview)\/|arxiv:\s*|10\.48550\/arxiv\.)(\d{4}\.\d{4,5})/i;
const DOI = /\b10\.\d{4,9}\/[^\s"'<>[\]{}|,;`]+/;
const LIST_ITEM = /^\s*(?:[-*+]|\[?\d+[.)\]])\s+/;

type SourceRecord = { title: string; authors: string[]; year?: string };
type Lookup = SourceRecord | "not_found" | "lookup_failed";
export type SourceEntry = { line: number; text: string; arxivId?: string; doi?: string; urls: string[]; hasUrl: boolean };

const words = (text: string): string[] =>
	text.replace(/<[^>]+>/g, " ").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** A title counts as complete only when all of its words appear in order. */
export function hasFullTitle(entry: string, title: string): boolean {
	const wanted = words(title).join("");
	return wanted.length > 0 && words(entry).join("").includes(wanted);
}

/** Separates the source lists from the text. A report can have two: Sources, and Also mentioned. */
function splitSources(markdown: string): { body: string; sources: { line: number; text: string }[] } {
	const body: string[] = [], sources: { line: number; text: string }[] = [];
	let inSources = false;
	for (const [index, text] of markdown.split("\n").entries()) {
		if (/^#{1,6}\s/.test(text)) {
			inSources = SOURCES_HEADING.test(text);
			if (inSources) continue;
		}
		if (inSources) sources.push({ line: index + 1, text });
		else body.push(text);
	}
	return { body: body.join("\n"), sources };
}

export function parseSourceEntries(markdown: string): SourceEntry[] {
	const entries: SourceEntry[] = [];
	for (const { line, text } of splitSources(markdown).sources) {
		if (LIST_ITEM.test(text)) entries.push({ line, text: text.trim(), urls: [], hasUrl: false });
		else if (text.trim() && /^\s+/.test(text) && entries.length) entries.at(-1)!.text += ` ${text.trim()}`;
	}
	return entries.map((entry) => {
		const arxivId = ARXIV_ID.exec(entry.text)?.[1];
		let doi = arxivId ? undefined : DOI.exec(entry.text)?.[0].replace(/[.*_:]+$/, "");
		// Keep balanced parentheses, which are legal in DOIs, but drop a Markdown link's closing one.
		while (doi?.endsWith(")") && doi.split(")").length > doi.split("(").length) doi = doi.slice(0, -1);
		const urls = (entry.text.match(/https?:\/\/[^\s<>"|]+/g) ?? []).map((url) => url.replace(/[)\].,;*_]+$/, (end) => (end.startsWith(")") && url.includes("(") ? ")" : "")));
		return { ...entry, arxivId, doi, urls, hasUrl: /https?:\/\//i.test(entry.text) || Boolean(arxivId ?? doi) };
	});
}

/**
 * A shortened title still uses the official title's words or names its authors. An entry whose own
 * words are mostly missing from the record probably cites another paper, or an invented one.
 */
function looksLikeAnotherPaper(entry: string, record: SourceRecord): boolean {
	const cited = new Set(words(entry.replace(/https?:\/\/\S+/g, " ")).filter((word) => word.length > 3 && !/^\d+$|^(?:arxiv|with|from|that|this|their|large|language|models?)$/.test(word)));
	const known = new Set(words([record.title, ...record.authors].join(" ")));
	return [...cited].filter((word) => known.has(word)).length < cited.size * 0.25;
}

type UrlState = "live" | "dead" | "not_opened";

async function openUrl(url: string): Promise<UrlState> {
	try {
		const { hostname } = new URL(url);
		// Citations point to public sites; never probe the local network.
		if (!hostname.includes(".") || /^[\d.]+$|:|\.(?:local|internal|lan|localhost)$/i.test(hostname)) return "not_opened";
		return await withTimeout(URL_TIMEOUT_MS, async (signal) => {
			const response = await fetch(url, { headers: { accept: "text/html,application/pdf;q=0.9,*/*;q=0.5", "user-agent": "Mozilla/5.0 (compatible; feynman-citation-check/1.0)" }, signal });
			await response.body?.cancel();
			return response.status === 404 || response.status === 410 ? "dead" : response.ok ? "live" : "not_opened";
		});
	} catch (error) {
		return recordValue((error as { cause?: unknown })?.cause).code === "ENOTFOUND" ? "dead" : "not_opened";
	}
}

async function openUrls(urls: string[]): Promise<Map<string, UrlState>> {
	const states = new Map<string, UrlState>();
	const queue = urls.slice(0, MAX_URL_CHECKS);
	await Promise.all(Array.from({ length: 6 }, async () => {
		for (let url = queue.shift(); url; url = queue.shift()) states.set(url, await openUrl(url));
	}));
	return states;
}

// Percentages, decimals, multipliers, model sizes and other counts. Bare integers below 100 and
// years are skipped: they are mostly list numbers, dates and prose.
const FIGURE = /(?<![\p{L}\p{N}.])(\d[\d,]*(?:\.\d+)?)\s?(%|\\?%|×|x(?![\p{L}\p{N}])|(?:[BMKbkm]|[Bb]illion|[Mm]illion|[Tt]housand)(?![\p{L}\p{N}]))?/gu;

export function figures(markdown: string): Map<string, string> {
	const found = new Map<string, string>();
	for (const line of splitSources(markdown).body.split("\n")) {
		const text = line.replace(/https?:\/\/\S+/g, " ").replace(/\barxiv[:\s]*\d{4}\.\d{4,5}(?:v\d+)?/gi, " ").replace(/\[\d+(?:\s*[,–-]\s*\d+)*\]/g, " ").replace(/\\times/g, "×");
		for (const match of text.matchAll(FIGURE)) {
			const value = match[1]!.replace(/,/g, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
			const unit = (match[2] ?? "").replace("\\", "").replace("×", "x").toLowerCase().replace("thousand", "k").replace(/^([bm])illion$/, "$1");
			if (!unit && !value.includes(".") && (Number(value) < 100 || /^(?:19|20)\d\d$/.test(value))) continue;
			const key = `${value}${unit}`;
			if (!found.has(key)) found.set(key, line.trim().slice(0, 300));
		}
	}
	return found;
}

/** Figures that one text states and another does not contain, grouped by the line that states them. */
function figuresMissingFrom(other: string, stated: string): [string, string[]][] {
	const kept = figures(other);
	// "50.0%" in a table header column and "50.0" in a cell are the same figure.
	const keptValues = new Set([...kept.keys()].map((key) => key.replace(/[^\d.]+$/, "")));
	// "$5.907B" and "5,907" in a table in millions are the same amount: the exact digits agree.
	const digits = (key: string) => key.replace(/[^\d]/g, "").replace(/0+$/, ""), keptDigits = new Set([...kept.keys()].map(digits));
	const byLine = new Map<string, string[]>();
	for (const [key, line] of figures(stated)) {
		if (/[bmk]$/.test(key) && digits(key).length > 3 && keptDigits.has(digits(key))) continue;
		if (kept.has(key) || keptValues.has(key.replace(/[^\d.]+$/, ""))) continue;
		byLine.set(line, [...(byLine.get(line) ?? []), key]);
	}
	return [...byLine];
}

/** Figures the baseline states that the current file no longer contains. */
export const droppedFigures = (baseline: string, current: string): { figures: string[]; baselineText: string }[] =>
	figuresMissingFrom(current, baseline).map(([baselineText, dropped]) => ({ figures: dropped, baselineText }));

/** Figures in the artifact that nobody recorded in the evidence file, so nobody checked them. */
export const uncheckedFigures = (markdown: string, evidence: string): { figures: string[]; text: string }[] =>
	figuresMissingFrom(evidence, markdown).map(([text, unchecked]) => ({ figures: unchecked, text }));

/** Entries in the baseline's source lists that the current lists no longer hold, under any link or title. */
export const droppedSources = (baseline: string, current: string): string[] => droppedEntries(baseline, current).map(({ text }) => text.slice(0, 300));

/** Papers that a draft cites only in its text, as "[survey arXiv 2510.12164]", and never lists. They get lost most easily. */
function onlyInText(markdown: string): SourceEntry[] {
	const { body } = splitSources(markdown), listed = new Set(parseSourceEntries(markdown).map(({ arxivId }) => arxivId));
	const ids = [...body.matchAll(/\barxiv(?:\.org\/(?:abs|pdf|html)\/|\s*:\s*|\s+)(\d{4}\.\d{4,5})(?!\d)/gi)].map((match) => match[1]!);
	return [...new Set(ids)].filter((id) => !listed.has(id)).map((arxivId) => ({ line: 0, text: `arXiv:${arxivId}`, arxivId, urls: [], hasUrl: true }));
}

function droppedEntries(baseline: string, current: string): SourceEntry[] {
	const titleWords = (text: string) => new Set(words(text.replace(/https?:\/\/\S+/g, " ")).filter((word) => word.length > 3 && !/^\d+$|^arxiv$/.test(word)));
	const keys = (entry: SourceEntry) => [entry.arxivId, entry.doi?.toLowerCase(), ...entry.urls.map(sourceKey)].filter(Boolean);
	const kept = parseSourceEntries(current), keptKeys = new Set(kept.flatMap(keys)), keptWords = kept.map(({ text, arxivId }) => ({ words: titleWords(text), arxivId }));
	return [...parseSourceEntries(baseline), ...onlyInText(baseline).filter(({ arxivId }) => !current.includes(arxivId!))].filter((entry) => {
		// Without a link, only the title tells two studies apart: the venue and its site stand in many entries.
		const wanted = [...titleWords(entry.hasUrl ? entry.text : titlePart(entry.text))];
		return !keys(entry).some((key) => keptKeys.has(key)) && !(wanted.length > 2 && keptWords.some((other) => !(entry.arxivId && other.arxivId) && wanted.filter((word) => other.words.has(word)).length >= wanted.length * (entry.arxivId || !entry.hasUrl ? 0.85 : 0.6)));
	});
}

const wordsOf = (text: string) => [...new Set(words(text.replace(/https?:\/\/\S+/g, " ")).filter((word) => word.length > 3 && !/^\d+$|^(?:arxiv|with|from|findings|neurips|iclr|icml|emnlp)$/.test(word)))];

/** The title that a page gives itself. The ACL Anthology has one for each PDF at the address without ".pdf". */
async function pageTitle(url: string): Promise<string | undefined> {
	const address = /^https?:\/\/aclanthology\.org\//i.test(url) ? url.replace(/\.pdf$/i, "/") : url;
	try {
		const { hostname } = new URL(address);
		if (!hostname.includes(".") || /^[\d.]+$|:|\.(?:local|internal|lan|localhost)$/i.test(hostname)) return undefined;
		return await withTimeout(URL_TIMEOUT_MS, async (signal) => {
			const response = await fetch(address, { headers: { accept: "text/html", "user-agent": "Mozilla/5.0 (compatible; feynman-citation-check/1.0)" }, signal });
			if (!response.ok || !/html/i.test(response.headers.get("content-type") ?? "")) { await response.body?.cancel(); return undefined; }
			return /<title[^>]*>([^<]+)/i.exec((await response.text()).slice(0, 200_000))?.[1]?.replace(/\s+/g, " ").trim();
		});
	} catch { return undefined; }
}

/** Dropped sources that exist under the title the draft gave: nobody may remove them as unconfirmed. */
/** The registered title of a paper whose own page shows an error or a check for robots. Title and first author both have to agree. */
async function registeredTitle(entry: string, attempts = 2): Promise<string | undefined> {
	const text = entry.replace(LIST_ITEM, "").replace(/https?:\/\/\S+/g, " "), author = /\p{Lu}[\p{L}'’-]+/u.exec(text)?.[0]?.toLowerCase();
	const wanted = text.split(/\s[—–-]\s/).map(wordsOf).sort((left, right) => right.length - left.length)[0] ?? [];
	if (!author || wanted.length < 2) return undefined;
	try {
		return await withTimeout(URL_TIMEOUT_MS, async (signal) => {
			const response = await fetch(`https://api.crossref.org/works?rows=5&select=title,author&query.bibliographic=${encodeURIComponent(text.replace(/\s+/g, " ").trim().slice(0, 300))}`, { signal });
			if (!response.ok) { await response.body?.cancel(); throw new Error(`HTTP ${response.status}`); }
			return arrayValue(recordValue(recordValue(await response.json()).message).items).map(recordValue).flatMap((item) => {
				const title = stringValue(arrayValue(item.title)[0]), known = new Set(words(title ?? ""));
				const byAuthor = arrayValue(item.author).some((person) => stringValue(recordValue(person).family)?.toLowerCase() === author);
				return title && byAuthor && wanted.filter((word) => known.has(word)).length >= Math.max(2, wanted.length * 0.7) ? [title] : [];
			})[0];
		});
	} catch {
		// The register refuses some of several requests at the same moment.
		if (attempts <= 1) return undefined;
		await new Promise((done) => setTimeout(done, REGISTER_PAUSE_MS));
		return registeredTitle(entry, attempts - 1);
	}
}

/** The part of a source entry with the most words, without what stands in brackets. */
const titlePart = (entry: string) => entry.replace(LIST_ITEM, "").replace(/\([^)]*\)/g, " ").split(/\s[—–-]\s/).sort((left, right) => wordsOf(right).length - wordsOf(left).length)[0]?.trim() ?? "";

/** "Kinetics: Rethinking Test-Time Scaling Laws (NeurIPS 2025) — proceedings.neurips.cc" has no link and no author. Then nearly the whole title has to agree. */
async function titleInIndexes(entry: string): Promise<string | undefined> {
	const part = titlePart(entry);
	// "LLMs" is written out in many titles.
	const wanted = wordsOf(part).filter((word) => word !== "llms");
	if (wanted.length < 4) return undefined;
	const search = (source: "crossref" | "arxiv") => testableScienceDatabases.scienceDatabaseSearch({ source, query: part }).then((result) => arrayValue(result.results).slice(0, 5).map((item) => toRecord(item)?.title), () => []);
	for (const source of ["crossref", "arxiv"] as const) {
		const found = (await search(source)).find((title) => { const known = new Set(words(title ?? "")); return wanted.filter((word) => known.has(word) || known.has(word.replace(/s$/, ""))).length >= wanted.length * 0.9; });
		if (found) return found;
	}
	return undefined;
}

async function realAmongDropped(dropped: SourceEntry[]): Promise<{ entry: string; foundTitle: string }[]> {
	const unique = (values: (string | undefined)[]) => [...new Set(values.filter((value): value is string => Boolean(value)))];
	const linkOnly = dropped.filter((entry) => !entry.arxivId && !entry.doi && entry.urls.length).slice(0, MAX_URL_CHECKS);
	const noLink = dropped.filter((entry) => !entry.arxivId && !entry.doi && !entry.urls.length).slice(0, MAX_URL_CHECKS);
	const [arxiv, dois, titles] = await Promise.all([
		lookUpArxiv(unique(dropped.map((entry) => entry.arxivId))), lookUpDois(unique(dropped.map((entry) => entry.doi))),
		Promise.all([...noLink.map(async (entry) => [entry, await titleInIndexes(entry.text)] as const), ...linkOnly.map(async (entry) => {
			const title = await pageTitle(entry.urls[0]!), known = new Set(words(title ?? "")), cited = wordsOf(entry.text);
			return [entry, title && cited.filter((word) => known.has(word)).length >= Math.max(1, cited.length * 0.3) ? title : await registeredTitle(entry.text)] as const;
		})]).then((pairs) => new Map(pairs)),
	]);
	return dropped.flatMap((entry) => {
		const record = entry.arxivId ? arxiv.get(entry.arxivId) : entry.doi ? dois.get(entry.doi) : undefined, cited = wordsOf(entry.text);
		const title = record && typeof record === "object" ? (looksLikeAnotherPaper(entry.text, record) ? undefined : record.title) : titles.get(entry);
		const known = new Set(words(title ?? ""));
		// Titles of linked pages were compared above. A registered title agrees with the entry in more ways than this count.
		if (!title || !record && !linkOnly.includes(entry) && !noLink.includes(entry) && cited.filter((word) => known.has(word)).length < Math.max(1, cited.length * 0.3)) return [];
		return [{ entry: entry.text.slice(0, 300), foundTitle: title }];
	});
}

/** A paper with a title like the cited one, for dropped sources whose own link proves nothing. It may be another paper. */
async function similarPaper(entry: string): Promise<string | undefined> {
	const cited = wordsOf(entry.replace(LIST_ITEM, "").split(/\s[—–]\s/)[0]!.replace(/\([^)]*\)/g, " "));
	if (cited.length < 2) return undefined;
	try {
		const result = await testableScienceDatabases.scienceDatabaseSearch({ source: "openalex", query: cited.join(" ") });
		return arrayValue(result.results).slice(0, 5).map((item) => toRecord(item)?.title).find((title) => { const known = new Set(words(title ?? "")); return cited.filter((word) => known.has(word)).length >= Math.max(2, cited.length * 0.7); });
	} catch { return undefined; }
}

/**
 * Sources that are still listed, while the text no longer says anything about them. A verifier could not open a study,
 * deleted its findings in five places and left its entry in the list, where nobody misses them.
 */
function silentEntries(baseline: string, current: string): SourceEntry[] {
	const bodyOf = (markdown: string) => { const list = new Set(splitSources(markdown).sources.map(({ line }) => line)); return markdown.split("\n").filter((_, index) => !list.has(index + 1)).join("\n"); };
	const before = bodyOf(baseline), now = bodyOf(current), listed = parseSourceEntries(current);
	return parseSourceEntries(baseline).filter((entry) => {
		const author = /\p{Lu}[\p{L}'’-]+/u.exec(entry.text.replace(LIST_ITEM, ""))?.[0], same = listed.find((other) => other.urls.some((url) => entry.urls.some((own) => sourceKey(own) === sourceKey(url))) || Boolean(entry.arxivId) && other.arxivId === entry.arxivId || !entry.hasUrl && other.text.replace(LIST_ITEM, "") === entry.text.replace(LIST_ITEM, ""));
		if (!author || !same || !new RegExp(`\\b${author}\\b`, "u").test(before) || new RegExp(`\\b${author}\\b`, "u").test(now)) return false;
		const number = /^\s*\[?(\d+)/.exec(same.text)?.[1];
		const cited = number !== undefined && [...now.matchAll(/\[(\d+(?:\s*[,–-]\s*\d+)*)\](?!\()/g)].some(([, list]) => list!.split(/\s*,\s*/).some((part) => { const [from, to = from] = part.split(/\s*[–-]\s*/).map(Number); return Number(number) >= from! && Number(number) <= to!; }));
		return !cited && !entry.urls.some((url) => now.includes(url.replace(/^https?:\/\//, ""))) && !(entry.arxivId && now.includes(entry.arxivId));
	});
}

/** Sources of an earlier draft that exist and that the current source lists no longer hold, or that the text no longer mentions. */
export async function droppedRealSources(baseline: string | undefined, current: string): Promise<{ entry: string; foundTitle: string }[]> {
	const lost = baseline === undefined ? [] : droppedEntries(baseline, current), entries = parseSourceEntries(current);
	const silent = baseline === undefined ? [] : await realAmongDropped(silentEntries(baseline, current));
	return [...silent, ...lost.length ? (await realAmongDropped(lost)).filter(({ foundTitle }) => {
		// Another copy of the same paper is listed: versions often keep the part before the colon and change the rest.
		if (entries.some(({ text }) => hasFullTitle(text, foundTitle))) return false;
		const name = foundTitle.split(":")[0]!;
		return !(foundTitle.includes(":") && words(name).length >= 2 && entries.some(({ text }) => hasFullTitle(text, name)));
	}) : []];
}

function toRecord(value: unknown): SourceRecord | undefined {
	const record = recordValue(value);
	const title = stringValue(record.title);
	if (!title) return undefined;
	const year = [record.published, record.publicationDate, record.year, record.publicationYear].map((item) => String(item ?? "").slice(0, 4)).find((item) => /^\d{4}$/.test(item));
	return { title, authors: arrayValue(record.authors).map((author) => stringValue(author) ?? stringValue(recordValue(author).name)).filter((name): name is string => Boolean(name)).slice(0, 3), ...(year ? { year } : {}) };
}

async function lookUpArxiv(ids: string[]): Promise<Map<string, Lookup>> {
	const found = new Map<string, Lookup>();
	for (let start = 0; start < ids.length; start += ARXIV_BATCH) {
		const batch = ids.slice(start, start + ARXIV_BATCH);
		try {
			const result = await testableScienceDatabases.scienceDatabaseSearch({ source: "arxiv", query: batch.join(",") });
			const missing = new Set(arrayValue(result.not_found).map((id) => String(id).replace(/v\d+$/, "")));
			for (const item of arrayValue(result.results)) {
				// Fallback indexes carry the arXiv ID in other fields, so match on any of them.
				const id = batch.find((candidate) => JSON.stringify(item).includes(candidate));
				const record = toRecord(item);
				if (id && record) found.set(id, record);
			}
			// Only arXiv itself can say that an arXiv ID does not exist.
			for (const id of batch) if (!found.has(id)) found.set(id, missing.has(id) && result.source === "arxiv" ? "not_found" : "lookup_failed");
		} catch {
			for (const id of batch) found.set(id, "lookup_failed");
		}
	}
	return found;
}

async function lookUpDois(dois: string[]): Promise<Map<string, Lookup>> {
	const found = new Map<string, Lookup>();
	for (const [index, doi] of dois.entries()) {
		if (index >= MAX_DOI_LOOKUPS) { found.set(doi, "lookup_failed"); continue; }
		try {
			const result = await testableScienceDatabases.scienceDatabaseSearch({ source: "crossref", query: doi });
			found.set(doi, toRecord(arrayValue(result.results)[0]) ?? "not_found");
		} catch {
			found.set(doi, "lookup_failed");
		}
	}
	return found;
}

export async function checkCitations(markdown: string, baseline?: string, evidence?: string): Promise<Record<string, unknown>> {
	const entries = parseSourceEntries(markdown);
	const unique = (values: (string | undefined)[]) => [...new Set(values.filter((value): value is string => Boolean(value)))];
	// arXiv and DOI entries are settled by their index record; the rest have only their link.
	const linkOnly = entries.filter((entry) => !entry.arxivId && !entry.doi);
	const [arxiv, dois, urlStates] = await Promise.all([
		lookUpArxiv(unique(entries.map((e) => e.arxivId))), lookUpDois(unique(entries.map((e) => e.doi))), openUrls(unique(linkOnly.flatMap((e) => e.urls))),
	]);
	const titleProblems: Record<string, unknown>[] = [], notFound: Record<string, unknown>[] = [], notChecked: Record<string, unknown>[] = [];
	let matched = 0;
	for (const entry of entries) {
		const id = entry.arxivId ? `arXiv:${entry.arxivId}` : entry.doi;
		if (!id) continue;
		const record = entry.arxivId ? arxiv.get(entry.arxivId) : dois.get(entry.doi!);
		const row = { line: entry.line, id, entry: entry.text };
		if (record === "not_found") notFound.push(row);
		else if (!record || record === "lookup_failed") notChecked.push(row);
		else if (hasFullTitle(entry.text, record.title)) matched += 1;
		else titleProblems.push({ ...row, ...(looksLikeAnotherPaper(entry.text, record) ? { possiblyDifferentPaper: true } : {}), officialTitle: record.title, officialAuthors: record.authors, officialYear: record.year });
	}
	const missingUrl = entries.filter((entry) => !entry.hasUrl).map(({ line, text }) => ({ line, entry: text }));
	const linkProblems = (state: UrlState) => linkOnly.flatMap(({ line, text, urls }) => urls.filter((url) => (urlStates.get(url) ?? "not_opened") === state).map((url) => ({ line, url, entry: text })));
	const deadUrls = linkProblems("dead"), notOpenedUrls = linkProblems("not_opened");
	const dropped = baseline === undefined ? undefined : droppedFigures(baseline, markdown);
	const lost = baseline === undefined ? [] : droppedEntries(baseline, markdown), droppedButReal = await droppedRealSources(baseline, markdown);
	const lostSources = await Promise.all(lost.map(({ text }) => text.slice(0, 300)).filter((text) => !droppedButReal.some(({ entry }) => entry === text)).slice(0, 20)
		.map(async (entry) => { const similar = await similarPaper(entry); return similar ? { entry, similarPaper: similar } : { entry }; }));
	const unchecked = evidence === undefined ? undefined : uncheckedFigures(markdown, evidence);
	const ok = entries.length > 0 && !titleProblems.length && !notFound.length && !missingUrl.length && !deadUrls.length && !notChecked.length && !notOpenedUrls.length && !dropped?.length && !droppedButReal.length && !unchecked?.length;
	return {
		ok,
		sourcesListed: entries.length,
		titlesMatched: matched,
		...(entries.length ? {} : { note: "No Sources or References list was found in this file, so no titles were checked." }),
		titleProblems, notFound, deadUrls, notOpenedUrls, notChecked, missingUrl,
		...(dropped ? { droppedFigures: dropped } : {}),
		...(baseline === undefined ? {} : { droppedSources: lostSources, droppedButReal }),
		...(unchecked ? { uncheckedFigures: unchecked } : {}),
		nextSteps: [
			...(titleProblems.length ? ["titleProblems: if officialTitle is the paper you meant, write it in full in that entry. If it is a different paper (likely where possiblyDifferentPaper is set), search for the cited title. If no such paper exists, remove the source and every claim that depends only on it."] : []),
			...(notFound.length ? ["notFound: the identifier does not exist. Search for the cited title and use the real record. If no such paper exists, remove the source and every claim that depends only on it."] : []),
			...(deadUrls.length ? ["deadUrls: the page does not exist. Search for the title. If no such source exists, remove it and every claim that depends only on it."] : []),
			...(notOpenedUrls.length ? ["notOpenedUrls: the page was blocked or did not load, so this check could not show that the source exists. Open it with fetch_content or find the same title and author with a search. If neither works, remove the source and every claim that depends only on it."] : []),
			...(notChecked.length ? ["notChecked: the index did not answer. This says nothing about the source; run the check again or confirm it in another index."] : []),
			...(missingUrl.length ? ["missingUrl: add the direct URL."] : []),
			...(dropped?.length ? ["droppedFigures: restore each figure unless the evidence file shows the full source contradicts it or does not contain it, or that the source does not exist. List every figure you leave out, with that reason, in the provenance file."] : []),
			...(droppedButReal.length ? ["droppedButReal: these sources exist; this check just found their titles. Do not remove a source because it was not opened. Open it, keep what the draft says about it if the source supports it, and list it again with its link. If only its existence is confirmed, list it under `## Also mentioned`."] : []),
			...(lostSources.length ? ["droppedSources: the draft listed these and this file does not. If the text still names one and you confirmed that it exists, list it with its link under a `## Also mentioned` heading. Where similarPaper is given, look that paper up: if it is the one the draft meant, restore the source and what the draft says about it. Leave out sources that do not exist or that nothing mentions."] : []),
			...(unchecked?.length ? ["uncheckedFigures: the evidence file has no row for these figures. Open each source, copy the sentence that states the figure into the evidence file, and correct the artifact if the source says something else. Do not add a row without a quote from the source."] : []),
		],
	};
}

export function registerCitationCheckTool(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "feynman_citation_check",
		label: "Citation Check",
		description: "Check a Markdown research artifact on disk. Compares every arXiv and DOI entry in its Sources list with the official title, finds identifiers and links that do not exist and sources without a URL, and, when given the earlier draft as baseline_path, lists every figure (percentages, multipliers, sizes, scores) and source that disappeared since that draft. With evidence_path, also lists figures that have no row in the evidence file. Read-only.",
		promptSnippet: "Check source titles against arXiv and Crossref, and list figures lost since an earlier draft.",
		parameters: Type.Object({
			path: Type.String({ description: "Markdown file to check, relative to the workspace." }),
			baseline_path: Type.Optional(Type.String({ description: "Earlier draft to compare figures with, such as outputs/.drafts/<slug>-draft.md." })),
			evidence_path: Type.Optional(Type.String({ description: "The verifier's evidence file, such as outputs/.drafts/<slug>-evidence.md." })),
		}),
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const read = (path: string) => readFile(resolve(ctx?.cwd ?? process.cwd(), path), "utf8");
			const result = await checkCitations(await read(params.path), params.baseline_path ? await read(params.baseline_path) : undefined, params.evidence_path ? await read(params.evidence_path) : undefined);
			return { content: [{ type: "text", text: formatText(result) }], details: result };
		},
	});
}
