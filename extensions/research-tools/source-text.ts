import { resolve } from "node:path";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { figuresInstead, figuresOnOpening } from "./figure-search.js";
import { keepPages, logSearch, missingPassages, storedPages } from "./page-search.js";
import { arrayValue, recordValue, stringValue } from "./science-database-utils.js";

export type ReadAs = "index record" | "page" | "file";
export type SourceText = { source: string; title?: string; titleIsOfficial?: boolean; authors?: string[]; published?: string; readAs: ReadAs; text: string };

const MAX_CHARS = 30_000_000;
const TRACKING_PARAMETER = /^(?:utm_\w+|gclid|fbclid|ref|source)$/i;

/** One key per source, so that abs, pdf, html and DOI links to the same paper match. */
export function sourceKey(source: string): string {
	const value = source.trim();
	const arxiv = /(?:arxiv\.org\/(?:abs|pdf|html)\/|alphaxiv\.org\/(?:abs|overview)\/|^arxiv:\s*|10\.48550\/arxiv\.|^)(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?(?:[?#].*)?$/i.exec(value);
	if (arxiv) return `arxiv:${arxiv[1]}`;
	const doi = /^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)$/i.exec(value)?.[1];
	if (doi) return `doi:${decode(doi).toLowerCase().replace(/[.,;]+$/, "")}`;
	try {
		const url = new URL(value);
		if (!/^https?:$/.test(url.protocol)) return value;
		for (const name of [...url.searchParams.keys()]) if (TRACKING_PARAMETER.test(name)) url.searchParams.delete(name);
		url.searchParams.sort();
		return `${url.hostname.replace(/^www\./, "")}${decode(url.pathname).replace(/\/+$/, "")}${url.search}`;
	} catch {
		return `file:${value}`;
	}
}

/** "Annual report 2026: https://…" or "page title (https://…)" is the address in it, when there is just one. */
export function onlyAddress(source: string): string {
	const value = source.trim(), found = /\s/.test(value) ? [...new Set([...value.matchAll(/https?:\/\/[^\s<>"'\]]+/g)].map(([url]) => {
		const clean = url.replace(/[.,;:]+$/, "");
		return clean.endsWith(")") && !clean.includes("(") ? clean.slice(0, -1) : clean;
	}))] : [];
	return found.length === 1 ? found[0]! : value;
}

function decode(text: string): string {
	try { return decodeURIComponent(text); } catch { return text; }
}

const HTML_TAG = /<\/?(?:table|t[rdh]|tbody|thead|tfoot|col|colgroup|font|span|div|p|br|hr|b|i|u|a|em|strong|su[bp]|img|[uo]l|li|h[1-6])(?:\s+[a-z-]+=[^<>]*|\s*)\/?>/gi;

/** Blanks the HTML that some pages keep around table cells, without moving the text. */
export const withoutTags = (text: string): string => text.replace(HTML_TAG, (tag) => " ".repeat(tag.length));

/**
 * Text reduced to letters, digits, and the marks that change a number, with the position of each
 * kept character. Quotes then match across line wraps, Markdown, LaTeX and typographic marks.
 */
export function comparable(text: string): { value: string; positions: number[] } {
	let value = "";
	const positions: number[] = [];
	const source = withoutTags(text).replace(/\\times/g, "×     ").replace(/\]\((?:https?:|\/|#)[^)\s]*\)/g, (link) => " ".repeat(link.length));
	for (let index = 0; index < source.length; index += 1) {
		const code = source.codePointAt(index)!;
		const char = String.fromCodePoint(code);
		if (char === "." || char === ",") {
			// Keep a decimal point; drop thousands separators and sentence punctuation.
			if (char === "." && /\d/.test(source[index - 1] ?? "") && /\d/.test(source[index + 1] ?? "")) { value += "."; positions.push(index); }
			continue;
		}
		for (const part of (char === "×" ? "x" : char.normalize("NFKD")).toLowerCase()) {
			if (/[\p{L}\p{N}%]/u.test(part)) { value += part; for (let unit = 0; unit < part.length; unit += 1) positions.push(index); }
		}
		if (char.length > 1) index += 1;
	}
	return { value, positions };
}

/**
 * arXiv HTML pages give each formula twice, as text and as LaTeX: "+0.67+0.67 points", "±5\\pm 5".
 * Keeps one of two adjacent copies. A copy has to be a whole number or formula, so 1010 stays 1010.
 */
function withoutFormulaCopies(text: string): { value: string; positions: number[] } {
	const raw = text.replace(/\\(?!times)[a-zA-Z]+/g, (command) => " ".repeat(command.length));
	const { value, positions } = comparable(raw);
	const digit = (char: string | undefined) => /\d/.test(char ?? "");
	const copyLength = (start: number): number => {
		if (digit(value[start]) && /[\d.]/.test(value[start - 1] ?? "") && positions[start - 1]! >= positions[start]! - 1) return 0;
		for (let size = Math.min(80, Math.floor((value.length - start) / 2)); size > 0; size -= 1) {
			const second = start + size, end = second + size;
			if (value[start] !== value[second] || value.slice(start, second) !== value.slice(second, end) || !/\d/.test(value.slice(start, second))) continue;
			const between = text.slice(positions[second - 1]! + 1, positions[second]!);
			const latex = between.includes("\\");
			if (!latex && (size < 2 || /[\s/:.–]/.test(between) || between.includes("-") && !/[−-]/.test(text[positions[start]! - 1] ?? ""))) continue;
			if (!between && digit(value[second - 1]) && digit(value[second])) continue;
			if (digit(value[end - 1]) && digit(value[end]) && positions[end] === positions[end - 1]! + 1) continue;
			return size;
		}
		return 0;
	};
	let kept = "";
	const keptPositions: number[] = [];
	for (let index = 0; index < value.length;) {
		const size = copyLength(index);
		const until = index + (size || 1);
		kept += value.slice(index, until);
		keptPositions.push(...positions.slice(index, until));
		index = until + size;
	}
	return { value: kept, positions: keptPositions };
}

/** Finds a quote in text. An ellipsis may stand for omitted words; every part must appear, in order. */
export function findQuote(text: string, quote: string): { start: number; end: number } | undefined {
	return findParts(text, quote, comparable) ?? (/\d/.test(quote) ? findParts(text, quote, withoutFormulaCopies) : undefined);
}

const TOKEN = /\p{L}+|\d+(?:,\d{3})*(?:\.\d+)?/gu;
const ELLIPSIS = /\s*(?:\[\s*(?:\.{3}|…)\s*\]|\.{3,}|…)\s*/;
const isNumber = (token: string) => /^\d/.test(token);
/** A cell of a table: a figure, or a mark that there is none, such as "NP" for "not provided". */
const isCell = (token: string) => isNumber(token) || /^(?:np|nm|nr|na)$/.test(token);

/**
 * The table rows that a quote copies with some columns left out, such as "Net sales 706,413 674,538" from a row that
 * gives the quarter first. Only figures may be missing, and only next to another figure.
 */
export function findRows(text: string, quote: string): { start: number; end: number } | undefined {
	const read = (part: string) => [...withoutTags(part).replace(/\\/g, " ").matchAll(TOKEN)].map((match) => ({ token: match[0].toLowerCase().replace(/,/g, ""), start: match.index, end: match.index + match[0].length }));
	const wanted = read(quote);
	if (wanted.length > 200 || wanted.filter(({ token }) => isNumber(token)).length < 2 || !wanted[0] || isNumber(wanted[0].token)) return undefined;
	const tokens = read(text);
	for (let first = 0; first < tokens.length; first += 1) {
		if (tokens[first]!.token !== wanted[0].token) continue;
		let at = first, next = 1;
		for (let skipped = 0; next < wanted.length && at + 1 < tokens.length; ) {
			const here = tokens[at + 1]!;
			if (here.token === wanted[next]!.token) { at += 1; next += 1; skipped = 0; }
			// A row of up to a dozen columns; the label before the first figure must be complete.
			else if (isCell(here.token) && (isCell(wanted[next]!.token) || isCell(wanted[next - 1]!.token)) && skipped < 12) { at += 1; skipped += 1; }
			else break;
		}
		if (next === wanted.length) return { start: tokens[first]!.start, end: tokens[at]!.end + (/^\s?%/.exec(text.slice(tokens[at]!.end, tokens[at]!.end + 2))?.[0].length ?? 0) };
	}
	return undefined;
}

/** Rows as in findRows, joined with "…" in the order of the page. `rows` gives each complete row as the source has it. */
export function findJoinedRows(text: string, quote: string): { start: number; end: number; rows: string[] } | undefined {
	const parts = quote.split(ELLIPSIS).map((part) => part.trim()).filter(Boolean);
	return rowsInOrder(text, parts) ?? rowsInOrder(text, parts.flatMap(tableRows));
}

/** The rows of a table that were copied without a mark between them; a sentence stays as it is. The heading of the columns is left out: the page gives it. */
function tableRows(part: string): string[] {
	const rows = part.replace(/^\d\d Weeks Ended(?: \d{1,2}\/\d{1,2}\/\d{4})+\s+/i, "").split(/(?<=(?:\d|%\)?|\bNP))\s+(?=\p{Lu}(?!P\b))/u);
	return rows.every((row) => /^\p{Lu}/u.test(row) && (row.replace(/^[^\d$]*/, "").match(/\d[\d,.]*/g) ?? []).length > 1 && !/\d[\d,.%)]*\s+\p{Ll}/u.test(row)) ? rows : [part];
}

function rowsInOrder(text: string, parts: string[]): { start: number; end: number; rows: string[] } | undefined {
	const rows: string[] = [];
	if (parts.length > 12) return undefined;
	let from = 0, start = -1;
	for (const part of parts) {
		// A short part, such as "Net sales", could be found anywhere.
		if (parts.length > 1 && comparable(part).value.length < 12) return undefined;
		const rest = text.slice(from), at = findQuote(rest, part) ?? findRows(rest, part);
		if (!at) return undefined;
		rows.push(withoutTags(rest.slice(at.start, at.end)).replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim());
		if (start < 0) start = from + at.start;
		from += at.end;
	}
	return rows.length ? { start, end: from, rows } : undefined;
}

/** The passage that holds most of the figures a quote lacks, at least half of them. */
export function passageWithFigures(text: string, figures: string[]): string | undefined {
	const wanted = [...new Set(figures.map((figure) => /\d[\d,.]*\d|\d/.exec(figure)?.[0] ?? "").filter((figure) => figure.replace(/\D/g, "").length > 2))];
	const plain = withoutTags(text).replace(/\s+/g, " ");
	const has = (part: string) => wanted.filter((figure) => part.includes(figure)).length;
	let best = "", most = Math.ceil(wanted.length / 2) - 0.5;
	for (const figure of wanted) for (let at = plain.indexOf(figure), tries = 0; at >= 0 && tries < 50; at = plain.indexOf(figure, at + 1), tries += 1) {
		const part = plain.slice(Math.max(0, at - 120), at + 180), count = has(part);
		if (count > most) { best = part; most = count; }
	}
	return best.trim() || undefined;
}

/** The passage where a quote that does not match starts like the text, so that it can be copied exactly. */
export function nearestPassage(text: string, quote: string): string | undefined {
	const size = Math.min(400, quote.length + 80), begins = passageWithSameBeginning(text, quote, size);
	// A row of a table is known by its figures, and its first words can occur in many places.
	const figures = [...new Set(quote.match(/\d[\d,.]{2,}\d/g) ?? [])], shared = (part: string) => figures.filter((figure) => part.includes(figure)).length;
	if (figures.length < 2 || (begins && shared(begins) * 2 >= figures.length)) return begins;
	const plain = withoutTags(text).replace(/\s+/g, " ");
	let best = "", most = Math.max(1, shared(begins ?? ""));
	for (const figure of figures) for (let at = plain.indexOf(figure), tries = 0; at >= 0 && tries < 50; at = plain.indexOf(figure, at + 1), tries++) {
		const part = plain.slice(Math.max(0, at - 80), at + size), count = shared(part);
		if (count > most) { best = part; most = count; }
	}
	return best.trim() || begins;
}

function passageWithSameBeginning(text: string, quote: string, length: number): string | undefined {
	const { value, positions } = comparable(text), wanted = comparable(quote).value;
	let low = 0, high = wanted.length;
	while (low < high) {
		const size = Math.ceil((low + high) / 2);
		if (value.includes(wanted.slice(0, size))) low = size; else high = size - 1;
	}
	if (low < 10) return undefined;
	const start = positions[value.indexOf(wanted.slice(0, low))]!;
	// Table cells can take up much more room than their text.
	return withoutTags(text.slice(start, start + 8000)).replace(/\s+/g, " ").trim().slice(0, length);
}

function findParts(text: string, quote: string, read: typeof comparable): { start: number; end: number } | undefined {
	const parts = quote.split(ELLIPSIS).map((part) => read(part).value).filter(Boolean);
	if (!parts.length || (parts.length > 1 && parts.some((part) => part.length < 12))) return undefined;
	const { value, positions } = read(text);
	let from = 0, start = -1, end = -1;
	for (const part of parts) {
		const at = findWhole(text, value, positions, part, from);
		if (at < 0) return undefined;
		if (start < 0) start = positions[at]!;
		end = positions[at + part.length - 1]! + 1;
		from = at + part.length;
	}
	return { start, end };
}

/** A match must not begin or end inside a number: "8%" is not in "18%". Two numbers with a space between them are not one. */
function findWhole(page: string, text: string, positions: number[], part: string, from: number): number {
	const digit = /[\d.]/;
	const joined = (index: number) => /^,?$/.test(page.slice(positions[index]! + 1, positions[index + 1]));
	for (let at = text.indexOf(part, from); at >= 0; at = text.indexOf(part, at + 1)) {
		const end = at + part.length;
		const cutsStart = /\d/.test(part[0]!) && digit.test(text[at - 1] ?? "") && joined(at - 1);
		const cutsEnd = /\d/.test(part.at(-1)!) && digit.test(text[end] ?? "") && joined(end - 1);
		if (!cutsStart && !cutsEnd) return at;
	}
	return -1;
}

/** What this session has opened. Search result pages are left out because they mix several sources. */
export class SourceTexts {
	private readonly byKey = new Map<string, SourceText[]>();
	private size = 0;
	/** Files the agent wrote itself are not sources, wherever it saved them. */
	readonly written = new Set<string>();
	/** Local clones that fetch_content made, with the web address of their files. */
	readonly clones = new Map<string, string>();

	/** The public address of a file in a clone, so that a citation does not point to a temporary path. */
	publicUrl(path: string): string | undefined {
		for (const [root, url] of this.clones) if (path.startsWith(`${root}/`)) return `${url}/${path.slice(root.length + 1).split("/").map(encodeURIComponent).join("/")}`;
		return undefined;
	}

	add(entry: SourceText, aliases: string[] = []): void {
		if (!entry.text.trim()) return;
		const keys = new Set([entry.source, ...aliases].map(sourceKey));
		for (const key of keys) {
			const texts = this.byKey.get(key) ?? [];
			if (texts.some((known) => known.text === entry.text)) continue;
			this.byKey.set(key, [...texts, entry]);
		}
		this.size += entry.text.length;
		// Drop the oldest sources first; the agent can open them again.
		for (const [key, texts] of this.byKey) {
			if (this.size <= MAX_CHARS || keys.has(key)) break;
			this.byKey.delete(key);
			this.size -= texts.reduce((sum, text) => sum + text.text.length, 0);
		}
	}

	get(source: string): SourceText[] {
		return this.byKey.get(sourceKey(source)) ?? [];
	}

	/** Every opened source that contains the quote. */
	containing(quote: string): SourceText[] {
		const found = new Map<string, SourceText>();
		for (const entry of new Set([...this.byKey.values()].flat())) if (findQuote(entry.text, quote)) found.set(sourceKey(entry.source), found.get(sourceKey(entry.source)) ?? entry);
		return [...found.values()];
	}

	sources(): string[] {
		return [...new Set([...this.byKey.values()].flat().map((entry) => entry.source))];
	}
}

type ToolResult = { toolName: string; input: Record<string, unknown>; content: { type: string; text?: string }[]; details?: unknown; isError?: boolean };

/** Registers the text of one tool result under the source it came from. */
export function captureSourceText(texts: SourceTexts, event: ToolResult, cwd: string, cacheDir?: string): void {
	if (event.isError) return;
	if (event.toolName === "write" || event.toolName === "edit") {
		const path = stringValue(event.input.path ?? event.input.file_path);
		if (path) texts.written.add(resolve(cwd, path));
		return;
	}
	const text = event.content.map((part) => (part.type === "text" ? part.text ?? "" : "")).join("\n");
	const details = recordValue(event.details);
	const { input } = event;
	if (event.toolName === "fetch_content") {
		if (text.startsWith(REPEAT_MARK)) return;
		const urls = arrayValue(details.urls);
		// A quote may come from any part of a fetched page, not only from the part that was shown.
		if (!input.prompt && /^(?:readable|raw)$/.test(String(details.mode ?? input.mode ?? "readable"))) for (const page of storedPages(stringValue(details.responseId), cacheDir)) texts.add({ source: page.url, title: page.title, readAs: "page", text: page.content });
		// Several URLs return only a list of titles. Other modes return a model's words, not the page's.
		if (urls.length !== 1 || details.error || details.successful === 0 || input.prompt || !/^(?:readable|raw)$/.test(String(details.mode ?? input.mode ?? "readable"))) return;
		const clone = /^Repository cloned to: (\S.*)$/m.exec(text)?.[1]?.trim();
		const repo = /^https:\/\/github\.com\/([^/]+\/[^/?#]+?)(?:\.git)?(?:\/(?:blob|tree)\/([^/?#]+))?(?:[/?#]|$)/.exec(String(urls[0]));
		if (clone && repo) texts.clones.set(clone, `https://github.com/${repo[1]}/blob/${repo[2] ?? "HEAD"}`);
		texts.add({ source: String(urls[0]), title: stringValue(details.title), readAs: "page", text });
	} else if (event.toolName === "get_search_content") {
		const url = stringValue(details.url);
		if (url && details.matchCount !== 0) texts.add({ source: url, title: stringValue(details.title), readAs: "page", text });
	} else if (event.toolName === "feynman_science_database_search") {
		for (const item of [...arrayValue(details.results), ...arrayValue(details.records)]) {
			const record = recordValue(item);
			const links = Object.entries(record).filter(([name]) => /^(?:url|.*_url|.*Url|doi|arxiv_id|id_versioned)$/.test(name)).map(([, value]) => stringValue(value)).filter((value): value is string => Boolean(value));
			const external = recordValue(record.externalIds);
			for (const id of [external.ArXiv, external.DOI]) if (typeof id === "string") links.push(id);
			const source = links.find((link) => /arxiv\.org\/abs/.test(link)) ?? links.find((link) => /^https?:/.test(link)) ?? links[0];
			if (!source) continue;
			const published = [record.published, record.publicationDate, record.publication_date, record.year, record.publicationYear].map((value) => String(value ?? "")).find((value) => /^\d{4}/.test(value));
			const body = Object.values(record).flatMap(function strings(value: unknown): string[] {
				return typeof value === "string" ? [value] : typeof value === "number" ? [String(value)] : Array.isArray(value) ? value.flatMap(strings) : value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
			}).join("\n");
			texts.add({ source, title: stringValue(record.title), titleIsOfficial: true, authors: arrayValue(record.authors).map((author) => stringValue(author) ?? stringValue(recordValue(author).name)).filter((name): name is string => Boolean(name)), published: published?.slice(0, 10), readAs: "index record", text: body }, links);
		}
	} else if (event.toolName === "alpha_get_paper" && input.fullText === true) {
		if (typeof input.paper === "string") texts.add({ source: input.paper, readAs: "page", text });
	} else if (event.toolName === "read" || event.toolName === "document_parse") {
		const path = stringValue(input.path ?? input.file_path)?.replace(/^@/, "");
		// The agent's own notes and drafts are not sources.
		if (!path || texts.written.has(resolve(cwd, path)) || /(?:^|\/)(?:outputs|papers|notes|\.feynman)\//.test(path)) return;
		const url = texts.publicUrl(resolve(cwd, path));
		texts.add({ source: url ?? resolve(cwd, path), readAs: url ? "page" : "file", text }, [path, resolve(cwd, path)]);
	}
}

const READS_BEFORE_REMINDER = 6;
const LONG_PAGE = 10_000;
const REPEAT_MARK = "[Feynman: you have already opened this page";

/** What to show instead of the beginning of a long page that this session has already shown. */
function repeatNote(event: ToolResult, opened: Set<string>): string | undefined {
	const details = recordValue(event.details), urls = arrayValue(details.urls);
	if (event.toolName !== "fetch_content" || event.isError || details.error || event.input.prompt || urls.length !== 1) return undefined;
	const shown = event.content.reduce((sum, part) => sum + (part.text?.length ?? 0), 0), id = stringValue(details.responseId);
	if (shown < LONG_PAGE || !id) return undefined;
	const key = `${String(details.mode ?? event.input.mode ?? "readable")} ${sourceKey(String(urls[0]))}`;
	if (!opened.has(key)) { opened.add(key); return undefined; }
	return `${REPEAT_MARK} in this session, so its beginning is not repeated.] The full text (${String(details.totalChars ?? "all")} characters) is stored. Search it with get_search_content({ responseId: "${id}", urlIndex: 0, findText: "<words or a figure from the page>" }), or read on from a position with offset. What you saved from it is in the fact ledger. If you were about to check a claim that a saved fact already states, use that fact and go on with your output file.`;
}

export function registerSourceCapture(pi: ExtensionAPI): SourceTexts {
	const texts = new SourceTexts();
	// A resumed session keeps what it read before, so rebuild the texts from its history.
	pi.on("session_start", (_event, ctx) => {
		const inputs = new Map<string, Record<string, unknown>>();
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type !== "message") continue;
			const { message } = entry;
			if (message.role === "assistant") for (const part of message.content) if (part.type === "toolCall") inputs.set(part.id, part.arguments);
			if (message.role === "toolResult") captureSourceText(texts, { toolName: message.toolName, input: inputs.get(message.toolCallId) ?? {}, content: message.content, details: message.details, isError: message.isError }, ctx.cwd);
		}
	});
	// The raw code of a web page has markup between the cells of its tables: a search for "Operating income 29,825" finds nothing.
	pi.on("tool_call", (event) => {
		if (event.toolName !== "fetch_content") return;
		const input = event.input as { mode?: unknown; url?: unknown; urls?: unknown };
		const urls = [input.url, ...(Array.isArray(input.urls) ? input.urls : [])].filter((url) => typeof url === "string" && url);
		if (input.mode === "raw" && urls.length && urls.every((url) => /\.x?html?(?:[?#]|$)/i.test(url as string))) input.mode = "readable";
	});
	// Long pages push earlier ones out of the model's context, so findings that wait are read twice.
	let unsaved = 0;
	const opened = new Set<string>(), listed = new Set<string>();
	pi.on("tool_result", (event, ctx) => {
		if (!event.isError) logSearch(event as unknown as ToolResult);
		if (/^(?:fetch_content|web_search)$/.test(event.toolName)) keepPages();
		const extra = event.isError ? undefined : missingPassages(event as unknown as ToolResult) ?? figuresInstead(event as unknown as ToolResult) ?? figuresOnOpening(event as unknown as ToolResult, ctx.cwd, listed);
		const complete = extra ? [...event.content, { type: "text" as const, text: extra }] : event.content;
		captureSourceText(texts, { ...event, content: complete } as unknown as ToolResult, ctx.cwd);
		const note = repeatNote(event as unknown as ToolResult, opened);
		const content = note ? [{ type: "text" as const, text: note }] : complete;
		if (event.toolName === "feynman_fact_save") unsaved = 0;
		if (event.isError || !/^(?:fetch_content|get_search_content)$/.test(event.toolName)) return undefined;
		unsaved += 1;
		if (unsaved < READS_BEFORE_REMINDER || unsaved % 2 || !pi.getActiveTools().includes("feynman_fact_save")) return extra || note ? { content } : undefined;
		return { content: [...content, { type: "text" as const, text: `[Reminder from Feynman, not part of the page] You have read ${unsaved} pages since you last saved a fact. Save what you found now with feynman_fact_save, before you open another page.` }] };
	});
	return texts;
}
