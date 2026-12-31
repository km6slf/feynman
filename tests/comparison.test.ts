import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { asksToCompare, compare, gaps, ownRankings, ownText, placeComparison, registerComparison, workedOut } from "../extensions/research-tools/comparison.js";
import { checkDraft, type Fact, registerFactLedgerTools } from "../extensions/research-tools/fact-ledger.js";
import { mixedOnlineShares } from "../extensions/research-tools/meaning.js";
import { onlyAddress, sourceKey } from "../extensions/research-tools/source-text.js";

const fact = (id: string, quote: string, source: string, scale?: string): [string, Fact] => [id, { id, claim: quote, quote, source, read_as: "text", context: quote, text_sha256: "", checked_at: "", ...(scale ? { scale } : {}) }];
const ACME = "https://example.com/acme.htm", BOLT = "https://example.com/bolt.htm";
const facts = new Map<string, Fact>([
	fact("Faaaaa1", "Acme net sales were $100 million in fiscal 2025 and $120 million in fiscal 2026.", ACME),
	fact("Faaaaa2", "Acme operating income was $5 million in fiscal 2025 and $4.8 million in fiscal 2026.", ACME),
	fact("Fbbbbb1", "Bolt net sales were $400 million in fiscal 2025 and $420 million in fiscal 2026.", BOLT),
	fact("Fbbbbb2", "Bolt operating income was $8 million in fiscal 2025 and $12.6 million in fiscal 2026.", BOLT),
]);
const values = (rows: [string, string, string, string][]) => rows.map(([subject, period, figure, id]) => ({ subject, period, figure, fact: id }));
const SALES = { name: "Net sales", values: values([["Acme", "FY2025", "$100 million", "Faaaaa1"], ["Acme", "FY2026", "$120 million", "Faaaaa1"], ["Bolt", "FY2025", "$400 million", "Fbbbbb1"], ["Bolt", "FY2026", "$420 million", "Fbbbbb1"]]) };
const INCOME = { name: "Operating income", shareOf: "Net sales", values: values([["Acme", "FY2025", "$5 million", "Faaaaa2"], ["Acme", "FY2026", "$4.8 million", "Faaaaa2"], ["Bolt", "FY2025", "$8 million", "Fbbbbb2"], ["Bolt", "FY2026", "$12.6 million", "Fbbbbb2"]]) };

test("code works out growth and shares and ranks both sides", () => {
	const { text, problems } = compare([SALES, INCOME], facts);
	assert.deepEqual(problems, []);
	assert.match(text, /\| Net sales growth \| FY2026 \| \+20\.0% \(our calculation from \[Faaaaa1\]: 120 ÷ 100 − 1\) \| \+5\.0%/);
	assert.match(text, /Bolt had the larger net sales in FY2026, compared with Acme\. Net sales growth was higher at Acme than at Bolt in FY2026 \(\+20\.0% against \+5\.0%\)\./);
	assert.match(text, /Operating margin on net sales was higher at Acme than at Bolt in FY2025 \(5% against 2%\) and FY2026 \(4% against 3%\)\. From FY2025 to FY2026, operating margin on net sales fell at Acme and rose at Bolt\./);
});

test("a figure that is not in its fact, a quarter, and mixed units are refused", () => {
	const wrong = compare([{ name: "Net sales", values: values([["Acme", "FY2025", "$110 million", "Faaaaa1"], ["Bolt", "Q4 FY2026", "5%", "Fbbbbb1"], ["Bolt", "FY2025", "$400 million", "Fccccc1"]]) }], facts);
	assert.equal(wrong.text, "");
	assert.match(wrong.problems.join("\n"), /"Q4 FY2026" is not a year[\s\S]*no saved fact Fccccc1[\s\S]*mixed[\s\S]*\$110 million in FY2025 \[Faaaaa1\]\. The fact does not state/);
	assert.match(compare([{ ...SALES, notSameMeasure: "Bolt leaves out fuel" }], facts).text, /The figures for net sales do not measure the same thing \(Bolt leaves out fuel\), so they are not ranked/);
	assert.match(compare([{ ...INCOME }], facts).problems.join(), /shareOf must name another measure/);
});

