import assert from "node:assert/strict";
import test from "node:test";

import { downloadsFilings, filingsForQuestion, findCompany, namesIn, registerCompanyFilingsTool, showFilings } from "../extensions/research-tools/company-filings.js";
import { registerPlanCheck, withQuestion } from "../extensions/research-tools/plan-check.js";

const LIST = { 0: { cik_str: 7, ticker: "BLT", title: "BOLT WHOLESALE CORP /NEW" }, 1: { cik_str: 8, ticker: "NUT", title: "Nut Inc." }, 2: { cik_str: 9, ticker: "BLTX", title: "Bolt Threads, Inc." } };
const recent = {
	form: ["8-K", "10-K", "8-K", "8-K", "10-K", "10-K"], filingDate: ["2026-12-10", "2026-10-07", "2026-09-24", "2026-05-28", "2025-10-08", "2024-10-09"], reportDate: ["2026-12-10", "2026-08-30", "2026-09-24", "2026-05-28", "2025-08-31", "2024-09-01"],
	accessionNumber: ["7-26-9", "7-26-8", "7-26-7", "7-26-5", "7-25-8", "7-24-8"], primaryDocument: ["d.htm", "annual26.htm", "cover.htm", "q3.htm", "annual25.htm", "annual24.htm"], items: ["2.02,9.01", "", "2.02,9.01", "2.02", "", ""],
};
const load = async (url: string) => {
	if (url.endsWith("company_tickers.json")) return LIST;
	if (url.endsWith("CIK0000000007.json")) return { filings: { recent } };
	if (url.endsWith("/7267/index.json")) return { directory: { item: ["cover.htm", "release.htm", "R1.htm", "7-index.html", "logo.jpg"].map((name) => ({ name })) } };
	throw new Error("HTTP 404");
};
const QUESTION = "Compare Bolt and Nut as long-term investments using their two most recent full fiscal years: revenue. Use official filings.";

test("company names are read from questions about companies", () => {
	assert.deepEqual(namesIn(QUESTION), ["Bolt", "Nut"]);
	assert.deepEqual(namesIn("What were Home Depot's revenue and Lowe's margins in FY2025?"), ["Home Depot", "Lowe"]);
	assert.deepEqual(namesIn("How do Transformers scale at test time?"), []);
});

test("a name finds the largest company that begins with it", () => {
	const all = Object.values(LIST).map((row) => ({ cik: row.cik_str, name: row.title, ticker: row.ticker }));
	assert.equal(findCompany("Bolt", all)?.cik, 7);
	assert.equal(findCompany("Bolt Threads", all)?.cik, 9);
	assert.equal(findCompany("NUT", all)?.cik, 8);
	assert.equal(findCompany("Bol", all), undefined);
	assert.equal(findCompany("Lowe", [{ cik: 1, name: "LOWES COMPANIES INC", ticker: "LOW" }])?.cik, 1);
});

test("each annual report comes with the release for its year, and goes into the brief once", async () => {
	const found = await filingsForQuestion(QUESTION, 2, load), text = showFilings(found[0]!);
	assert.equal(found.length, 1);
	assert.deepEqual(text.match(/https:\S+/g), ["https://www.sec.gov/Archives/edgar/data/7/7268/annual26.htm", "https://www.sec.gov/Archives/edgar/data/7/7267/release.htm", "https://www.sec.gov/Archives/edgar/data/7/7258/annual25.htm"]);
	const brief = withQuestion(QUESTION, "# Brief: Bolt\n1. revenue", false, found);
	assert.match(brief, /They exist\. Open them by address/);
	assert.equal(withQuestion(QUESTION, brief, false, found), brief);
	assert.doesNotMatch(withQuestion(QUESTION, "# Brief: Bolt"), /Securities/);
	const both = [...found, { company: { cik: 8, name: "Nut Inc.", ticker: "NUT" }, filings: found[0]!.filings }];
	for (const own of ["# T1: Bolt (BLT)\nCompare with Nut later.", "Find sales of Bolt.\nSave to outputs/.drafts/bolt-nut-facts.jsonl"]) assert.doesNotMatch(withQuestion(QUESTION, own, false, both), /Nut Inc/, own);
	assert.match(withQuestion(QUESTION, "# Plan", true, both), /BOLT WHOLESALE[\s\S]*Nut Inc/);
});

test("a question without companies, or a list that cannot be reached, gives nothing", async () => {
	assert.deepEqual(await filingsForQuestion("How do solar cells age?", 2, load), []);
	assert.deepEqual(await filingsForQuestion(QUESTION, 2, async () => { throw new Error("offline"); }), []);
});

test("a wrong SEC address is answered with the right one", async () => {
	const handlers: ((event: unknown) => Promise<{ content: { text: string }[] } | undefined>)[] = [];
	registerCompanyFilingsTool({ on: (name: string, handler: never) => name === "tool_result" && handlers.push(handler), registerTool: () => {} } as never, load);
	const ask = async (url: string, text = "Error: HTTP 404: Not Found") => (await handlers[0]!({ toolName: "fetch_content", input: { url }, content: [{ type: "text", text }] }))?.content.at(-1)?.text;
	assert.match((await ask("https://www.sec.gov/Archives/edgar/data/7/7999/release.htm"))!, /another address.*\/data\/7\/7267\/release\.htm$/);
	assert.match((await ask("https://www.sec.gov/Archives/edgar/data/7/7999/other.htm"))!, /not missing[\s\S]*annual26\.htm/);
	assert.equal(await ask("https://www.sec.gov/Archives/edgar/data/7/7999/release.htm", "The full text"), undefined);
	assert.equal(await ask("https://bolt.example/release.htm"), undefined);
});

test("downloads from the SEC in a shell are told from searches in saved files", () => {
	for (const command of ['curl -s -A "x" "https://www.sec.gov/cgi-bin/browse-edgar?company=Bolt"', "python3 -c 'import urllib.request; urllib.request.urlopen(\"https://data.sec.gov/x.json\")'"]) assert.equal(downloadsFilings(command), true, command);
	for (const command of ["grep -n sec.gov outputs/.drafts/bolt-research.md", "curl -s https://bolt.example/", "cat > notes.md <<'EOF'\nhttps://www.sec.gov/Archives/x.htm\nEOF"]) assert.equal(downloadsFilings(command), false, command);
});

test("the first web search of a company question brings the filing list, once", async () => {
	const handlers: { name: string; handler: (event: unknown, ctx: unknown) => Promise<{ content: { text: string }[] } | undefined> }[] = [];
	registerPlanCheck({ on: (name: string, handler: never) => handlers.push({ name, handler }) } as never, {}, async (question, years) => filingsForQuestion(question, years, load));
	const search = async () => { for (const { name, handler } of handlers) if (name === "tool_result") { const reply = await handler({ toolName: "web_search", input: {}, content: [] }, { cwd: "/nowhere" }); if (reply) return reply.content.at(-1)!.text; } return undefined; };
	assert.equal(await search(), undefined);
	await handlers.find(({ name }) => name === "input")!.handler({ text: `/deepresearch ${QUESTION}` }, {});
	assert.match((await search())!, /known already[\s\S]*annual26\.htm/);
	assert.equal(await search(), undefined);
});
