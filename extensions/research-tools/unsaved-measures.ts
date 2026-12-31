import { readdirSync, statSync } from "node:fs";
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
		const all = [...new Set(figurePassages(measure, [page]).passages.flatMap((item) => proseOf(item.sentence) ?? []))], begins = (text: string) => text.split(/\s+/).slice(0, 5).join(" ").toLowerCase();
		// "Membership income increased 8.7%" and "Membership income increased 4.7%": one is about a division, and only the heading above it says so.
		const sentences = all.slice(0, 10).filter((text) => all.filter((other) => begins(other) === begins(text)).length === 1);
		for (const sentence of sentences.filter((text) => !isSaved(text) && !found.some((item) => item.sentence === text)).slice(0, 6)) found.push({ source: page.url, sentence, measure });
	}
	return found.slice(0, 18);
}

/** The research notes that a command names, with the ledger that belongs to them: x-facts.jsonl for x-research-web.md. */
export function notesIn(cwd: string, command: string): { notes: string; ledger: string } | undefined {
	const drafts = resolve(cwd, "outputs", ".drafts"), name = namesIn(drafts).find((file) => /-research-[\w-]+\.md$/.test(file) && command.includes(file));
	return name ? { notes: resolve(drafts, name), ledger: resolve(drafts, `${name.replace(/-research-[\w-]+\.md$/, "")}-facts.jsonl`) } : undefined;
}

/** The ledger of the project whose research briefs, such as x-T1.md, are the newest. */
export function ledgerOfBriefs(cwd: string): string | undefined {
	const plans = resolve(cwd, "outputs", ".plans");
	const newest = namesIn(plans).filter((name) => /-T\d+\.md$/.test(name)).map((name) => ({ name, at: statSync(resolve(plans, name)).mtimeMs })).sort((left, right) => right.at - left.at)[0];
	return newest && resolve(cwd, "outputs", ".drafts", `${newest.name.replace(/-T\d+\.md$/, "")}-facts.jsonl`);
}

function namesIn(dir: string): string[] {
	try { return readdirSync(dir); } catch { return []; }
}
