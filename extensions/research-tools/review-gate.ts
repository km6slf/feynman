import { readFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";

import { QUESTION_HEADING } from "./plan-check.js";

const JUDGING = /\b(?:high(?:er|est)?|low(?:er|est)?|large(?:r|st)|small(?:er|est)?|bigger|biggest|strong(?:er|est)?|weak(?:er|est)?|fast(?:er|est)|slow(?:er|est)|quick(?:er|est)|flat|stable|steady|steadily|heav(?:y|ier|iest)|better|best|worse|worst|superior|inferior|robust|modest|accelerating|decelerating|outperform(?:s|ed|ing)?|underperform(?:s|ed|ing)?)\b/gi;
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

/** What the review leaves out. A table needs a row below its header. */
export function reviewGaps(review: string, judgments: Judgment[], hasQuestion: boolean): string[] {
	const gaps: string[] = [], said = review.toLowerCase();
	const filled = (title: RegExp) => { const rows = rowsUnder(review, title); return rows.length > (rows[0]?.trim().startsWith("|") ? 1 : 0); };
	if (hasQuestion && !filled(/question coverage/i)) gaps.push("`## Question coverage`: a table with every item, subject and period of the user's question, and the figure in the text or MISSING.");
	if (!judgments.length) return gaps;
	// One word that the review leaves out of an otherwise judged sentence is no reason for another round.
	const open = filled(/judg(?:e)?ments checked/i) ? judgments.filter(({ words }) => { const open = words.filter((word) => !new RegExp(`\\b${word}\\b`).test(said)).length; return open === words.length || open > 1; }) : judgments;
	if (open.length) gaps.push(`\`## Judgments checked\`: a row with the figures of each side for these sentences:\n${open.map(({ words, text }) => `  - ${words.map((word) => `"${word}"`).join(", ")} in: ${text}`).join("\n")}`);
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
