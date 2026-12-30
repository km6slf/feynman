import { withoutTags } from "./source-text.js";

const QUARTER = /\b(?:(?:first|second|third|fourth)[- ]quarter|Q[1-4](?:\s?FY\s?\d+)?|1[2346][- ]weeks?|(?:three|six|nine) months)\b/i;
const MARK = new RegExp(`${QUARTER.source}|\\b(?:(?:full|fiscal)[- ]year(?:\\s?\\d{4})?|5[23][- ]weeks?|(?:twelve|12) months|FY\\s?\\d\\d(?:\\d\\d)?)\\b`, "gi");
const ANNUAL = /\b(?:years?|annual\w*|yearly|fiscal|FY\s?\d*|5[23][- ]weeks?|(?:twelve|12) months|(?:19|20)\d\d)\b/i;
const SAYS_FULL_YEAR = /\bfull[- ]year\b|\b5[23][- ]weeks?\b/i;
const NAMES_YEAR = /\bFY\s?\d{2}(?:\d\d)?\b|\b(?:fiscal(?: year)?|in|for|during) (?:19|20)\d\d\b/i;
const PERIOD_OPEN = /\bperiod (?:is )?not (?:stated|given|named)\b/i;
const CHANGE = /\b(?:grew|grow(?:n|th)|rose|fell|up|down|in(?:creas|clin)\w*|de(?:creas|clin)\w*|gain\w*)\b/i;
// Amounts on a date, such as inventory, belong to no quarter or year.
const ON_A_DATE = /\b(?:inventor(?:y|ies)|debt|cash|assets|liabilities|equity|year[- ]to[- ]date|YTD)\b/i;

/** Whether a quote is a sentence about growth, and not a table row that shows several periods side by side. */
function tellsGrowth(quote: string): boolean {
	const words = quote.match(/[A-Za-z]{3,}/g)?.length ?? 0, figures = quote.match(/\d+(?:[.,]\d+)*/g)?.length ?? 0;
	return CHANGE.test(quote) && !ON_A_DATE.test(quote) && words >= 4 && words > figures * 2;
}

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
 * "full year" but the quote does not and the heading names a quarter, or when it gives growth for a year
 * such as FY2026 without saying that the source leaves the period open. Otherwise a note.
 */
export function checkPeriod(claim: string, quote: string, page: string, start: number): { problem?: string; note?: string } {
	if (ANNUAL.test(quote) || QUARTER.test(quote) && !SAYS_FULL_YEAR.test(claim) || !/\d/.test(claim)) return {};
	const periods = periodsBefore(page, start);
	if (!periods.some((period) => QUARTER.test(period))) return {};
	const named = `The quote states no year or full-year period, and the page last names this before it: ${periods.join(", ")}.`;
	if (SAYS_FULL_YEAR.test(claim)) return { problem: `${named} The claim says "${SAYS_FULL_YEAR.exec(claim)![0]}". Correct the period, or quote the words that state the full year too, joined with "…".` };
	if (QUARTER.test(claim)) return {};
	if (NAMES_YEAR.test(claim) && !PERIOD_OPEN.test(claim) && tellsGrowth(quote)) {
		return { problem: `${named} The claim gives the figure to "${NAMES_YEAR.exec(claim)![0]}" as if it covered the year. If it is for the quarter, write that, such as "Q4 FY2026", and look for the full-year figure in the annual report. If the page does not settle it, write "period not stated".` };
	}
	return PERIOD_OPEN.test(claim) ? {} : { note: `${named} Check whether the figure is for a quarter, and say so in the claim.` };
}

const YEAR = String.raw`(?:FY\s?|fiscal (?:year )?)(?:20)?(\d\d)\b(?!\d)`;
// "4.4% in FY2024", "$4.4 billion (FY2026)".
const YEAR_AFTER = new RegExp(`^(?:\\s?(?:%|[BMK]\\b|billion|million))?[^\\d;.,→()]{0,15}?(?:\\b(?:in|for|during) ${YEAR}|\\(${YEAR}(?=\\s*[),;:]))`, "i");
// "FY2024: 4.4%", "FY2024 — Walmart U.S. 4.5%", "fiscal 2026: $29.8 billion".
const YEAR_BEFORE = new RegExp(`${YEAR}(?:\\s*[:=—–-]\\s*|\\s+)(?![^\\d]*\\b(?:and|from|vs|versus|than|over|to)\\b)[^\\d;.→()]{0,30}?(?:U\\.S\\. )?[$€£+~−-]*$`, "i");

/** "fiscal 2026, 2025 and 2024" names three fiscal years: each gets the prefix that only the first one has. */
const eachYear = (text: string) => text.replace(/\b(FY\s?|fiscal (?:years? )?)(20\d\d)((?:(?:,|,? and|,? vs\.?|\/) ?(?:20\d\d)\b)+)/gi, (_all, prefix: string, first: string, rest: string) => `${prefix}${first}${rest.replace(/20\d\d/g, (year) => `${prefix}${year}`)}`);

