import { readdirSync } from "node:fs";
import { resolve } from "node:path";

import { figurePassages, measuresIn } from "./figure-search.js";

type Page = { url: string; title?: string; content: string };
const AMOUNT = /[$€£¥]\s?\d[\d.,]*\d|[$€£¥]\s?\d|\d[\d.]*\s?%/g, LONG = 60_000;
/** Alone, such a sentence does not say which part of the company it is about. */
const UNCLEAR = /\b(?:discussed|described|mentioned|noted) (?:above|below|earlier)\b|^(?:This|These|It|They|Such)\b/;

/** The sentence without the table that often stands before it: "Total $ 482,975 Of Bolt's total sales, $99 billion related to eCommerce". */
export function proseOf(passage: string): string | undefined {
	const starts = [0, ...[...passage.matchAll(/(?<=[\d%)]\s)(?=(?:Of|In|During|For|At|The|Our)\s+\p{L})/gu)].map((match) => match.index)];
	const text = passage.slice(starts.at(-1)).replace(/^[•·*\s-]+/, "").trim(), figures = (text.match(AMOUNT) ?? []).length;
	const inWords = /\p{Ll}{2,}\s+\p{Ll}{2,}/u.test(text) && !/\d[\d,.%)]*\s+[$€£¥]?\s?\d[\d,.]*\s+[$€£¥]?\s?\d/.test(text);
	return figures > 0 && figures <= 6 && text.length <= 330 && !UNCLEAR.test(text) && /^\p{Lu}/u.test(text) && /\b20\d\d\b/.test(text) && inWords ? text : undefined;
}

/**
 * Sentences in the opened long documents that give a figure for a measure of the question, when nothing saved has that
 * figure. An agent sees them when it opens a document, but loses them if its session is summarized before it saves them.
 */
export function unsavedMeasures(question: string, pages: Page[], isSaved: (sentence: string) => boolean): { source: string; sentence: string; measure: string }[] {
	const found: { source: string; sentence: string; measure: string }[] = [];
	for (const page of pages.filter(({ content }) => content.length >= LONG)) for (const measure of measuresIn(question)) {
		const sentences = [...new Set(figurePassages(measure, [page]).passages.slice(0, 12).flatMap((item) => proseOf(item.sentence) ?? []))];
		for (const sentence of sentences.slice(0, 5)) if (!isSaved(sentence) && !found.some((item) => item.sentence === sentence)) found.push({ source: page.url, sentence, measure });
	}
	return found.slice(0, 16);
}

/** The ledger that belongs to the research notes which a command names, such as x-facts.jsonl for x-research-web.md. */
export function ledgerOfNotes(cwd: string, command: string): string | undefined {
	const drafts = resolve(cwd, "outputs", ".drafts");
	try {
		const names = readdirSync(drafts), notes = names.find((name) => /-research-[\w-]+\.md$/.test(name) && command.includes(name));
		return notes && resolve(drafts, `${notes.replace(/-research-[\w-]+\.md$/, "")}-facts.jsonl`);
	} catch {
		return undefined;
	}
}
