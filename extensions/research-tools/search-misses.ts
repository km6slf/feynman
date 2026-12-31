import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { recommend } from "./recommended.js";
import { arrayValue, recordValue, stringValue } from "./science-database-utils.js";
import { testableScienceDatabases } from "./science-databases.js";

type Listed = { title: string; url: string };
type Search = (source: "arxiv" | "crossref", query: string) => Promise<Listed[]>;

const COMMON = new Set("the and for with from this that are was not how what arxiv pdf paper html com org www https http".split(" "));
const wordsOf = (text: string): Set<string> => new Set((text.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []).filter((word) => !COMMON.has(word) && !/^(?:19|20)\d\d$/.test(word)).map((word) => word.replace(/s$/, "")));

/** The share of the words of a query that the best result has in its title or address. */
export function bestMatch(query: string, results: Listed[]): number {
	const wanted = [...wordsOf(query)];
	if (!wanted.length) return 1;
	return Math.max(0, ...results.map(({ title, url }) => { const known = wordsOf(`${title} ${url}`); return wanted.filter((word) => known.has(word)).length / wanted.length; }));
}

/** The numbered list of sources that ends the results of one query. */
const listedIn = (text: string): Listed[] => [...text.matchAll(/\n\s*\d+\. ([^\n]+)\n\s+(https?:\S+)/g)].map((match) => ({ title: match[1]!, url: match[2]! }));

/** Words of a search for company figures, which no register of papers has. */
const COMPANY = /\b(?:10-[KQ]|earnings|annual report|investor relations|quarterly results|SEC filing|fiscal (?:year )?20\d\d|FY\s?20\d\d)\b/i;
const LOW = 0.4;
/** Registers always answer with something. A title counts as fitting when it has most words of the query. */
const FITS = 0.6;

/** The queries of a search whose results are about something else, such as "TeamSpeak" for "TS-LLM". */
export function missedQueries(queries: string[], text: string): string[] {
	const parts = text.split(/^## Query: /m).slice(1);
	return queries.filter((query, index) => {
		const listed = listedIn(parts.length ? parts[index] ?? "" : text);
		return listed.length > 0 && bestMatch(query, listed) < LOW;
	});
}

const searchIndex: Search = async (source, query) => {
	const result = await testableScienceDatabases.scienceDatabaseSearch({ source, query });
	return arrayValue(result.results).map(recordValue).flatMap((item) => {
		const title = stringValue(item.title), id = stringValue(item.arxivId) ?? stringValue(item.id), doi = stringValue(item.doi);
		const url = stringValue(item.url) ?? stringValue(item.absUrl) ?? (doi ? `https://doi.org/${doi}` : source === "arxiv" && id ? `https://arxiv.org/abs/${id.replace(/^.*\/abs\//, "")}` : undefined);
		return title && url ? [{ title: title.replace(/\s+/g, " "), url }] : [];
	});
};

/**
 * A search engine that is short of results answers with pages about other things. A verifier took that as proof that a
 * study does not exist and removed it. The registers of papers are asked as well, and only fitting titles are shown.
 */
export function registerSearchMisses(pi: ExtensionAPI, search: Search = searchIndex): void {
	pi.on("tool_result", async (event) => {
		if (event.toolName !== "web_search" || event.isError) return undefined;
		const input = event.input as { query?: unknown; queries?: unknown }, text = event.content.map((part) => part.type === "text" ? part.text : "").join("\n");
		const queries = (Array.isArray(input.queries) ? input.queries : [input.query]).filter((query): query is string => typeof query === "string");
		const missed = missedQueries(queries, text).slice(0, 4);
		if (!missed.length) return undefined;
		const lines = await Promise.all(missed.map(async (query) => {
			if (COMPANY.test(query)) return `- ${query}\n  For a listed company, feynman_company_filings gives the addresses of its annual reports and earnings releases.`;
			const plain = query.replace(/["“”]|\bsite:\S+/g, " ").replace(/\s+/g, " ").trim();
			const found = (await Promise.all((["arxiv", "crossref"] as const).map((source) => search(source, plain).catch(() => [])))).flat();
			const fitting = [...new Map(found.map((item) => [item.title.toLowerCase(), item])).values()].map((item) => ({ ...item, match: bestMatch(plain, [{ title: item.title, url: "" }]) })).filter(({ match }) => match >= FITS).sort((left, right) => right.match - left.match).slice(0, 3);
			recommend(fitting.map(({ url }) => url));
			return `- ${query}${fitting.map(({ title, url }) => `\n  Registers of papers have: ${title} — ${url}`).join("")}`;
		}));
		return { content: [...event.content, { type: "text" as const, text: `[Feynman] The web results for these queries are about something else. That is a failure of the search engine. It does not show that a source or a figure does not exist, so remove nothing because of it. Search for the full title without quotation marks, open the address that the research notes give, or use feynman_science_database_search:\n${lines.join("\n")}` }] };
	});
}
