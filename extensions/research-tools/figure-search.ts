import { readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import { logSearch, storedPageIds, storedPages } from "./page-search.js";
import { QUESTION_HEADING } from "./plan-check.js";
import { withoutTags } from "./source-text.js";

type Page = { url: string; title?: string; content: string };
export type FigurePassage = { source: string; document: string; text: string; sentence: string; score: number };

const FIGURE = /[$€£¥]\s?\d|\d\s?(?:%|percent\b|(?:thousand|million|billion|trillion)\b)|\b\d{1,3},\d{3}\b/i;
const AMOUNT = /[$€£¥]\s?\d[\d.,]*|\d[\d.]*\s?%/g;
/** Words that name a form of figure, not its subject: nearly every sentence of a report has one of them. */
const COMMON = new Set("sales sale revenue revenues growth income total net other company percent percentage figure amount amounts year annual measure number share rate and the for per its with from".split(" "));
const MONTH = "(?:January|February|March|April|May|June|July|August|September|October|November|December)", FULL_YEAR = /\bfiscal(?: year)? 20\d\d|full[- ]year|5[23] weeks|\b(?:in|during|for) 20\d\d/i;
const LONG = 60_000, BEFORE = 200, AFTER = 260, MAX_CHARS = 14_000;

const stem = (word: string) => word.replace(/(?:ship|s)$/, "");
export const topicWords = (topic: string): string[] =>
	[...new Set((topic.toLowerCase().match(/\p{L}+/gu) ?? []).filter((word) => word.length > 2 && !COMMON.has(word)).map(stem))].filter((word) => word.length > 2);

/** What a document is and the period it covers, from its first page: an excerpt alone does not say which year it is about. */
export function describeDocument({ url, title, content }: Page): string {
	const start = `${title ?? ""} ${withoutTags(content.slice(0, 60_000)).replace(/\s+/g, " ").slice(0, 15_000)}`;
	const period = new RegExp(`\\bended\\s+(${MONTH}\\s+\\d{1,2},\\s+20\\d\\d)`, "i").exec(start)?.[1];
	return [title?.trim() || url, period ? `period ended ${period}` : undefined].filter(Boolean).join(", ");
}

/**
 * Every passage of the opened documents that has a figure near a word of the topic. A search for a phrase finds nothing
 * when a company uses another name, such as "digitally-enabled sales" for e-commerce; one shared word is enough here.
 */
export function figurePassages(topic: string, pages: Page[], subject = "", maxChars = MAX_CHARS): { words: string[]; total: number; passages: FigurePassage[] } {
	const words = topicWords(topic), seen = new Set<string>(), found: FigurePassage[] = [];
	const name = subject.toLowerCase().match(/\p{L}[\p{L}\d&'-]+/u)?.[0];
	for (const page of words.length ? pages : []) {
		const text = withoutTags(page.content).replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ");
		if (name && !`${page.url} ${page.title ?? ""} ${text.slice(0, 9000)}`.toLowerCase().includes(name)) continue;
		const document = describeDocument(page), near = new RegExp(`(?<!\\p{L})(?:e-?)?(?:${words.join("|")})`, "giu");
		// "Membership fee revenue was $4.4 billion": the amount belongs to these words.
		const stated = new RegExp(`(?<!\\p{L})(?:${words.join("|")})[^.;]{0,40}?\\b(?:was|were|is|are|of|represented|increased|grew|rose|to)\\s(?:approximately |about )?(?:[$€£¥]\\s?\\d|\\d[\\d.]*\\s?%)`, "iu");
		let end = 0;
		for (const match of text.matchAll(near)) {
			// A word inside the last passage does not start another one.
			if (match.index + match[0].length < end) continue;
			const passage = text.slice(Math.max(0, match.index - BEFORE), match.index + match[0].length + AFTER);
			if (!FIGURE.test(passage)) continue;
			end = match.index + match[0].length + AFTER;
			// The same table is often opened twice. Sentences that differ only in their figures are different lines.
			const key = (passage.match(/\d[\d.,]*/g) ?? []).join(" ");
			if (seen.has(key)) continue;
			seen.add(key);
			const lower = passage.toLowerCase(), after = text.slice(match.index, match.index + match[0].length + 120);
			// Only sentences that name the topic count: the first one often just says how a figure is recorded, and the next one gives it.
			// The point in "U.S." ends no sentence.
			const own = passage.split(/(?<!\b\p{Lu})[.;•]\s/u).filter((sentence) => words.some((word) => sentence.toLowerCase().includes(word)));
			const values = own.map((sentence) => Math.min(3, new Set(sentence.match(AMOUNT) ?? []).size) + (/respectively/i.test(sentence) ? 2 : 0) + (stated.test(sentence) ? 4 : 0)), best = Math.max(0, ...values);
			const score = 3 * words.filter((word) => lower.includes(word)).length + (FULL_YEAR.test(passage) ? 2 : 0) + (FIGURE.test(after) ? 2 : 0) + best - (/quarter|\bQ[1-4]\b|1[23] weeks/i.test(passage) ? 2 : 0);
			found.push({ source: page.url, document, text: passage.trim(), sentence: (own[values.indexOf(best)] ?? passage).trim(), score });
		}
	}
	found.sort((left, right) => right.score - left.score);
	const passages: FigurePassage[] = [];
	let size = 0;
	for (const item of found) {
		if (size + item.text.length > maxChars) break;
		passages.push(item);
		size += item.text.length;
	}
	return { words, total: found.length, passages };
}

/** A search for "eCommerce net sales" that finds nothing in a report which says "net sales related to eCommerce": the figures for its telling words. */
export function figuresInstead(event: { toolName: string; input: Record<string, unknown>; details?: unknown }, cacheDir?: string): string | undefined {
	const { input } = event, details = (event.details ?? {}) as { matchCount?: unknown; url?: unknown }, id = input.responseId;
	const terms = (Array.isArray(input.findText) ? input.findText : [input.findText]).filter((term): term is string => typeof term === "string");
	if (event.toolName !== "get_search_content" || !terms.length || details.matchCount !== 0 || typeof id !== "string" || typeof details.url !== "string") return undefined;
	const { passages, words } = figurePassages(terms.join(" "), storedPages(id, cacheDir).filter((page) => page.url === details.url), "", 3500);
	return passages.length ? `Your words do not stand together in this document, but it has these figures near ${words.map((word) => `"${word}"`).join(" or ")} (feynman_figure_search shows more, from all opened documents):\n\n${passages.map((item) => `- …${item.text}…`).join("\n")}` : undefined;
}

const NOT_A_FIGURE = /\b(?:risks?|filings?|releases?|sources?|figures?|companies|company|reports?)\b/i;

/** The measures that a question names: "revenue, operating margin and membership fee income" gives the last two, because "revenue" alone stands everywhere. */
export function measuresIn(question: string): string[] {
	return [...new Set(question.split(/[:;,.?!()\n]|\band\b|\bor\b|\bversus\b|\bvs\b/i).map((part) => part.trim().replace(/^(?:the|main|their|its|each)\s+/i, "")))]
		.filter((part) => part.split(/\s+/).length <= 5 && !/\p{Lu}\p{Ll}/u.test(part) && !NOT_A_FIGURE.test(part) && topicWords(part).length > 0 && topicWords(part).length <= 3).slice(0, 8);
}

/** For a long document that was just opened: the figures for each measure of the question. The agent sees only its first pages otherwise. */
export function figuresForQuestion(question: string, page: Page, each = 1700): string | undefined {
	if (page.content.length < LONG) return undefined;
	const parts = measuresIn(question).flatMap((measure) => {
		let size = 0;
		const lines = [...new Set(figurePassages(measure, [page]).passages.map((item) => item.sentence.slice(0, 340)))].filter((line) => FIGURE.test(line) && (size += line.length) <= each);
		return lines.length ? [`${measure}:\n${lines.map((line) => `- …${line}…`).join("\n")}`] : [];
	});
	return parts.length ? `[From Feynman] This document is long. It has these figures for the measures in the user's question. Save those that answer it, with their period. feynman_figure_search shows more.\n\n${parts.join("\n\n")}` : undefined;
}

/** The question at the end of the newest plan or brief of this project, written there by the plan check. */
export function projectQuestion(cwd: string): string {
	const dir = resolve(cwd, "outputs", ".plans");
	try {
		const newest = readdirSync(dir).filter((name) => name.endsWith(".md")).map((name) => resolve(dir, name)).sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs)[0];
		return newest ? (readFileSync(newest, "utf8").split(QUESTION_HEADING)[1] ?? "").trim().split(/\n\n(?=The report must cover|Answer your part)/)[0]! : "";
	} catch {
		return "";
	}
}

/** Adds the figures for the question to the first opening of each long document. Works for every mode, also one that returns a short answer. */
export function figuresOnOpening(event: { toolName: string; details?: unknown }, cwd: string, shown: Set<string>, cacheDir?: string): string | undefined {
	const id = (event.details as { responseId?: unknown } | undefined)?.responseId;
	if (event.toolName !== "fetch_content" || typeof id !== "string") return undefined;
	const page = storedPages(id, cacheDir).find((item) => item.content.length >= LONG && !shown.has(item.url)), question = page && projectQuestion(cwd);
	if (!page || !question) return undefined;
	shown.add(page.url);
	return figuresForQuestion(question, page);
}

export function registerFigureSearchTool(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "feynman_figure_search",
		label: "Figure Search",
		description: "Lists every passage with a figure about a topic, from all documents opened in this session, with the document and its period. Use it for each figure that the question asks for, before you call anything not disclosed.",
		parameters: Type.Object({
			topic: Type.String({ description: "What the figure is about, in telling words, such as \"e-commerce online digital\" or \"membership fee\". One matching word is enough." }),
			subject: Type.Optional(Type.String({ description: "Company, model or group whose documents to search. Leave it out to search all." })),
		}),
		async execute(_id, params) {
			const pages = [...new Map(storedPageIds().flatMap((id) => storedPages(id)).map((page) => [`${page.url} ${page.content.length}`, page])).values()];
			const { words, total, passages } = figurePassages(params.topic, pages, params.subject);
			for (const url of new Set(pages.map((page) => page.url))) logSearch({ toolName: "get_search_content", input: { findText: words }, content: [], details: { url, matchCount: passages.filter((item) => item.source === url).length } });
			const sources = [...new Set(passages.map((item) => item.source))];
			const text = passages.length
				? `${passages.length} of ${total} passages. Before you use a figure, check the period of its document, and in a table which column it stands in. Growth that is not printed can be worked out from the amounts of two years.\n\n${sources.map((source) => { const own = passages.filter((item) => item.source === source); return `## ${own[0]!.document}\n${source}\n${own.map((item) => `- …${item.text}…`).join("\n")}`; }).join("\n\n")}`
				: `No figure about ${words.map((word) => `"${word}"`).join(", ") || "these words"} in the ${pages.length} opened documents${params.subject ? ` of ${params.subject}` : ""}. Try another word for the same thing, or open the annual report for each year.`;
			return { content: [{ type: "text" as const, text }], details: { words, total, shown: passages.length, sources } };
		},
	});
}
