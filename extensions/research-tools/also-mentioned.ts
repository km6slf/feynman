const HEADING = /^#{1,6}\s*(?:\d+\.\s*)?also mentioned\b/i;
const wordsOf = (text: string): Set<string> => new Set(text.replace(/https?:\/\/\S+/g, " ").toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []);
const addressesIn = (text: string): string[] => (text.match(/https?:\/\/[^\s<>|]+/g) ?? []).map((url) => url.replace(/[).,;]+$/, ""));

export type Cited = { key: string; title: string };

/**
 * "Also mentioned" says that no finding relies on a checked quote from its sources. Agents list cited sources there too,
 * which makes that sentence false. Those entries go; an address that only they had moves to the entry in Sources.
 */
export function withoutCited(body: string, cited: Cited[], keyOf: (source: string) => string): { body: string; otherAddresses: Map<string, string[]> } {
	const lines = body.split("\n"), otherAddresses = new Map<string, string[]>(), start = lines.findIndex((line) => HEADING.test(line));
	if (start < 0) return { body, otherAddresses };
	const next = lines.findIndex((line, index) => index > start && /^#{1,6}\s/.test(line)), end = next < 0 ? lines.length : next;
	const keys = new Set(cited.map(({ key }) => key));
	const isCited = (part: string): boolean => {
		const urls = addressesIn(part);
		if (urls.length && urls.every((url) => keys.has(keyOf(url)))) return true;
		// The journal's page and the arXiv copy of one paper have the same title.
		const words = wordsOf(part);
		const same = cited.find(({ title }) => { const wanted = [...wordsOf(title)]; return wanted.length >= 5 && wanted.filter((word) => words.has(word)).length >= wanted.length * 0.9; });
		if (!same) return false;
		const others = urls.filter((url) => !keys.has(keyOf(url)));
		if (others.length) otherAddresses.set(same.key, [...new Set([...(otherAddresses.get(same.key) ?? []), ...others])]);
		return true;
	};
	const section = lines.slice(start + 1, end).flatMap((line) => {
		if (!/^\s*(?:[-*]|\d+\.)\s/.test(line)) return [line];
		const parts = line.split(/\s+;\s+/), kept = parts.filter((part) => !isCited(part));
		if (!kept.length) return [];
		return [kept.length < parts.length ? `- ${kept.join(" ; ").replace(/^\s*(?:[-*]|\d+\.)\s+/, "")}` : line];
	});
	const listed = section.some((line) => /^\s*(?:[-*]|\d+\.)\s/.test(line));
	return { body: [...lines.slice(0, start), ...(listed ? [lines[start]!, ...section] : []), ...lines.slice(end)].join("\n").trimEnd(), otherAddresses };
}
