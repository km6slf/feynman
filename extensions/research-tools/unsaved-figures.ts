import { amount } from "./calculations.js";
import type { Quantity } from "./fact-ledger.js";
import { withoutTags } from "./source-text.js";

const SEARCH_LIST = /\bsearched (?:[^()"“]{0,80} )?for:?\s*((?:["“][^"”]+["”](?:\s*(?:,|and|or)\s*)*)+)/gi;
/** Words that name a period or a form of figure, not the subject of the search. */
const NOT_A_TOPIC = /^(?:full[- ]year|annual|fiscal(?: \d+)?|quarter(?:ly)?|total|growth|increased?|(?:net |total |comparable )?(?:sales|revenue|income)|fees?|percent(?:age)?|\d+)$/i;

const NEAR = 170;

export type LeftOut = { source: string; passage: string };

/**
 * Sentences in the sources of the report that name what the draft calls not found, and state amounts that no saved
 * fact carries. "Not disclosed" is often written after a search that did show the figures in another form.
 */
export function figuresLeftOut(markdown: string, saved: Quantity[], pages: { url: string; content: string }[], read: (text: string) => Quantity[]): LeftOut[] {
	const terms = [...new Set([...markdown.matchAll(SEARCH_LIST)].flatMap((match) => [...match[1]!.matchAll(/["“]([^"”]+)["”]/g)].map((term) => term[1]!.trim().toLowerCase())))].filter((term) => term.length > 3 && !NOT_A_TOPIC.test(term));
	if (!terms.length) return [];
	const known = saved.map(amount).filter(Number.isFinite), found: (LeftOut & { amounts: number })[] = [];
	for (const { url, content } of new Map(pages.map((page) => [page.url, page])).values()) {
		const text = withoutTags(content).replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " "), lower = text.toLowerCase();
		for (const term of terms) for (let at = lower.indexOf(term); at >= 0; at = lower.indexOf(term, at + term.length)) {
			if (/[a-z]/.test(lower[at - 1] ?? "") || /[a-z]/.test(lower[at + term.length] ?? "")) continue;
			// The sentence, or as much of it as stands near the term: a table before it has no full stop.
			const before = text.slice(Math.max(0, at - NEAR), at), after = text.slice(at, at + term.length + NEAR);
			const passage = (before.split(/[.!?;]\s+(?=[A-Z])/).at(-1)! + after.split(/(?<=[.!?;])\s+(?=[A-Z\d•])/)[0]!).trim();
			const amounts = read(passage).filter((item) => /^[bmt]$/.test(item.unit) && item.currency).map(amount);
			if (amounts.length < 2 || amounts.some((item) => known.some((other) => Math.abs(item - other) <= 1e-6 * item))) continue;
			if (!found.some((item) => item.passage.includes(passage.slice(-60)))) found.push({ source: url, passage: `…${passage}…`, amounts: amounts.length });
		}
	}
	return found.sort((left, right) => right.amounts - left.amounts).slice(0, 5).map(({ source, passage }) => ({ source, passage }));
}