test("code keeps its section, and rankings in other words are sent back", () => {
	const compared = compare([SALES, INCOME], facts), draft = "# Report\n\n## Summary\n\nAcme sold $120 million [Faaaaa1].\n\n## Risks\n\nBoth name rain.";
	const placed = placeComparison(draft, compared.text);
	assert.ok(placed.indexOf("## Summary") < placed.indexOf("## Comparison by figures") && placed.indexOf("## Comparison by figures") < placed.indexOf("## Risks"));
	assert.equal(placeComparison(placed.replace("higher at Acme", "higher at Bolt"), compared.text), placed);
	assert.equal(ownText(placed).split("\n").length, placed.split("\n").length);
	assert.doesNotMatch(ownText(placed), /Net sales growth/);
	assert.deepEqual(ownRankings(placed, compared), []);
	const added = `${placed}\n\nAcme grew faster than Bolt.\n\n- Bolt: stronger margins.\n\nBolt's margin rose. Net sales growth was higher at Acme than at Bolt in FY2026 (+20.0% against +5.0%).`;
	assert.deepEqual(ownRankings(added, compared), ["Acme grew faster than Bolt.", "- Bolt: stronger margins."]);
	assert.deepEqual(["Compare Acme and Bolt", "Acme vs. Bolt margins", "How do solar cells age?"].map(asksToCompare), [true, true, false]);
});

