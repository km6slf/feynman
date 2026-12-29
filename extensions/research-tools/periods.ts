import { withoutTags } from "./source-text.js";

const QUARTER = /\b(?:(?:first|second|third|fourth)[- ]quarter|Q[1-4](?:\s?FY\s?\d+)?|1[2346][- ]weeks?|(?:three|six|nine) months)\b/i;
const MARK = new RegExp(`${QUARTER.source}|\\b(?:(?:full|fiscal)[- ]year(?:\\s?\\d{4})?|5[23][- ]weeks?|(?:twelve|12) months|FY\\s?\\d\\d(?:\\d\\d)?)\\b`, "gi");
const ANNUAL = /\b(?:years?|annual\w*|yearly|fiscal|FY\s?\d*|5[23][- ]weeks?|(?:twelve|12) months|(?:19|20)\d\d)\b/i;
const SAYS_FULL_YEAR = /\bfull[- ]year\b|\b5[23][- ]weeks?\b/i;

/** The periods that the page names last before a place, such as "Q4 FY25, FY25" over a list of results. */
function periodsBefore(page: string, start: number): string[] {
	const before = withoutTags(page.slice(Math.max(0, start - 20_000), start)).replace(/\s+/g, " ").slice(-3000);
	const marks = [...before.matchAll(MARK)], last: RegExpMatchArray[] = [];
	for (const mark of marks.reverse()) {
		// Column headings of one table stand close together and count as a group.
		if (last.length && last[0]!.index! - mark.index! > 60) break;
		last.unshift(mark);
	}
	return [...new Set(last.map((mark) => mark[0]))];
}

/**
 * A list of results often names its period only in a heading. Returns a problem when a claim says
 * "full year" but the quote does not and the heading names a quarter, or a note when the claim leaves it open.
 */
export function checkPeriod(claim: string, quote: string, page: string, start: number): { problem?: string; note?: string } {
	if (ANNUAL.test(quote) || QUARTER.test(quote) && !SAYS_FULL_YEAR.test(claim) || !/\d/.test(claim)) return {};
	const periods = periodsBefore(page, start);
	if (!periods.some((period) => QUARTER.test(period))) return {};
	const named = `The quote states no year or full-year period, and the page last names this before it: ${periods.join(", ")}.`;
	if (SAYS_FULL_YEAR.test(claim)) return { problem: `${named} The claim says "${SAYS_FULL_YEAR.exec(claim)![0]}". Correct the period, or quote the words that state the full year too, joined with "…".` };
	return QUARTER.test(claim) ? {} : { note: `${named} Check whether the figure is for a quarter, and say so in the claim.` };
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Whether the start of a document states this date, so that a guessed publication date is not kept. */
export function statesDate(page: string, date: string): boolean {
	const match = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(date.trim());
	if (!match || date.trim() > new Date().toISOString().slice(0, 10)) return false;
	const [, year, month, day] = match, start = withoutTags(page.slice(0, 40_000)).replace(/\s+/g, " ").slice(0, 6000).toLowerCase();
	if (!month) return start.includes(year!);
	const name = MONTHS[Number(month) - 1];
	if (!name) return false;
	const word = `${name.slice(0, 3)}(?:${name.slice(3)})?\\.?`;
	if (!day) return new RegExp(`\\b${word}(?: \\d{1,2})?,? ${year}\\b|\\b${year}-${month}\\b`).test(start);
	const dayOf = `0?${Number(day)}(?:st|nd|rd|th)?`;
	return new RegExp(`\\b${word} ${dayOf},? ${year}\\b|\\b${dayOf} ${word},? ${year}\\b|\\b${year}-${month}-${day}\\b|\\b0?${Number(month)}/0?${Number(day)}/(?:${year}|${year!.slice(2)})\\b`).test(start);
}
