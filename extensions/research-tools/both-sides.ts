const RANK = /\b(larger|bigger|greater|higher|smaller|lower|faster|slower|stronger|weaker)\s+(?:(?!(?:than|and|or|but)\b)[\p{L}'’&.-]+\s+){0,4}?(shares?|margins?|growth|rates?|penetration|proportion|percentage)\b/iu;
const MAY = /\b(?:may|might|could|would|can|if|whether|not claimed|no)\b/i;

/**
 * "Bolt has a larger digital share (11% vs amounts that are a much smaller share)": the figure of one side is missing, and
 * in the sources it was 21%. A writer who has to put both figures beside a comparison sees when it is the wrong way round.
 */
export function comparedWithoutBoth(sentence: string): string[] {
	const text = sentence.replace(/\[[^\]]*\]/g, " ").replace(/\*+/g, "");
	if (/^\s*\|/.test(text)) return [];
	// A semicolon inside brackets, as in "(5.9 ÷ 297 = 2.0%; 4.4 ÷ 706 = 0.6%)", does not end the comparison.
	return text.split(/;\s(?![^()]*\))/).flatMap((part) => {
		const rank = RANK.exec(part);
		// Only a comparison with somebody counts: "a higher growth rate" of one side alone may be meant over time.
		if (!rank || !/\b(?:than|vs\.?|versus|against|compared (?:with|to))\b/i.test(part.slice(rank.index)) || MAY.test(part.slice(0, rank.index).split(/[,:(]/).at(-1)!)) return [];
		const figures = (words: string) => words.match(/\d\s?%|\d\s?(?:bps|basis points|percentage points)\b/g)?.length ?? 0, before = part.slice(0, rank.index);
		// "Grows faster (10.1% vs 4.7%) and has a larger share (11%)": figures of an earlier comparison do not count for this one.
		const own = figures(part.slice(rank.index)) + (/\b(?:larger|bigger|higher|smaller|lower|faster|slower|stronger|weaker)\b/i.test(before) ? 0 : figures(before));
		return own >= 2 ? [] : [`"${rank[0]}" compares two sides and does not give the figure of each. Work out the same measure for both from the saved facts, such as online sales ÷ net sales, put both percentages with their fact IDs beside the claim, and turn it round or remove it if they do not support it`];
	});
}

const MEASURES: [string, RegExp][] = [
	["membership fees", /\bmembership\b|\bfee income\b/i], ["online sales", /\bdigital(?:ly-enabled)?\b|\be-?commerce\b|\bonline\b/i],
	["comparable sales", /\bcomp(?:s\b|arable)/i], ["net sales or revenue", /\b(?:net sales|revenues?)\b/i], ["operating income", /\boperating (?:income|profit)\b/i],
];

/**
 * "Bolt is the higher-growth company: net sales +10.1%, fees +11%; Nut is larger: net sales +4.7%": the fees of Nut grew by
 * 16%, and the text says nothing about them. A measure given as proof of faster growth needs the rate of the other side.
 */
export function oneSidedLead(sentence: string): string[] {
	const text = sentence.replace(/\[[^\]]*\]/g, " ").replace(/\*+/g, ""), sides = text.split(/;\s(?![^()]*\))/);
	const at = sides.findIndex((side) => /\b(?:higher|faster|stronger)[- ]growth\b|\bfaster[- ]growing\b|\bgrowth leader\b/i.test(side));
	if (at < 0 || sides.length < 2 || /^\s*\|/.test(text)) return [];
	const withRate = (side: string) => side.split(/,\s|\s[—–]\s|\bbut\b/).filter((part) => /\d\s?%/.test(part)), others = sides.filter((_, index) => index !== at).flatMap(withRate);
	const missing = MEASURES.filter(([, words]) => withRate(sides[at]!).some((part) => words.test(part)) && !others.some((part) => words.test(part))).map(([name]) => name);
	return missing.length ? [`faster growth is claimed with ${missing.join(" and ")}, and the rate of the other side is not given for ${missing.length > 1 ? "them" : "it"}. Look it up in the facts or work it out for the same year. If the other side grew faster in it, say so or leave the measure out`] : [];
}

/** "Bolt grew faster (+10.1% then +8.1%)": the newer year stands first, so faster growth reads as a slowdown. */
export function ratesWithoutYears(sentence: string): string[] {
	const text = sentence.replace(/\[[^\]]*\]/g, "").replace(/\*+/g, "");
	return /^\s*\|/.test(text) ? [] : [...text.matchAll(/[+−-]?\d+(?:\.\d+)?\s?%\s*,?\s+(?:and )?then\s+[+−-]?\d+(?:\.\d+)?\s?%/gi)]
		.filter((match) => !/\b(?:FY\s?\d{2,4}|(?:19|20)\d\d)\b/.test(text.slice(Math.max(0, match.index - 25), match.index + match[0].length + 25)))
		.map((match) => `"${match[0].replace(/\s+/g, " ")}" does not say which year is which, and "then" tells a reader that the second rate is the newer one. Put the earlier year first and name both years`);
}

/** "Nut delivered steadier online growth": how steady something is shows only in the rates of several years, for both sides. */
export function steadierWithoutRates(sentence: string): string[] {
	const text = sentence.replace(/\[[^\]]*\]/g, " ").replace(/\*+/g, "");
	const match = /\b(?:steadier|(?:more|most) (?:stable|consistent|predictable|resilient))\s+(?:[\p{L}'’-]+\s+){0,4}?(?:growth|sales|margins?|earnings|profits?|results|income)\b/iu.exec(text);
	if (!match || /^\s*\|/.test(text)) return [];
	const after = text.slice(match.index).split(/;\s/)[0]!;
	return (after.match(/\d\s?%/g)?.length ?? 0) >= 4 ? [] : [`"${match[0]}" needs the rates of at least two years for both sides beside it. Give them from the facts, or take the claim out`];
}
