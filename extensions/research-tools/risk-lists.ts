export type ThinList = { line: number; text: string; conflict: string };

const SUBJECTS: Record<string, RegExp> = {
	competition: /\bcompetit/i, "cyberattacks and information systems": /\bcyber|\binformation (?:and financial )?systems?\b|\bIT[- ]systems?\b|\bdata breach/i, suppliers: /\bsuppl(?:y|ier)/i,
	"employees and wages": /\b(?:employees|associates|labou?r|wages?)\b/i, currencies: /\bforeign[- ]exchange\b|\bcurrenc|\bFX\b/i, "trade law and tariffs": /\btariffs?\b|\btrade (?:law|polic|restrict)|\btax(?:\/| and )trade\b/i,
	"the economy": /\bmacro-?economic|\beconomic (?:factors|conditions)|\binflation/i, "disasters and climate": /\bnatural disasters?\b|\bclimate\b|\bcatastroph/i, pandemics: /\bpandemics?\b|\bepidemics?\b/i, litigation: /\blitigation\b|\blegal proceedings\b/i,
};
const FEW = 3;

/**
 * "FY2025: competition, cyberattacks, ...", and for FY2026 only four risks of the same company: a reader concludes that
 * the others are gone. Usually nobody looked, because annual reports repeat most risks from year to year.
 */
export function thinRiskLists(markdown: string): ThinList[] {
	let inRisks = false;
	const lists: { line: number; text: string; company: string; year: number; subjects: string[] }[] = [];
	for (const [index, raw] of markdown.split("\n").entries()) {
		const heading = /^#{1,6}\s+(.*)/.exec(raw);
		if (heading) { inRisks = /\brisks?\b/i.test(heading[1]!); continue; }
		const text = raw.replace(/\*+/g, "").replace(/\[[^\]]*\]/g, "");
		const start = inRisks ? /^\s*(?:[-•]|\d+\.)?\s*(\p{Lu}[\p{L}\d&.'’-]+)[^(:]{0,40}\((?:FY|fiscal (?:year )?)\s?(\d{2,4})\b[^)]{0,80}\)[^:]{0,20}:/iu.exec(text) : null;
		if (start) lists.push({ line: index + 1, text: raw.trim(), company: start[1]!, year: Number(start[2]) % 100, subjects: Object.keys(SUBJECTS).filter((name) => SUBJECTS[name]!.test(text)) });
	}
	return lists.flatMap((list) => lists.filter((other) => other.company === list.company && other.year !== list.year).flatMap((other) => {
		const gone = other.subjects.filter((name) => !list.subjects.includes(name));
		return gone.length < FEW ? [] : [{ line: list.line, text: list.text, conflict: `the risks for this year leave out ${gone.join(", ")}, which the list of the same company for the other year has. Search the report of this year for them. Add each one that it names, with its fact, or say that it no longer names it` }];
	}));
}
