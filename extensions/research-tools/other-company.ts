type Cited = { source: string; title?: string };
export type OtherCompany = { line: number; text: string; ids: string[]; about: string; of: string };

/** Filings carry the number of the company that made them. Its name is the first word of most of their titles. */
function companiesOf(facts: Map<string, Cited>): { nameOf: Map<string, string>; names: string[] } {
	const counts = new Map<string, Map<string, number>>(), numbers = new Map<string, string>();
	for (const [id, { source, title }] of facts) {
		const number = /\/edgar\/data\/(\d+)\//.exec(source)?.[1], word = /^[\p{L}'’]{3,}(?=[\s,.]|$)/u.exec(title ?? "")?.[0].toLowerCase();
		if (!number) continue;
		numbers.set(id, number);
		if (word && !/^(?:annual|report|earnings|fiscal|form|press|quarterly|exhibit|the)$/.test(word)) counts.set(number, new Map(counts.get(number)).set(word, (counts.get(number)?.get(word) ?? 0) + 1));
	}
	const names = new Map([...counts].map(([number, words]) => [number, [...words].sort((a, b) => b[1] - a[1])[0]![0]]));
	return { nameOf: new Map([...numbers].flatMap(([id, number]) => names.has(number) ? [[id, names.get(number)!] as const] : [])), names: [...new Set(names.values())] };
}

/**
 * "Nut: digitally-enabled comparable sales +21%", with a fact from Bolt's annual report. Researchers share one ledger, and
 * one of them took facts of the other company for its own. The figure is in the cited fact, so only the company gives it away.
 */
export function otherCompany(markdown: string, facts: Map<string, Cited>): OtherCompany[] {
	const { nameOf, names } = companiesOf(facts);
	if (names.length < 2) return [];
	const named = (text: string) => names.filter((name) => new RegExp(`(?<![\\p{L}])${name}(?![\\p{L}])`, "iu").test(text));
	const found: OtherCompany[] = [], headings: string[][] = [];
	let header: string[] = [];
	for (const [index, line] of markdown.split("\n").entries()) {
		const heading = /^(#{1,6})\s+(.*)/.exec(line);
		if (heading) { headings.length = Math.min(headings.length, heading[1]!.length); headings[heading[1]!.length] = named(heading[2]!); continue; }
		if (/^\s*\\?\*\s*(?:adjusted|excludes?|figures|note)\b/i.test(line)) continue;
		const cells = /^\s*\|/.test(line) ? line.split("|").slice(1, -1) : [];
		if (cells.length && !header.length) { header = cells; continue; }
		if (!cells.length) header = [];
		const above = headings.filter((item) => item?.length).at(-1) ?? [], context = above.length === 1 ? above[0] : undefined;
		const passages: { text: string; ids: string[]; around: string }[] = [];
		if (cells.length) cells.forEach((cell, column) => passages.push({ text: `${column ? cells[0] : ""} ${header[column] ?? ""} ${cell}`, ids: cell.match(/\bF[0-9a-f]{6}\b/g) ?? [], around: "" }));
		else {
			let from = 0;
			for (const tag of line.matchAll(/\[[^\]]*\bF[0-9a-f]{6}\b[^\]]*\]/g)) { passages.push({ text: line.slice(from, tag.index), ids: tag[0].match(/\bF[0-9a-f]{6}\b/g)!, around: line }); from = tag.index + tag[0].length; }
		}
		for (const { text, ids, around } of passages) {
			// "Lower than Nut" and "competes with Nut" name the company that the figure is not about.
			if (/\b(?:than|vs\.?|versus|against|compet\w+|rivals?|unlike|such as|both|neither|each|shared?|common)\b/i.test(text)) continue;
			const own = named(text), whole = named(around), about = own.length ? (own.length === 1 ? own[0] : undefined) : whole.length ? (whole.length === 1 ? whole[0] : undefined) : context;
			const others = [...new Set(ids)].filter((id) => nameOf.has(id) && nameOf.get(id) !== about);
			if (!about || !others.length || (context && others.every((id) => nameOf.get(id) === context))) continue;
			found.push({ line: index + 1, text: text.trim().slice(-200), ids: others, about, of: nameOf.get(others[0]!)! });
		}
	}
	return found;
}

const word = (name: string) => name.slice(0, 1).toUpperCase() + name.slice(1);

/** What the writer is told, per line. */
export const describeOther = ({ ids, about, of }: OtherCompany): string =>
	`this is about ${word(about)}, but ${ids.join(", ")} ${ids.length > 1 ? "come" : "comes"} from a filing of ${word(of)}. Take the statement out if it is only true of ${word(of)}, or cite the fact from ${word(about)}'s own filing`;
