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