/** The fiscal year that a text gives to each figure right next to it. Figures without one are left out. */
function yearsOfFigures(text: string): Map<string, Set<string>> {
	const found = new Map<string, Set<string>>(), clean = text.replace(/\[[^\]]*\]/g, " ").replace(/[*_]/g, "").replace(/\s+/g, " ");
	for (const match of clean.matchAll(/(?<![\p{L}\d.,])\d+(?:,\d{3})*(?:\.\d+)?/gu)) {
		const before = clean.slice(Math.max(0, match.index - 60), match.index), after = clean.slice(match.index + match[0].length, match.index + match[0].length + 50);
		if (/(?:FY\s?|fiscal (?:year )?)$/i.test(before) || /^[\s-]?(?:wks?|weeks?|months?|days?)\b/i.test(after)) continue;
		const year = YEAR_AFTER.exec(after)?.slice(1).find(Boolean) ?? YEAR_BEFORE.exec(before)?.[1];
		if (year) { const key = figureKey(match[0], after); found.set(key, (found.get(key) ?? new Set()).add(year)); }
	}
	return found;
}
const figureKey = (figure: string, after: string) => `${figure.replace(/[,.]/g, "").replace(/0+$/, "")}${/^\s?%/.test(after) ? "%" : ""}`;

/**
 * Figures that a sentence or table row gives to another fiscal year than the cited fact does: a draft that calls
 * the year ended January 2026 "FY2025" contradicts its own sources, which call it fiscal 2026.
 */
export function wrongYears(sentence: string, claims: string[], header?: string): string[] {
	const heads = header?.split("|") ?? [], cells = sentence.split("|");
	const passages = /^\s*\|/.test(sentence) ? cells.map((cell, index) => {
		const own = [...(heads[index] ?? "").matchAll(new RegExp(YEAR, "gi"))];
		return own.length === 1 && !new RegExp(YEAR, "i").test(cell) ? cell.replace(/(?<![\p{L}\d.,])[$€£]?\d/gu, (digit) => `; ${own[0]![0]}: ${digit}`) : cell;
	}) : [sentence];
	const known = new Map<string, Set<string>>();
	for (const claim of claims.map(eachYear)) {
		// A fact often lists several years. Only a year that it does not name at all is a contradiction.
		const years = [...claim.matchAll(new RegExp(YEAR, "gi"))].map((match) => match[1]!);
		for (const match of claim.matchAll(/(?<![\p{L}\d.,])\d+(?:,\d{3})*(?:\.\d+)?/gu)) {
			const key = figureKey(match[0], claim.slice(match.index + match[0].length));
			// "FY2026 sales $706B vs $674B" leaves the year of the second figure open: it is usually the year before.
			const before = claim.slice(0, match.index);
			// The same goes for every figure after "Prior year: net sales $269,912, fees $5,323".
			const compared = new Set(years).size === 1 && (/\b(?:vs\.?|versus|compared (?:with|to)|(?:up |down )?from)\s*[$€£]?$/i.test(before) || /\b(?:prior|previous|preceding)[\s-](?:fiscal[\s-])?year\b/i.test(before));
			known.set(key, new Set([...(known.get(key) ?? []), ...(years.length ? years : ["any"]), ...(compared ? [String(Number(years[0]) - 1)] : [])]));
		}
	}
	return [...new Set(passages.flatMap((passage) => [...yearsOfFigures(passage)].flatMap(([key, years]) => {
		const source = known.get(key);
		if (!source || source.has("any") || key.replace("%", "").length < 2) return [];
		return [...years].filter((year) => !source.has(year)).map((year) => `FY20${year}, but the cited fact says ${[...source].map((own) => `FY20${own}`).join(" or ")}`);
	})))];
}

/**
 * An earlier fact that gives the same exact amount, such as 680,985, to another fiscal year. Rounded amounts are
 * left out because they can be equal by chance.
 */
export function otherYear(claim: string, facts: Iterable<{ id: string; claim: string }>): { id: string; figure: string; year: string } | undefined {
	const amounts = (text: string) => new Map([...text.matchAll(/(?<![\p{L}\d.,])\d+(?:,\d{3})*(?:\.\d+)?/gu)]
		// "$11,685M vs $10,383M" gives the second amount to a year it does not name.
		.filter((match) => !/\b(?:vs\.?|versus|against|from|than|to|over)\s+[$€£]?$/i.test(text.slice(0, match.index)))
		.map((match) => [figureKey(match[0], text.slice(match.index + match[0].length)), match[0]] as const).filter(([key]) => /^\d{5,}$/.test(key)));
	const yearsIn = (text: string) => new Set([...eachYear(text).matchAll(new RegExp(YEAR, "gi"))].map((match) => match[1]!));
	const own = amounts(claim), years = yearsIn(claim);
	if (!own.size || !years.size) return undefined;
	for (const fact of facts) {
		const figure = [...amounts(fact.claim).keys()].find((key) => own.has(key)), named = yearsIn(fact.claim);
		if (figure && named.size && ![...named].some((year) => years.has(year))) return { id: fact.id, figure: own.get(figure)!, year: `FY20${[...named][0]}` };
	}
	return undefined;
}

/** The "Excluding Fuel" subheading over the part of a table that a quote comes from, when the claim leaves it out. */
export function leftOutExclusion(claim: string, quote: string, page: string, start: number): string | undefined {
	if (/\b(?:exclud\w*|ex|without|adjusted|net of)\b/i.test(`${claim} ${quote}`)) return undefined;
	for (const line of withoutTags(page.slice(Math.max(0, start - 2500), start)).split(/\n+/).reverse()) {
		const text = line.replace(/[|*#_]/g, " ").replace(/\s+/g, " ").trim();
		// A sentence ends the table, and "Including Fuel" starts its other part.
		if (text.length > 120 || /^including\b/i.test(text)) return undefined;
		if (/^excluding [a-z]/i.test(text) && text.length <= 80) return text.replace(/\s*\(\d+\)$/, "");
	}
	return undefined;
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
