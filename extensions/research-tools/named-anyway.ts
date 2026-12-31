type Page = { url: string; content: string };
export type Named = { source: string; term: string; passage: string };

const NAMING = /\b(?:nam(?:e[sd]?|ing)|list(?:s|ed)?|mention(?:s|ed)?|discuss(?:es|ed)?|identif(?:y|ies|ied)|address(?:es|ed)?)\b/i;
const RISK = /\b(?:risks?|advers\w+|liabilit\w+|attacks?|threats?|competit\w+|laws?|regulat\w+|harm\w*|litigation)\b/i;
/** Whether a figure is printed is checked elsewhere: its name stands in every filing. */
const MEASURE = /\b(?:income|revenues?|sales|margins?|fees?|profits?|earnings|growth)\b/i;
const riskWords = (text: string) => new Set((text.match(new RegExp(RISK, "gi")) ?? []).map((word) => word.toLowerCase())).size;
const SEARCHES = /\bsearch(?:ed|es)?\b[^"“()]{0,40}((?:["“][^"”]+["”](?:,|\s|and|or)*)+)/gi;

/**
 * "Item 1A does not name AI (not found; searched for "AI")", while the opened report writes about AI in ten places.
 * That a search was run says nothing about what it found. Two sentences about a risk are enough to show the agent.
 */
export function namedAnyway(absences: string[], pages: Page[]): Named[] {
	const found: Named[] = [];
	for (const text of absences.filter((item) => NAMING.test(item))) {
		const terms = [...new Set([...text.matchAll(SEARCHES)].flatMap((match) => [...match[1]!.matchAll(/["“]([^"”]+)["”]/g)].map((term) => term[1]!.trim())))].filter((term) => !MEASURE.test(term));
		for (const term of terms) for (const { url, content } of pages) {
			// "AI" is not the "ai" of another word.
			const word = new RegExp(`(?<![\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, /^[A-Z]{2,}$/.test(term) ? "u" : "iu");
			if (!word.test(content)) continue;
			const passages = [...new Set(content.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").split(/(?<=[.;])\s+(?=[\p{Lu}(•])/u).filter((sentence) => sentence.length > 40 && sentence.length < 900 && word.test(sentence) && RISK.test(sentence)))].sort((left, right) => riskWords(right) - riskWords(left));
			if (passages.length >= 2) found.push(...passages.slice(0, 3).map((passage) => ({ source: url, term, passage: passage.slice(0, 420) })));
		}
	}
	return [...new Map(found.map((item) => [item.passage, item])).values()].slice(0, 6);
}