test("the tool saves the comparison, and the check puts it back into the text", async () => {
	const tools = new Map<string, { execute: (...args: unknown[]) => Promise<{ details: Record<string, unknown> }> }>();
	const pi = { on() {}, registerTool(tool: { name: string }) { tools.set(tool.name, tool as never); } } as never;
	registerComparison(pi);
	registerFactLedgerTools(pi);
	const cwd = mkdtempSync(join(tmpdir(), "compare-")), ledger = "deal-facts.jsonl", path = "deal-cited.md";
	// The ledger accepts only IDs that belong to their content.
	const ids = new Map([...facts].map(([id, { claim, quote, source }]) => [id, `F${createHash("sha256").update(JSON.stringify([sourceKey(source), claim, quote])).digest("hex").slice(0, 6)}`]));
	const real = <T>(value: T): T => JSON.parse([...ids].reduce((text, [made, id]) => text.replaceAll(made, id), JSON.stringify(value))) as T;
	writeFileSync(join(cwd, ledger), [...facts.values()].map((item) => JSON.stringify(real(item))).join("\n"));
	const run = async (name: string, params: object) => (await tools.get(name)!.execute("1", params, undefined, undefined, { cwd })).details;
	assert.equal((await run("feynman_compare", { ledger, measures: real([SALES, INCOME]) })).ok, true);
	writeFileSync(join(cwd, path), real("# Deal\n\n## Summary\n\nAcme sold $120 million in FY2026 [Faaaaa1]. Bolt had stronger sales than Acme.\n"));
	const first = await run("feynman_fact_check", { path, ledger });
	assert.deepEqual([first.ok, (first.ownRankings as { sentences: string[] }).sentences], [false, ["Bolt had stronger sales than Acme."]]);
	assert.match(readFileSync(join(cwd, path), "utf8"), /## Comparison by figures[\s\S]*Net sales growth/);
	writeFileSync(join(cwd, path), readFileSync(join(cwd, path), "utf8").replace(" Bolt had stronger sales than Acme.", ""));
	const second = await run("feynman_fact_check", { path, ledger, output: "deal.md" });
	assert.equal(second.ok, true, JSON.stringify(second));
	const report = readFileSync(join(cwd, "deal.md"), "utf8");
	assert.match(report, /\+20\.0% \(our calculation[^)]*120 ÷ 100 − 1\)/);
	assert.doesNotMatch(report, /\[F[0-9a-f]{6}/);
});

test("segments are added up, and measures of the question that are missing are named", () => {
	const segments = new Map([...facts, fact("Fccccc1", "Bolt online sales were $9.6 billion in fiscal 2026 at home.", BOLT), fact("Fccccc2", "Bolt online sales were $5.8 billion in fiscal 2026 abroad.", BOLT), fact("Fccccc3", "Acme online sales were $2.0 billion in fiscal 2026.", ACME)]);
	const online = { name: "Online sales", values: values([["Acme", "FY2026", "$2.0 billion", "Fccccc3"], ["Bolt", "FY2026", "$9.6 billion + $5.8 billion", "Fccccc1, Fccccc2"]]) };
	const { text, problems } = compare([online], segments);
	assert.deepEqual(problems, []);
	assert.match(text, /\$15\.4 billion \(our calculation from \[Fccccc1, Fccccc2\]: 9\.6 \+ 5\.8\) \|/);
	assert.match(text, /Bolt had the larger online sales in FY2026/);
	const question = "Compare Acme and Bolt: revenue, operating margin, e-commerce growth, and membership fee income.";
	assert.deepEqual(gaps([INCOME, online], question), ['The question asks for "membership fee income", and no measure covers it.']);
	assert.deepEqual(gaps([{ ...SALES, values: SALES.values.slice(1) }], ""), ["Net sales: FY2025 has a figure for Bolt and none for Acme."]);
	assert.doesNotMatch(compare([{ ...SALES, shareOf: "Net sales" }], facts).text, /share of/);
});

test("two measures under one name are refused, and a measure of one subject is not ranked", () => {
	const mixed = new Map([...facts, fact("Fddddd1", "Net sales for e-commerce represented approximately 7% of net sales in 2025.", ACME), fact("Fddddd2", "Digitally-enabled sales represented 11% of net sales in 2026.", ACME)]);
	const share = values([["Acme", "FY2025", "7%", "Fddddd1"], ["Acme", "FY2026", "11%", "Fddddd2"]]);
	assert.match(compare([SALES, { name: "Digitally-enabled / e-commerce sales", values: share }], mixed).problems.join("\n"), /names two measures[\s\S]*FY2026 is about digitally-enabled sales and FY2025 about e-commerce/);
	const { text, problems } = compare([SALES, { name: "Bolt operating income", values: INCOME.values.slice(2) }], facts);
	assert.deepEqual(problems, []);
	assert.match(text, /\| Operating income \| FY2025 \| – \|/);
	assert.match(text, /- Only Bolt has figures for operating income here, so there is no ranking\. The growth was \+57\.5% in FY2026\./);
});

test("a result of the comparison may be repeated beside its facts", () => {
	const results = workedOut(compare([SALES, INCOME], facts).text), check = (text: string) => checkDraft(text, facts, undefined, results).problems.figuresNotInFact.map(({ figures }) => figures);
	assert.deepEqual(check("Acme net sales rose +20.0% in FY2026 [Faaaaa1]. Bolt's margin was 3.0% [Fbbbbb1, Fbbbbb2]."), []);
	assert.equal(check("Acme net sales rose +5.0% in FY2026 [Faaaaa1].").length, 1);
	assert.equal(mixedOnlineShares("Acme disclosed digitally-enabled sales at 11% of total net sales in FY2026 (up from ~7% e-commerce in FY2025).").length, 1);
});

test("a rounded amount is in its fact, a wrong one is not", () => {
	const exact = new Map([fact("Feeeee1", "Net sales $ 706,413 $ 674,538", BOLT, "m")]), check = (text: string) => checkDraft(text, exact).problems.figuresNotInFact.length;
	assert.deepEqual([check("Net sales were $706.4B [Feeeee1]."), check("Net sales were $674.5 billion [Feeeee1]."), check("Net sales were $706.5B [Feeeee1]."), check("Net sales were $706.4M [Feeeee1].")], [0, 0, 1, 1]);
});

test("a part of a company does not stop the ranking of the companies", () => {
	const part = { subject: "Bolt (Tools)", period: "FY2026", figure: SALES.values.find(({ subject }) => subject === "Bolt")!.figure, fact: SALES.values.find(({ subject }) => subject === "Bolt")!.fact };
	const plain = compare([SALES], facts), withPart = compare([{ ...SALES, values: [...SALES.values, part] }], facts);
	const ranking = (text: string) => text.split("What the table shows:")[1];
	assert.deepEqual(withPart.problems, []);
	assert.equal(ranking(withPart.text), ranking(plain.text));
	assert.match(compare([{ ...SALES, name: "Net sales — Acme (release)" }], facts).problems.join(" "), /short name/);
	assert.match(compare([{ ...SALES, name: "Net sales (share of total revenue gives the margin)" }], facts).problems.join(" "), /short name/);
	assert.doesNotMatch(compare([{ ...SALES, name: "Net sales (GAAP)" }], facts).problems.join(" "), /short name/);
});

test("a source written as a title and an address is that address", () => {
	assert.equal(onlyAddress("Bolt Annual Report: https://www.sec.gov/a/b.htm"), "https://www.sec.gov/a/b.htm");
	assert.equal(onlyAddress("bolt-2026 (https://www.sec.gov/a/b.htm)"), "https://www.sec.gov/a/b.htm");
	assert.equal(onlyAddress("https://x.org/a_(b)"), "https://x.org/a_(b)");
	assert.equal(onlyAddress("https://a.org/1 and https://b.org/2"), "https://a.org/1 and https://b.org/2");
	assert.equal(onlyAddress("data/my file.csv"), "data/my file.csv");
});
