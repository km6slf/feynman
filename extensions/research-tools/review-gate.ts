import { readFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";

import { QUESTION_HEADING } from "./plan-check.js";

const JUDGING = /\b(?:high(?:er|est)?|low(?:er|est)?|large(?:r|st)|small(?:er|est)?|bigger|biggest|strong(?:er|est)?|weak(?:er|est)?|fast(?:er|est)|slow(?:er|est)|quick(?:er|est)|flat|sideways|stagnant|unchanged|stable|steady|steadily|heav(?:y|ier|iest)|better|best|worse|worst|superior|inferior|robust|modest|accelerating|decelerating|outperform(?:s|ed|ing)?|underperform(?:s|ed|ing)?)\b/gi;
const CONCLUDES = /summary|abstract|overview|conclusion|synthesis|observation|takeaway|key finding|bottom line|verdict|comparison|implication/i;

export type Judgment = { line: number; words: string[]; text: string };

/** Sentences of the summary and the conclusions that rank or judge something. Code cannot decide these; the reviewer must. */
export function judgmentsIn(markdown: string, split: (line: string) => string[]): Judgment[] {
	const found: Judgment[] = [];
	let concludes = false, level = 0;
	for (const [index, line] of markdown.split("\n").entries()) {
		const heading = /^(#{1,6})\s+(.*)/.exec(line);
		if (heading) {
			// The title of the report is not a section, and a subsection stays part of its summary.
			if (heading[1]!.length === 1) concludes = false;
			else if (!concludes || heading[1]!.length <= level) { concludes = CONCLUDES.test(heading[2]!); level = heading[1]!.length; }
			continue;
		}
		if (!concludes || !line.trim()) continue;
		for (const sentence of split(line)) {
			const words = [...new Set((sentence.match(JUDGING) ?? []).map((word) => word.toLowerCase()))];
			if (words.length) found.push({ line: index + 1, words, text: sentence.trim().slice(0, 400) });
		}
	}
	return found;
}

function rowsUnder(review: string, title: RegExp): string[] {
	const lines = review.split("\n"), from = lines.findIndex((line) => /^#{1,6}\s/.test(line) && title.test(line));
	if (from < 0) return [];
	const rest = lines.slice(from + 1), to = rest.findIndex((line) => /^#{1,6}\s/.test(line));
	return (to < 0 ? rest : rest.slice(0, to)).filter((line) => /^\s*(?:\||[-*]\s|\d+\.\s)/.test(line) && !/^\s*\|[\s:|-]+\|?\s*$/.test(line)).slice(0);
}

/** Rows of the coverage table that answer a question about full years with figures of one quarter, and do not say that the year is missing. */
function quarterForYear(review: string): string[] {
	return rowsUnder(review, /question coverage/i).filter((row) => {
		const cells = row.split("|").map((cell) => cell.trim()).filter(Boolean), figure = cells.at(-1) ?? "", period = cells.slice(0, -1).join(" ");
		return cells.length > 2 && /\b(?:FY\s?\d{2,4}|fiscal|(?:19|20)\d\d)\b/i.test(period) && !/\bQ[1-4]\b|quarter/i.test(period)
			&& /^[^\d]{0,20}(?:Q[1-4]\b|\w+ quarter\b)/i.test(figure) && !/\b(?:full|annual|yearly|year|fiscal|FY\s?\d{2,4}|10-K|5[23][- ]w)/i.test(figure) && !/missing/i.test(figure);
	});
}

const MEASURE = /\b(?:growth|margins?|revenues?|sales|income|profits?|earnings|fees?|rates?|prices?|costs?|accuracy|scores?)\b/i;

/** Rows that call a measure "covered" without its figure: a year that the text leaves out goes unnoticed that way. */
function coveredWithoutFigure(review: string): string[] {
	return rowsUnder(review, /question coverage/i).slice(1).filter((row) => {
		const cells = row.split("|").map((cell) => cell.trim()).filter(Boolean), figure = cells.at(-1) ?? "", item = cells.slice(0, -1).join(" ");
		const numbers = figure.replace(/\[[^\]]*\]|\b(?:FY\s?\d{2,4}|(?:19|20)\d\d|Q[1-4]|10-[KQ]|[WM]\d+)\b/gi, "");
		return cells.length > 1 && MEASURE.test(item) && !/\brisks?\b/i.test(item) && !/\d/.test(numbers) && !/missing|not (?:found|disclosed|reported)/i.test(figure);
	});
}

/** What the review leaves out. A table needs a row below its header. */
export function reviewGaps(review: string, judgments: Judgment[], hasQuestion: boolean): string[] {
	const gaps: string[] = [], said = review.toLowerCase();
	const filled = (title: RegExp) => { const rows = rowsUnder(review, title); return rows.length > (rows[0]?.trim().startsWith("|") ? 1 : 0); };
	if (hasQuestion && !filled(/question coverage/i)) gaps.push("`## Question coverage`: a table with every item, subject and period of the user's question, and the figure in the text or MISSING.");
	const quarters = hasQuestion ? quarterForYear(review) : [];
	if (quarters.length) gaps.push(`\`## Question coverage\`: these rows answer a question about full years with one quarter. Search the annual report of the company for the full year, also for an amount in dollars for each year. Write the full-year figure and its source, or "full year: MISSING" and a question under \`## Research gaps\`:\n${quarters.map((row) => `  ${row.trim().slice(0, 300)}`).join("\n")}`);
	const bare = hasQuestion ? coveredWithoutFigure(review) : [];
	if (bare.length) gaps.push(`\`## Question coverage\`: "covered" is not a figure. Write one row for each subject and each period, with the figure copied from the text, or MISSING and a question under \`## Research gaps\` that names the source to open. A figure that the text calls "not saved" or "read only" is MISSING:\n${bare.map((row) => `  ${row.trim().slice(0, 300)}`).join("\n")}`);
	if (!judgments.length) return gaps;
	// One word that the review leaves out of an otherwise judged sentence is no reason for another round.
	const open = filled(/judg(?:e)?ments checked/i) ? judgments.filter(({ words }) => { const open = words.filter((word) => !new RegExp(`\\b${word}\\b`).test(said)).length; return open === words.length || open > 1; }) : judgments;
	if (open.length) gaps.push(`\`## Judgments checked\`: one row for each of these sentences: the words, what a reader will believe about the thing itself, what the figures of each side say about it (not about its growth rate), and yes or no:\n${open.map(({ words, text }) => `  - ${words.map((word) => `"${word}"`).join(", ")} in: ${text}`).join("\n")}`);
	return gaps;
}

/** Holds a finished report back while its review is missing or skips a part. Returns undefined when it may be written. */
export async function missingReview(output: string, ledger: string, judgments: Judgment[]): Promise<{ gaps: string[]; path: string; review: string } | undefined> {
	const slug = /^(.+)-facts\.jsonl$/.exec(basename(ledger))?.[1];
	if (!slug || basename(dirname(output)) !== "outputs") return undefined;
	const at = (dir: string, name: string) => readFile(resolve(dirname(output), dir, name), "utf8").catch(() => "");
	const [plan, review] = await Promise.all([at(".plans", `${slug}.md`), at(".drafts", `${slug}-verification.md`)]);
	// Without a plan this is not a research workflow, and no review is promised.
	if (!plan) return undefined;
	const gaps = review ? reviewGaps(review, judgments, plan.includes(QUESTION_HEADING)) : ["The review itself: run the reviewer first."];
	return gaps.length ? { gaps, path: `outputs/.drafts/${slug}-verification.md`, review } : undefined;
}
