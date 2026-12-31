type Source = { source: string; title?: string };
export type ForeignFact = { line: number; text: string; ids: string[]; names: string[] };

const plain = (text: string) => text.toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ");

/**
 * "Walmart (FY2026 10-K):", and below it "Other themes: commodity costs [F1]" with a fact from Costco's report. The
 * line itself names no company, so only the heading of the list shows that the source is the wrong one.
 */
export function foreignInList(markdown: string, facts: Map<string, Source>): ForeignFact[] {
	const titleOf = (fact: Source) => ` ${plain(`${fact.title ?? ""} ${fact.source}`)} `, titles = [...new Set([...facts.values()].map(titleOf))];
	const lines = markdown.split("\n").map((raw) => raw.replace(/\*+/g, ""));
	const firstWord = (line: string) => plain(/^(?:#{1,6}\s+)?\s*(\p{Lu}[\p{L}\d&.'’-]{2,})/u.exec(line)?.[1] ?? "").trim();
	// A name tells sources apart when lines begin with it, some titles carry it and others do not.
	const names = [...new Set(lines.map(firstWord))].filter((name) => /^\p{L}{3,}$/u.test(name) && !/^(?:annual|report|results?|release|form|fiscal|year|quarter|corporation|company|wholesale|operating|press|earnings|january|february|march|april|may|june|july|august|september|october|november|december)$/.test(name) && titles.some((title) => title.includes(` ${name} `)) && titles.some((title) => !title.includes(` ${name} `)));
	let subject = "";
	return lines.flatMap((text, index) => {
		if (/^#{1,6}\s/.test(text)) { subject = ""; return []; }
		const named = names.find((name) => name === firstWord(text));
		if (named) {
			subject = /\([^()]*(?:FY|fiscal|10-K|Item)[^()]*\)[^.]*:\s*$/i.test(text.replace(/\[[^\]]*\]/g, "").trimEnd()) ? named : "";
			return [];
		}
		// Another company in the line may be what it is about: "competes with Bolt".
		const words = plain(text);
		if (!subject || names.some((name) => name !== subject && ` ${words} `.includes(` ${name} `))) return [];
		const wrong = [...text.matchAll(/F[0-9a-f]{6}/g)].map(([id]) => id).filter((id) => {
			const fact = facts.get(id), title = fact ? titleOf(fact) : "";
			return !title.includes(` ${subject} `) && names.some((name) => title.includes(` ${name} `));
		});
		return wrong.length ? [{ line: index + 1, text: text.trim().slice(0, 300), ids: [...new Set(wrong)], names: [subject] }] : [];
	});
}
