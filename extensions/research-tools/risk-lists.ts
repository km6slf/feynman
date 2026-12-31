export type ThinList = { line: number; text: string; conflict: string };

export const SUBJECTS: Record<string, RegExp> = {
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
		// "FY2025 10-K repeats the omnichannel risk." at the end of the line is a list of its own, unless it only adds to the first.
		const other = start ? /(?<=[.;]\s+)(?:The )?(?:FY|fiscal (?:year )?)\s?(\d{2,4})(?:'s|’s)?\s+(?:10-K|annual report|filing)\b(?![^.;]{0,40}\b(?:adds?|also|same|all|identical|unchanged)\b)[^.]*/iu.exec(text) : null;
		if (start && other && Number(other[1]) % 100 !== Number(start[2]) % 100) lists.push({ line: index + 1, text: other[0].trim(), company: start[1]!, year: Number(other[1]) % 100, subjects: Object.keys(SUBJECTS).filter((name) => SUBJECTS[name]!.test(other[0])) });
		if (start) lists.push({ line: index + 1, text: raw.trim(), company: start[1]!, year: Number(start[2]) % 100, subjects: Object.keys(SUBJECTS).filter((name) => SUBJECTS[name]!.test(text)) });
	}
	return lists.flatMap((list) => lists.filter((other) => other.company === list.company && other.year !== list.year).flatMap((other) => {
		const gone = other.subjects.filter((name) => !list.subjects.includes(name));
		return gone.length < FEW ? [] : [{ line: list.line, text: list.text, conflict: `the risks for this year leave out ${gone.join(", ")}, which the list of the same company for the other year has. Search the report of this year for them. Add each one that it names, with its fact, or say that it no longer names it` }];
	}));
}

export type RisksLeftOut = { company: string; leftOut: string[]; notes: string };

/** The text under each heading about risks, up to the next heading of the same or a higher level. */
function riskSections(markdown: string): string {
	let level = 0;
	return markdown.split("\n").filter((line) => {
		const heading = /^(#{1,6})\s+(.*)/.exec(line);
		if (heading && (!level || heading[1]!.length <= level)) level = /\brisks?\b/i.test(heading[2]!) ? heading[1]!.length : 0;
		return level > 0;
	}).join("\n");
}

/**
 * The researcher wrote down ten risks, and the report names four without saying that it is a selection. The notes of a
 * company are found by their file name, "<slug>-research-<company>.md".
 */
export function risksLeftOut(report: string, notes: { name: string; text: string }[]): RisksLeftOut[] {
	const section = riskSections(report);
	if (!section) return [];
	const companies = notes.map(({ name }) => /-research-([\p{L}\d]+)\.md$/iu.exec(name)?.[1]?.toLowerCase() ?? "");
	const topics = (text: string) => Object.keys(SUBJECTS).filter((name) => SUBJECTS[name]!.test(text));
	// A list can run over several lines after the company's name.
	const parts = new Map<string, string>();
	let current = "";
	for (const line of section.split("\n")) {
		const named = companies.filter((company) => company && line.slice(0, 80).toLowerCase().includes(company));
		if (named.length === 1) current = named[0]!;
		if (current) parts.set(current, `${parts.get(current) ?? ""}\n${line}`);
	}
	return notes.flatMap(({ name, text }, index) => {
		const company = companies[index]!, said = parts.get(company);
		if (!said) return [];
		const known = topics(said), leftOut = topics(riskSections(text)).filter((topic) => !known.includes(topic));
		return leftOut.length < FEW ? [] : [{ company, leftOut, notes: name }];
	});
}
