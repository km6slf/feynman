type Cited = { quote: string };

const NAME = /(?:^|[^\p{L}\d&'’.-])((?:\p{Lu}[\p{L}\d&'’.-]*\s+){1,5})$/u;

/**
 * "Nut U.S. comparable sales increased 4.3%", saved as "Comparable sales increased 4.3%": without its first words the
 * sentence seems to be about the whole company. Gives back the name that stands before a quote that starts in mid-sentence.
 */
export function cutOffName(before: string, onPage: string): string | undefined {
	if (!/^\s*\p{Ll}/u.test(onPage)) return undefined;
	const name = NAME.exec(before.replace(/\s+/g, " ").slice(-160).replace(/(?<!\s)$/, " "))?.[1]?.trim();
	return name && name.split(" ").length >= 2 ? name : undefined;
}

const WHOLE = /\b(consolidated|company-?wide|group-?wide|total[- ]company|whole[- ]company)\s+(?:[a-z-]+\s+){1,4}?(?:by\s+)?[+~]?(\d+(?:\.\d+)?)\s?%(?!\s+of\b)/gi;

/** "Nut: consolidated comparable sales +4.3%", from a quote that begins with "Nut U.S. comparable sales". */
export function partAsWhole(sentence: string, ids: string[], facts: Map<string, Cited>): string[] {
	const text = sentence.replace(/\[[^\]]*\]/g, " "), quotes = [...new Set(ids)].flatMap((id) => { const quote = facts.get(id)?.quote; return quote ? [{ id, quote }] : []; });
	const has = (quote: string, rate: string) => new RegExp(`(?<![\\d.])${rate.replace(".", "\\.")}\\s?%`).test(quote);
	return [...text.matchAll(WHOLE)].flatMap(([, whole, rate]) => {
		const parts = quotes.filter(({ quote }) => has(quote, rate!)).map(({ id, quote }) => ({ id, name: /^((?:\p{Lu}[\p{L}\d&'’.-]*\s+){2,5})(?=\p{Ll})/u.exec(quote)?.[1]?.trim() }));
		return parts.length && parts.every(({ name }) => name && /\b(?:U\.?S\.?|International|Club|Segment|Division|Canada|Europe|Asia)(?!\p{L})/u.test(name))
			? [`"${whole}" stands beside ${rate}%, which ${parts[0]!.id} gives for "${parts[0]!.name}" only. Name that part, or cite the figure for the whole company`] : [];
	});
}

/** "Growth is broad across segments at Nut; at Bolt it is concentrated in digital sales": says where growth comes from and shows no figure. */
export function sourceOfGrowth(sentence: string): string[] {
	const text = sentence.replace(/\[[^\]]*\]/g, " ");
	if (!/\b(?:growth|comps?|sales)\b/i.test(text) || /^\s*\|/.test(text)) return [];
	return text.split(";").flatMap((part) => {
		const claim = /\b(?:is|are|was|were|remains?)\s+(?:broad(?:-based)?|spread|widespread)\s+across\b[^.,]{0,40}|\b(?:is|are|was|were|remains?)\s+(?:heavily |mostly |largely |mainly )?concentrated in\b[^.,]{0,40}/i.exec(part)?.[0];
		return claim && !/\d\s?%/.test(part) ? [`"${claim.trim()}" says where growth comes from without a figure. Compare the growth of every region, segment and channel in the facts, put the rates beside the claim, and remove it if several parts grew alike`] : [];
	});
}

const DIGITAL = /\b(?:digital(?:ly)?|e-?commerce|online)\b/i;

/** "Stronger digital sales growth (+21%) than Nut's comparable-sales growth (+4.3%)": the online part of one company against all sales of the other. */
export function onlineAgainstAll(sentence: string): string[] {
	let text = sentence.replace(/\[[^\]]*\]/g, " ");
	for (let before = ""; before !== text;) [before, text] = [text, text.replace(/\([^()]*\)/g, " ")];
	const match = /\b(?:stronger|faster|higher|greater|larger|bigger|slower|weaker|lower|smaller)\s+([^,;.]{0,70}?)\bthan\s+([^,;.]{0,90})/gi;
	return [...text.matchAll(match)].flatMap(([, own, other]) => {
		const sales = /\b(?:sales|comps?|revenues?)\b/i;
		return sales.test(own!) && sales.test(other!) && DIGITAL.test(own!) !== DIGITAL.test(other!)
			? [`this compares online sales of one side with all sales of the other ("${own!.trim().replace(/\s+/g, " ")}" than "${other!.trim().replace(/\s+/g, " ")}"). Compare online with online and total with total, with the rate of each side, and turn the claim round or remove it if they do not support it`] : [];
	});
}
