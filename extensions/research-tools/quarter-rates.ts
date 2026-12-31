type Cited = { claim: string; quote: string };

const QUARTER = /\bQ[1-4]\b|\bquarter(?:ly)?\b|\b1[2-7][- ]weeks?\b/i;
// "$3.8B [F0e349b] → $4.4B [F231783] (+15.1%": two amounts and the growth beside them.
const GROWN = /[$€£](\d[\d,]*(?:\.\d+)?)\s?(?:[BMK]\b|billion|million)?\s*(?:→|to)\s*~?[$€£](\d[\d,]*(?:\.\d+)?)\s?(?:[BMK]\b|billion|million)?\s*[,(]\s*(?:up\s)?[+~]?(\d+\.\d+)\s?%/gi;

/**
 * "$3.8B → $4.4B (+15.1%)": the amounts are for years and grew 15.8%, while 15.1% comes from a quarterly release.
 * The name of a release alone proves nothing, because it gives the year as well, so the growth has to differ too.
 */
export function quarterNotSaid(sentence: string, ids: string[], facts: Map<string, Cited>): string[] {
	const text = sentence.replace(/\s?\[[^\]]*\]/g, "");
	if (QUARTER.test(text)) return [];
	const cited = [...new Set(ids)].flatMap((id) => facts.get(id) ?? []);
	return [...text.matchAll(GROWN)].flatMap(([, before, after, rate]) => {
		const [from, to] = [before!, after!].map((amount) => Number(amount.replace(/,/g, ""))) as [number, number], growth = (to / from - 1) * 100;
		const sources = cited.filter((fact) => fact.quote.includes(`${rate}%`) || fact.quote.includes(`${rate} %`));
		return sources.length && sources.every((fact) => QUARTER.test(`${fact.claim} ${fact.quote}`)) && Math.abs(growth - Number(rate)) >= 0.5
			? [`${rate}% is not the growth from ${before} to ${after} (${growth.toFixed(1)}%), and its source reports a quarter. Look up which period the source gives ${rate}% for. If it is a quarter, name it beside the figure and give the growth of the year as our calculation`] : [];
	});
}
