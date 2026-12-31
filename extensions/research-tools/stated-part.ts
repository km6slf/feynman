/** A change or an earlier figure in brackets, such as "(up 8.6%)" or "(vs $5.3 billion)". Other words in brackets can change what a figure means. */
const ASIDE = /\s*\((?:up|down|[+−–-]|an? (?:increase|decrease) of|increase of|decrease of|vs\.?|versus|from|compared with)\s*[^()a-z]*(?:(?:million|billion|trillion|percent|bps|basis points|yoy|y\/y|year over year)[^()a-z]*)*\)/gi;

/**
 * The part of a claim that its quote supports: brackets with a change, and whole clauses, are left out when a figure
 * in them is not in the quote. Undefined when nothing can be left out safely; the first clause names the subject, so it has to stay.
 */
export function statedPart(claim: string, isStated: (text: string) => boolean): { claim: string; leftOut: string[] } | undefined {
	const leftOut: string[] = [];
	const without = claim.replace(ASIDE, (aside) => isStated(aside) ? aside : (leftOut.push(aside.trim().replace(/^\(|\)$/g, "")), ""));
	const clauses = without.split(/(?<=;)\s+|(?<=[\d%a-z)]\.)\s+(?=[A-Z])/);
	const kept = clauses.filter((clause) => isStated(clause) || !leftOut.push(clause.trim().replace(/[;.]$/, "")));
	if (!leftOut.length || kept[0] !== clauses[0] || !/\d/.test(kept.join(" ").replace(/\b(?:FY|Q[1-4]|fiscal(?: year)?)?\s?20\d\d\b|\bQ[1-4]\b/gi, ""))) return undefined;
	return { claim: kept.join(" ").replace(/;$/, "."), leftOut };
}
