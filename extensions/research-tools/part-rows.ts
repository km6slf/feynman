const NUMBER = "(\\d{1,3}(?:,\\d{3})+|\\d{2,}(?:\\.\\d+)?)", GAP = "[\\s|$€£¥]*";
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
const amountOf = (text: string) => Number(text.replace(/,/g, ""));

/**
 * "Membership and other income increased 8.7%" stands in the section of one segment, and the sentence does not say so.
 * The same report has a row with this name for each segment and one for the whole company. The rate fits only a smaller row.
 */
export function rateOfAPart(claim: string, quote: string, page: string): string | undefined {
	const said = /^\W*([A-Z][A-Za-z ]{5,60}?)\s+(increased|grew|rose|decreased|declined|fell)\s+(?:by\s+)?(\d+(?:\.\d+)?)\s?%/.exec(quote.trim());
	if (!said) return undefined;
	const digits = said[3]!.split(".")[1]?.length ?? 0, rate = Number(said[3]) * (/^(?:de|fell)/.test(said[2]!) ? -1 : 1);
	const rows = [...page.matchAll(new RegExp(`(?<![\\w])${escaped(said[1]!)}(?:\\s?\\(\\d\\))?${GAP}${NUMBER}${GAP}${NUMBER}(?!\\d|\\s?%)`, "gi"))].map((match) => ({ now: amountOf(match[1]!), before: amountOf(match[2]!), shown: `${match[2]} to ${match[1]}` }));
	const largest = rows.reduce<(typeof rows)[number] | undefined>((top, row) => (!top || row.now > top.now ? row : top), undefined);
	const growth = (row: { now: number; before: number }) => (row.now / row.before - 1) * 100, fits = (row: { now: number; before: number }) => Math.abs(growth(row) - rate) <= 0.6 * 10 ** -digits;
	const part = rows.find((row) => fits(row));
	if (!largest || !part || fits(largest) || part.now >= largest.now) return undefined;
	// The claim names the part already: a capitalized name that the quote does not have.
	const names = claim.replace(/\b(?:FY|Q)\s?\d+\b/g, " ").match(/\b\p{Lu}[\p{L}'’.]+(?:\s+\p{Lu}[\p{L}'’.]+)*/gu) ?? [], at = page.replace(/\s+/g, " ").indexOf(quote.replace(/\s+/g, " ").trim().slice(0, 60));
	const near = at < 0 ? "" : page.replace(/\s+/g, " ").slice(Math.max(0, at - 1500), at);
	if (names.some((name) => near.includes(name) && !quote.includes(name) && name.length > 3 && !/^(?:Membership|Net|Total|The|Fiscal|Company|Sales|Income)\b/.test(name))) return undefined;
	return `This source has several rows named "${said[1]}". ${said[3]}% is the growth of a smaller one (${part.shown}), one segment. The largest, for the whole company, went from ${largest.shown}, which is ${growth(largest).toFixed(1)}%. The heading above the quote says which segment it is: name it in the claim and in your notes, or save the row of the whole company`;
}
