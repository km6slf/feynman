import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import { createRequestPacer } from "./request-pacer.js";

type Load = (url: string) => Promise<unknown>;
type Company = { cik: number; name: string; ticker: string };
type Filing = { form: string; period: string; filed: string; url: string; releases: { filed: string; urls: string[] }[] };
export type CompanyFilings = { company: Company; filings: Filing[] };

const TIMEOUT_MS = 10_000, GAP_MS = 150;
const pace = createRequestPacer();

/** The SEC serves these lists without a key, and asks for fewer than ten requests a second. */
const loadJson: Load = (url) => pace(GAP_MS, async () => {
	const response = await fetch(url, { headers: { "User-Agent": "feynman-company-filings/1.0", "Accept-Encoding": "gzip" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
	if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
	return response.json();
});

const LEGAL = /\b(?:inc|incorporated|corp|corporation|co|company|companies|plc|ltd|limited|holdings?|group|sa|nv|ag|se|lp|llc|the|new|de|com)\b/g;
const plain = (name: string) => name.toLowerCase().replace(/[.'’]/g, "").replace(/[^\p{L}\p{N}&]+/gu, " ").replace(LEGAL, " ").replace(/\s+/g, " ").trim();

let listed: Promise<Company[]> | undefined;
async function companies(load: Load): Promise<Company[]> {
	const read = async () => Object.values(await load("https://www.sec.gov/files/company_tickers.json") as Record<string, { cik_str: number; title: string; ticker: string }>).map((row) => ({ cik: row.cik_str, name: row.title, ticker: row.ticker }));
	if (load !== loadJson) return read();
	listed ??= read();
	return listed.catch((error: unknown) => { listed = undefined; throw error; });
}

/** The list is sorted by size, so the first company whose name begins with the words is the one that people mean. */
export function findCompany(name: string, all: Company[]): Company | undefined {
	const wanted = plain(name);
	if (wanted.length < 2) return undefined;
	// "Lowe's" is listed as LOWES COMPANIES, and the question may only have given the possessive.
	return all.find((company) => plain(company.name) === wanted) ?? all.find((company) => plain(company.name) === `${wanted}s`) ?? all.find((company) => company.ticker === name.trim()) ?? all.find((company) => plain(company.name).startsWith(`${wanted} `));
}

const ABOUT_FILINGS = /\b(?:10-K|annual reports?|earnings|filings?|fiscal|SEC|shareholders?|investors?|investments?|stocks?|revenues?|operating margins?)\b/i;
const NOT_A_NAME = /^(?:analy[sz]e|answer|are|assess|build|can|compare|describe|did|do|does|evaluate|explain|find|for|from|give|has|have|how|in|is|list|of|on|report|review|show|summari[sz]e|tell|the|to|use|using|was|were|what|when|where|which|who|why|with|write|SEC|FY\d*|Q[1-4]|AI|US|USA|U\.S\.?|GAAP|EPS|CEO)$/i;

/** "Compare Costco and Walmart ...": the runs of capitalized words that can be company names. */
export function namesIn(question: string): string[] {
	if (!ABOUT_FILINGS.test(question)) return [];
	const names: string[] = [];
	let run: string[] = [];
	const close = () => { if (run.length) names.push(run.join(" ")); run = []; };
	for (const raw of question.split(/\s+/)) {
		const word = raw.replace(/^["“'(]+|(?:['’]s)?["”')?!,;:.]*$/g, "");
		if (/^\p{Lu}/u.test(word) && !NOT_A_NAME.test(word)) run.push(word); else close();
		if (/[,;:.?!)]$/.test(raw)) close();
	}
	close();
	return [...new Set(names)].slice(0, 6);
}

/** The latest annual reports of a company, each with the earnings releases that came between the end of its year and the report. */
export async function filingsOf(company: Company, years: number, load: Load = loadJson): Promise<CompanyFilings> {
	const base = `https://www.sec.gov/Archives/edgar/data/${company.cik}`;
	const { filings: { recent } } = await load(`https://data.sec.gov/submissions/CIK${String(company.cik).padStart(10, "0")}.json`) as { filings: { recent: Record<"form" | "filingDate" | "reportDate" | "accessionNumber" | "primaryDocument" | "items", string[]> } };
	const rows = recent.form.map((form, index) => ({ form, filed: recent.filingDate[index]!, period: recent.reportDate[index]!, folder: `${base}/${recent.accessionNumber[index]!.replaceAll("-", "")}`, main: recent.primaryDocument[index]!, items: recent.items[index] ?? "" }));
	const annual = rows.filter(({ form }) => /^(?:10-K|20-F|40-F)$/.test(form)).slice(0, years);
	const filings = await Promise.all(annual.map(async (row): Promise<Filing> => {
		const results = rows.filter((other) => other.form === "8-K" && /\b2\.02\b/.test(other.items) && other.filed > row.period && other.filed <= row.filed).slice(0, 3);
		const releases = await Promise.all(results.map(async (release) => {
			const names = await load(`${release.folder}/index.json`).then((value) => (value as { directory: { item: { name: string }[] } }).directory.item.map(({ name }) => name), () => [] as string[]);
			const documents = names.filter((name) => /\.(?:html?|pdf)$/i.test(name) && !/index|^R\d+\.htm/i.test(name) && name !== release.main).slice(0, 4);
			return { filed: release.filed, urls: (documents.length ? documents : [release.main]).map((name) => `${release.folder}/${name}`) };
		}));
		return { form: row.form, period: row.period, filed: row.filed, url: `${row.folder}/${row.main}`, releases };
	}));
	return { company, filings };
}

export const showFilings = ({ company, filings }: CompanyFilings): string => [
	`${company.name} (${company.ticker})`,
	...filings.flatMap(({ form, period, filed, url, releases }) => [
		`- Annual report (${form}) for the fiscal year ended ${period}, filed ${filed}: ${url}`,
		...releases.map((release) => `- Results release for that year, filed ${release.filed}: ${release.urls.join(" , ")}`),
	]),
].join("\n");

/** The filings that a question needs, or nothing when it is not about companies or the lists cannot be reached. */
export async function filingsForQuestion(question: string, years: number, load: Load = loadJson): Promise<CompanyFilings[]> {
	const names = namesIn(question);
	if (!names.length) return [];
	const all = await companies(load).catch(() => [] as Company[]);
	const found = [...new Map(names.flatMap((name) => findCompany(name, all) ?? []).map((company) => [company.cik, company])).values()];
	const read = await Promise.all(found.map((company) => filingsOf(company, years, load).catch(() => undefined)));
	return read.filter((item): item is CompanyFilings => Boolean(item?.filings.length));
}

/** Agents put a file name into a folder that they remember wrongly. The company's number in the address is enough to show the right ones. */
export async function rightAddress(wrong: string, load: Load = loadJson): Promise<string | undefined> {
	const [, cik, file = ""] = /^https?:\/\/(?:www\.)?sec\.gov\/Archives\/edgar\/data\/0*(\d+)\/(?:\S*\/)?([^/\s?#]*)/i.exec(wrong) ?? [];
	if (!cik) return undefined;
	const { filings } = await filingsOf({ cik: Number(cik), name: "", ticker: "" }, 3, load);
	const same = filings.flatMap(({ url, releases }) => [url, ...releases.flatMap(({ urls }) => urls)]).find((url) => file && url.toLowerCase().endsWith(`/${file.toLowerCase()}`));
	if (same) return same === wrong ? undefined : `[Feynman] The document exists at another address. Open this one with fetch_content: ${same}`;
	return filings.length ? `[Feynman] That address is wrong, and the filing is not missing. These are the company's filings, from the SEC's list. Open the one you need with fetch_content:\n${showFilings({ company: { cik: Number(cik), name: "", ticker: "" }, filings }).split("\n").slice(1).join("\n")}` : undefined;
}

/** Facts can be saved only from pages that fetch_content opened, and the filing list needs no search in raw files. */
export const downloadsFilings = (command: string): boolean => /\bsec\.gov\b/i.test(command) && /\b(?:curl|wget|requests\.|urllib|urlopen|httpx|fetch\()/.test(command);

export function registerCompanyFilingsTool(pi: ExtensionAPI, load: Load = loadJson): void {
	pi.on("tool_call", (event) => {
		if (event.toolName !== "bash" || !downloadsFilings(String((event.input as { command?: unknown }).command ?? ""))) return undefined;
		return { block: true, reason: "[Feynman] Do not download from sec.gov in a shell: facts cannot be saved from such files. feynman_company_filings gives the addresses of a company's annual reports and earnings releases, from a name or ticker. Open them with fetch_content and search them with get_search_content and findText." };
	});
	pi.on("tool_result", async (event) => {
		if (event.toolName !== "fetch_content") return undefined;
		const text = event.content.map((part) => part.type === "text" ? part.text : "").join("\n"), input = event.input as { url?: unknown; urls?: unknown };
		if (!/\bHTTP 40[34]\b/.test(text.slice(0, 2000))) return undefined;
		const urls = [input.url, ...(Array.isArray(input.urls) ? input.urls : [])].filter((url): url is string => typeof url === "string" && /sec\.gov\/Archives\/edgar\/data\//i.test(url)).slice(0, 3);
		const notes = (await Promise.all(urls.map((url) => rightAddress(url, load).catch(() => undefined)))).filter((note): note is string => Boolean(note));
		return notes.length ? { content: [...event.content, { type: "text" as const, text: [...new Set(notes)].join("\n") }] } : undefined;
	});
	pi.registerTool({
		name: "feynman_company_filings",
		label: "Company Filings",
		description: "Gives the addresses of a listed company's latest annual reports and of the earnings releases for the same years, from the filing list of the U.S. Securities and Exchange Commission. Use it instead of a web search for a company's official figures, and before you call a filing missing or out of reach. Open the addresses with fetch_content.",
		parameters: Type.Object({
			company: Type.String({ description: "Name or ticker, such as \"Costco\" or \"COST\"." }),
			years: Type.Optional(Type.Number({ description: "How many fiscal years, from 1 to 6. Default 2." })),
		}),
		async execute(_id, params) {
			const say = (text: string, details: Record<string, unknown> = {}) => ({ content: [{ type: "text" as const, text }], details });
			try {
				const company = findCompany(params.company, await companies(loadJson));
				if (!company) return say(`No listed company "${params.company}" in the SEC's list. Try the ticker, or the name that its filings use. Companies that are not listed in the United States are not in it.`);
				const result = await filingsOf(company, Math.min(6, Math.max(1, Math.round(params.years ?? 2))));
				return say(`${showFilings(result)}\n\nCheck that this is the company you mean.`, { ...result });
			} catch (error) {
				return say(`The SEC's filing list could not be read: ${error instanceof Error ? error.message : String(error)}. Try again, or search the web for the filing.`);
			}
		},
	});
}
