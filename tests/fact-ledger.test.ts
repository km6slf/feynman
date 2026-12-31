import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { confirmLabels, formulas, recalculate, wrongDivisions } from "../extensions/research-tools/calculations.js";
import { checkDraft, checkFact, type Fact, lostScale, parseLedger, quantities, registerFactLedgerTools, removeInventedAddresses, renderReport, restoreFactIds, returnUncheckedReports, sentences, sourceKind, wrongResults } from "../extensions/research-tools/fact-ledger.js";
import { logSearch, missingPassages, passages, searchedTerms } from "../extensions/research-tools/page-search.js";
import { captureSourceText, findQuote, nearestPassage, registerSourceCapture, sourceKey, SourceTexts } from "../extensions/research-tools/source-text.js";
import { addedRank, filingsNotRead, foreignSources, foreignSubjects, measuresOf, mixedMeasures, isExclusive, quarterOfAYear, rankedRisks, weakReasons, leftOutScope, editingNotes, leadWithoutRates, marginWithoutFigures, omittedFigures, bothMoveAlike, salesOrRevenue, signedShares, unsavedFigures, quarterLabelOnYears, mixedOnlineShares, flatSales, onlyPartsRead, reportNotOpened, flatWithGrowth, differentProfits, mixedAmounts, subjectBefore, subjectLeftOut, speedWithoutRates, textOfLedger, wrongDirections } from "../extensions/research-tools/meaning.js";
import { swappedLabels } from "../extensions/research-tools/table-columns.js";
import { reviewGaps } from "../extensions/research-tools/review-gate.js";
import { annualReportsNotOpened, contradictionsOf, figuresLeftOut, growthToWorkOut, statedAfterTerm, topicsOf } from "../extensions/research-tools/unsaved-figures.js";
import { checkPeriod, leftOutExclusion, otherYear, statesDate, wrongYears } from "../extensions/research-tools/periods.js";
import { columnsOf, guessedYear, lostColumnsNote, pairedColumns, unconfirmedColumns } from "../extensions/research-tools/table-columns.js";

const PAPER = "https://example.org/sampling.pdf", REPO = "https://github.com/lab/notes/blob/main/measuring.md";
const page = (url: string, text: string, extra: Record<string, unknown> = {}) => ({ toolName: "fetch_content", input: { url }, content: [{ type: "text", text }], details: { urls: [url], successful: 1, title: "A page", mode: "readable", ...extra } });

function opened(...events: Parameters<typeof captureSourceText>[1][]): SourceTexts {
	const texts = new SourceTexts();
	for (const event of events) captureSourceText(texts, event, "/work");
	return texts;
}
const oracle = "On GSM8K with Qwen2.5-1.5B, Oracle@N rises from 52.9% at N = 1 to 96.4% at N = 64.";
const save = (texts: SourceTexts, claim: string, quote: string, source: string) => checkFact(texts, { claim, quote, source });
const problem = (result: ReturnType<typeof checkFact>) => ("problem" in result ? result.problem : "");
const fact = (result: ReturnType<typeof checkFact>): Fact => { assert.ok("fact" in result, problem(result)); return result.fact; };

test("a quote credited to the wrong source is refused and the right source is named", () => {
	const texts = opened(page(PAPER, `Intro. ${oracle} More.`), page(REPO, "How to measure pass@1 and pass@k."));
	assert.match(problem(save(texts, "Oracle@N reaches 96.4%", oracle, REPO)), /not in .*measuring\.md. It is in: .*sampling\.pdf/);
	assert.equal(fact(save(texts, "Oracle@N reaches 96.4%", oracle, PAPER)).source, PAPER);
});

test("notes, search pages, answers and files the agent wrote are not sources", () => {
	const quote = "Latent reasoning cuts inference energy by 45.2% in all tests.";
	const read = (path: string) => ({ toolName: "read", input: { path }, content: [{ type: "text", text: quote }] });
	const texts = opened(
		read("outputs/.drafts/x-research.md"),
		{ toolName: "write", input: { path: "tmp/page.txt", content: quote }, content: [{ type: "text", text: "ok" }] }, read("tmp/page.txt"),
		{ toolName: "web_search", input: {}, content: [{ type: "text", text: `https://arxiv.org/abs/2502.05171 ${quote}` }], details: { queries: ["x"] } },
		page("https://arxiv.org/abs/2502.05171", quote, { mode: "answer" }),
		{ ...page("https://arxiv.org/abs/2502.05171", quote), isError: true },
	);
	assert.deepEqual(texts.sources(), []);
	assert.match(problem(save(texts, "Cuts energy 45.2%", quote, "https://arxiv.org/abs/2502.05171")), /No text from this source/);
	assert.equal(opened(read("data/results.csv")).sources().length, 1);
});

test("a claim must use the figures, scale and currency of its quote", () => {
	const quote = "Revenue for the quarter was $4.2 million, up 8% from €3.9 million a year earlier.";
	const texts = opened(page(PAPER, quote));
	fact(save(texts, "Revenue was $4.2M, up 8 percent", quote, PAPER));
	assert.match(problem(save(texts, "Revenue was $4.2 billion", quote, PAPER)), /does not state \$4\.2 billion/);
	assert.match(problem(save(texts, "Revenue was €4.2 million", quote, PAPER)), /does not state/);
	assert.match(problem(save(texts, "Revenue rose 31%", quote, PAPER)), /does not state 31 %/);
	assert.match(problem(save(texts, "Revenue rose 8%", "Revenue rose 8%", PAPER)), /too short|not in the text/);
});

test("a formula that a page gives twice can be quoted once, and numbers stay whole", () => {
	const text = "four forced Waits change accuracy by +0.67+0.67 points (95% CI \\[−0.67,+2.00\\]\\[-0.67,\\\\,+2.00\\]) for 28% more thinking tokens: within a pre-specified ±5\\pm 5\\-point margin (exact p=0.50p=0.50), and none of 42 is significant";
	assert.ok(findQuote(text, "change accuracy by +0.67 points (95% CI [−0.67, +2.00]) for 28% more thinking tokens"));
	assert.ok(findQuote(text, "accuracy by +0.67+0.67 points (95% CI [−0.67,+2.00]) for 28% more"));
	assert.ok(findQuote(text, "within a pre-specified ±5-point margin (exact p=0.50), and none of 42 is significant"));
	assert.equal(findQuote(text, "change accuracy by +0.76 points (95% CI [−0.67, +2.00])"), undefined);
	assert.equal(findQuote("it needed 1010 samples and 6767 tokens", "it needed 10 samples and 67 tokens"), undefined);
	assert.equal(findQuote("the vote was split 50/50 among users", "the vote was split 50 among users"), undefined);
	assert.equal(findQuote("scores of 10.67+0.67 points were seen", "scores of 10.67 points were seen"), undefined);
	assert.equal(findQuote("scores of 0.67+0.675 points were seen", "scores of 0.67 points were seen"), undefined);
	assert.equal(findQuote("accuracy was 25 25 in both columns", "accuracy was 25 in both columns"), undefined);
});

test("calculations are repeated from the cited facts, and wrong ones block the report", () => {
	const row = (cells: string) => `<tr><td colspan="3"><font>${cells}</font></td></tr>`;
	const texts = opened(page(PAPER, `In millions. ${row("Operating income 11,685 10,383")} ${row("Membership fees 5,907 5,323")} Net sales were $297.2 billion, up from $269.9 billion.`));
	const income = fact(save(texts, "FY2026 operating income was $11,685 million vs $10,383 million", row("Operating income 11,685 10,383"), PAPER));
	const fees = fact(save(texts, "FY2026 fees were $5,907 million vs $5,323 million", row("Membership fees 5,907 5,323"), PAPER));
	const sales = fact(save(texts, "FY2026 net sales were $297.2 billion vs $269.9 billion", "Net sales were $297.2 billion, up from $269.9 billion.", PAPER));
	assert.equal(income.quote, "Operating income 11,685 10,383");
	const facts = new Map([income, fees, sales].map((item) => [item.id, item]));
	const from = `(our calculation from ${income.id}, [${sales.id}])`;
	const good = checkDraft(`Operating income was $11.685B [${income.id}] in the 10-K.\n\nThe margin was 3.93% ${from}, up from 3.85% ${from}. Fees grew 11.0% [our calculation from ${fees.id}].`, facts);
	assert.deepEqual([good.blocking, good.recalculated.flatMap(({ calculations }) => calculations!.map(({ status }) => status))], [0, ["matches", "matches", "matches"]]);
	const bad = checkDraft(`The margin was 3.84% ${from}.\n\nFees grew 11.1% (our calculation from [${fees.id}]).\n\nFees rose 11.1% (our calculation) overall. Costs fell 47.3% ${from}.`, facts);
	assert.deepEqual(bad.problems.wrongCalculations.map(({ calculations }) => calculations![0]!.working), ["$10,383 million ÷ $269.9 billion = 3.85%", "$5,907 million ÷ $5,323 million − 1 = 10.97%", "$5,907 million ÷ $5,323 million − 1 = 10.97%"].map((text) => text.replace("10.97%", "11%")));
	assert.deepEqual(bad.problems.calculationsNotReproduced.map(({ figures }) => figures), [["47.3 %"]]);
	assert.equal(checkDraft(`Costs fell 47.3% (our calculation, not repeated by code: 1 − 0.8 × 0.659).`, facts).blocking, 0);
	const { report, evidence } = renderReport(`The margin was 3.93% ${from}.`, facts);
	assert.match(report, /3\.93% \(our calculation from \[1\]\)/);
	assert.match(evidence, /## Our calculations[\s\S]*\| 3\.93 % \| \$11,685 million ÷ \$297\.2 billion \| 1 \|/);
});

test("a filing's table row can be quoted as plain text, in the scale of its heading", () => {
	const cells = (...values: string[]) => `<tr>${values.map((value) => `<td colspan="3"><font>${value}</font></td><td></td>`).join("")}</tr>`;
	const texts = opened(page(PAPER, `Shares in thousands: 443,000. (dollars</font> in millions, except per share data) ${cells("Operating income", "3,341", "10,383", "9,285")}${cells("E-commerce", "13.6%", "16.1%")} where p<0.05 and q>3`));
	const row = "Operating income 3,341 10,383 9,285";
	assert.equal(fact(save(texts, "Operating income was $10.383B vs $9,285 million", row, PAPER)).quote, row);
	assert.match(problem(save(texts, "Operating income was $10.383 million", row, PAPER)), /does not state/);
	assert.match(problem(save(texts, "Operating income was $10.4 trillion", row, PAPER)), /does not state/);
	fact(save(texts, "E-commerce rose 16.1%", "E-commerce 13.6% 16.1%", PAPER));
	assert.match(problem(save(texts, "E-commerce rose 16.1%", "E-commerce 13.6% 13.9% 16.1%", PAPER)), /not in the text/);
	fact(save(texts, "The result held at p<0.05", "where p<0.05 and q>3", PAPER));
});

test("a search for a common word returns the passages with figures, and they can be quoted", () => {
	const filler = "Our eCommerce sites serve many customers in every market we operate in. ".repeat(8);
	const row = "Of total net sales, approximately $99.6 billion and $79.3 billion related to eCommerce for fiscal 2026 and 2025, respectively.";
	const text = `${filler.repeat(80)}\n\n${row}\n\n${filler.repeat(80)}`;
	const cache = mkdtempSync(join(tmpdir(), "page-search-"));
	writeFileSync(join(cache, "abc123.json"), JSON.stringify({ id: "abc123", urls: [{ url: PAPER, content: text }] }));
	const search = (matchCount: number, extra: Record<string, unknown> = {}) => ({ toolName: "get_search_content", input: { responseId: "abc123", findText: "ecommerce", ...extra }, content: [{ type: "text", text: "1. Q1 ×1\n…eCommerce…" }], details: { url: PAPER, matchCount } });
	const found = missingPassages(search(1281), cache);
	assert.ok(found);
	assert.ok(found.includes(row));
	assert.ok(found.length < 13_000);
	const texts = opened({ ...search(1281), content: [{ type: "text", text: found }] });
	fact(save(texts, "eCommerce sales were $99.6 billion", row, PAPER));
	assert.equal(missingPassages(search(2), cache), undefined);
	assert.equal(missingPassages(search(1281, { responseId: "../abc123" }), cache), undefined);
	assert.equal(missingPassages(search(1281, { responseId: "gone" }), cache), undefined);
	assert.deepEqual(passages("no such word", ["ecommerce"]), { text: "", shown: 0, total: 0 });
});

test("table figures keep their scale, and a chance near miss does not make a right figure wrong", () => {
	const row = "Total revenue 219,823 200,046 Operating income 7,647 6,878 Total revenue 42,770 38,266 Operating income 1,931 1,656 Total revenue 303,154 275,235 Operating income 11,685 10,383";
	const texts = opened(page(PAPER, `(dollars in millions) ${row}. Net sales were $297.2 billion, from $269.9 billion last year.`));
	const segments = fact(save(texts, "Operating income: US $7,647 (revenue $219,823); Other $1,931 (revenue $42,770); total $11,685. FY2025: US $6,878; Other $1,656; total $10,383", row, PAPER));
	const sales = fact(save(texts, "Net sales were $297.2B, from $269.9B", "Net sales were $297.2 billion, from $269.9 billion last year.", PAPER));
	const facts = new Map([segments, sales].map((item) => [item.id, item] as const));
	assert.equal(segments.scale, "m");
	assert.equal(checkDraft(`Operating income was $11.685B, from $10,383 million [${segments.id}].`, facts).blocking, 0);
	assert.equal(checkDraft(`Operating income was $11.685 trillion [${segments.id}].`, facts).blocking, 1);
	const from = `(our calculation from [${segments.id}], [${sales.id}])`;
	// Many figures and no formula: the pair that fits may be a coincidence.
	assert.equal(checkDraft(`The margin was 3.93%, from 3.85% ${from}.`, facts).blocking, 1);
	assert.equal(checkDraft(`The margin was 3.93%, from 3.85% (our calculation from [${segments.id}], [${sales.id}]: 11,685 ÷ 297.2 billion; 10,383 ÷ 269.9 billion).`, facts).blocking, 0);
	assert.equal(checkDraft(`Income was $11.685B on sales of $297.2B, a margin of 3.93% ${from}.`, facts).blocking, 0);
	const wrong = checkDraft(`The margin was 3.99% ${from}.`, facts).problems;
	assert.deepEqual([wrong.wrongCalculations.length, wrong.calculationsNotReproduced.length], [0, 1]);
});

test("a division with a wrong result is reported when the notes are written", async () => {
	const cwd = mkdtempSync(join(tmpdir(), "division-")), drafts = join(cwd, "outputs", ".drafts");
	mkdirSync(drafts, { recursive: true });
	writeFileSync(join(drafts, "deal-research-bolt.md"), "- Margin: 11,685 / 303,154 = **38.6%**; $10.383B / $269.912B = 3.85%; 5,907 ÷ 5,323 − 1 = 11.0%; $4.4B / $680,985M = 0.6%.");
	assert.deepEqual(await wrongResults(cwd, "cat > outputs/.drafts/deal-research-bolt.md"), [{ name: "deal-research-bolt.md", wrong: ["11,685 / 303,154 = 38.6% is wrong: the result is 3.85%"] }]);
	assert.deepEqual(await wrongResults(cwd, "ls"), []);
	writeFileSync(join(drafts, "deal-draft.md"), "FY2026 11,685 ÷ 303,154 = 3.86%, FY2025 10,383 ÷ 269,912 = 3.85%, and 4.4 / 713.2 = 0.6%.");
	assert.deepEqual((await wrongResults(cwd, "deal-draft.md"))[0]?.wrong, ["11,685 ÷ 303,154 = 3.86% is wrong: the result is 3.85%"]);
	const absent = (text: string) => checkDraft(text, new Map(), new Set()).problems.claimsOfAbsence.length;
	assert.deepEqual(["Stock-price risk is not found in the parts read [evidence].", "The DOI was not found in Crossref."].map(absent), [1, 0]);
	assert.deepEqual(await wrongResults(join(cwd, "missing"), "deal-research-bolt.md"), []);
});

test("a working text that lost all its fact IDs is put back", async () => {
	const cwd = mkdtempSync(join(tmpdir(), "ids-")), at = (path: string) => join(cwd, "outputs", ".drafts", path), known = new Map<string, string>();
	mkdirSync(at("."), { recursive: true });
	writeFileSync(at("deal-facts.jsonl"), "");
	writeFileSync(at("deal-cited.md"), "Sales were $5 [F1a2b3c].");
	writeFileSync(at("deal-rendered.md"), "Sales were $5 [1].");
	assert.deepEqual(await restoreFactIds(cwd, known), []);
	writeFileSync(at("deal-cited.md"), "Sales were $6 [F1a2b3c].");
	assert.deepEqual(await restoreFactIds(cwd, known), []);
	writeFileSync(at("deal-cited.md"), "Sales were $5 [1].");
	assert.deepEqual(await restoreFactIds(cwd, known), [{ path: at("deal-cited.md"), other: at("deal-cited-without-ids.md") }]);
	assert.deepEqual(["deal-cited.md", "deal-cited-without-ids.md", "deal-rendered.md"].map((name) => readFileSync(at(name), "utf8")), ["Sales were $6 [F1a2b3c].", "Sales were $5 [1].", "Sales were $5 [1]."]);
	assert.deepEqual(await restoreFactIds(join(cwd, "missing"), known), []);
});

test("a report that was copied past the check goes back to the drafts", async () => {
	const cwd = mkdtempSync(join(tmpdir(), "unchecked-")), at = (path: string) => join(cwd, "outputs", path);
	mkdirSync(at(".drafts"), { recursive: true });
	writeFileSync(at(".drafts/deal-facts.jsonl"), "");
	writeFileSync(at("other.md"), "Notes with [F1a2b3c]");
	writeFileSync(at("deal.md"), "Sales were $5 [F1a2b3c].");
	writeFileSync(at("deal.evidence.md"), "quotes");
	assert.deepEqual(await returnUncheckedReports(cwd), [at(".drafts/deal-unchecked.md")]);
	assert.deepEqual([existsSync(at("deal.md")), existsSync(at("other.md")), readFileSync(at(".drafts/deal-unchecked.md"), "utf8")], [false, true, "Sales were $5 [F1a2b3c]."]);
	writeFileSync(at("deal.md"), "Sales were $5 [1].");
	assert.deepEqual(await returnUncheckedReports(cwd), []);
	assert.deepEqual(await returnUncheckedReports(join(cwd, "missing")), []);
});

test("addresses that the run never saw are taken out of the provenance file", async () => {
	const cwd = mkdtempSync(join(tmpdir(), "provenance-")), at = (path: string) => join(cwd, "outputs", path);
	mkdirSync(at(".drafts"), { recursive: true });
	writeFileSync(at(".drafts/deal-facts.jsonl"), '{"source":"https://stock.example/a/release.htm"}');
	writeFileSync(at(".drafts/deal-notes.md"), "Rejected: https://blog.example/post");
	const kept = "- Release (https://stock.example/a/release.htm); [post](https://blog.example/post/), https://seen.example/x.\n";
	writeFileSync(at("deal.provenance.md"), `${kept}- 10-K (https://www.sec.example/1326801/costco.htm); https://www.sec.example/1326801/costco.htm/exhibit\n`);
	const run = () => removeInventedAddresses(cwd, ["https://seen.example/x"], () => "");
	assert.deepEqual((await run()).map(({ removed }) => removed.length), [2]);
	const gone = "(address removed: not opened or found in this run)";
	assert.equal(readFileSync(at("deal.provenance.md"), "utf8"), `${kept}- 10-K (${gone}); ${gone}\n`);
	assert.deepEqual(await run(), []);
});

test("a table's column headings settle which figure is adjusted", () => {
	const row = (cells: string[]) => `<tr>${cells.map((cell) => `<td colspan="3"><font>${cell}</font></td>`).join("")}</tr>`;
	const html = `COSTCO REPORTS FOURTH QUARTER 2026 OPERATING RESULTS\n<table>${row(["", "16 Weeks", "16 Weeks", "52 Weeks", "52 Weeks"])}${row(["", "", "Adjusted*", "", "Adjusted*"])}${row(["U.S.", "10.7%", "7.2%", "8.2%", "6.6%"])}${row(["Total Company", "9.4%", "6.7%", "8.4%", "6.6%"])}</table>`;
	const texts = opened(page(PAPER, html)), quote = "Total Company 9.4% 6.7% 8.4% 6.6%";
	const refused = save(texts, "Comparable sales rose 8.4% adjusted and 6.6% unadjusted", quote, PAPER);
	assert.match("problem" in refused ? refused.problem : "", /8\.4% = 52 Weeks; 6\.6% = 52 Weeks Adjusted\*/);
	const right = fact(save(texts, "Comparable sales rose 8.4% (6.6% adjusted) in 52 weeks", quote, PAPER)), facts = new Map([[right.id, right]]);
	assert.equal(checkDraft(`Comparable sales rose 8.4% as reported and 6.6% adjusted [${right.id}].`, facts).blocking, 0);
	assert.equal(checkDraft(`Comparable sales rose 8.4% adjusted [${right.id}].`, facts).problems.swappedLabels.length, 1);
	const markdown = "| | 2026 | 2026 Adjusted |\n|---|---|---|\n| Total | 8.4% | 6.6% |";
	assert.deepEqual(columnsOf(markdown, markdown.indexOf("Total"), markdown.length), [{ figure: "8.4%", heading: "2026" }, { figure: "6.6%", heading: "2026 Adjusted" }]);
	assert.deepEqual(columnsOf("Sales rose 8.4% as reported.", 0, 20), []);
});

test("a refused quote comes back with what the source says there", () => {
	const texts = opened(page(PAPER, "<tr><td>Net sales</td><td></td><td>$ 706,413</td><td></td><td>$ 674,538</td><td>4.7 %</td></tr>"));
	const result = save(texts, "Net sales were $706,413", "Net sales $ 706,413 NP $ 674,538 NP 4.7 %", PAPER);
	assert.match("problem" in result ? result.problem : "", /nearest passage reads: "Net sales \$ 706,413 \$ 674,538 4\.7 %"/);
	const other = save(texts, "Costs fell sharply", "Costs fell sharply in the last quarter", PAPER);
	assert.doesNotMatch("problem" in other ? other.problem : "", /nearest passage/);
});

test("a full-year claim needs a full-year period in the source", () => {
	const list = (heading: string) => `Fourth Quarter Highlights • Revenue rose. ${heading} • Share gains were broad. • eCommerce sales up 20% reflects strength in pickup and delivery.`;
	const quote = "eCommerce sales up 20% reflects strength in pickup and delivery", claim = "eCommerce sales grew 20% in the full year";
	const refused = save(opened(page(PAPER, list("Q4 FY25 Q4 FY24 FY25 FY24 Net sales"))), claim, quote, PAPER);
	assert.match("problem" in refused ? refused.problem : "", /names this before it: Fourth Quarter, Q4 FY25, Q4 FY24, FY25, FY24.*"full year"/);
	assert.ok("fact" in save(opened(page(PAPER, `${"Text. ".repeat(20)}${list("Results. ".repeat(12) + "Full Year Highlights")}`)), claim, quote, PAPER));
	const open = save(opened(page(PAPER, list(""))), "eCommerce sales grew 20%", quote, PAPER);
	assert.match("fact" in open ? open.note ?? "" : "", /Check whether the figure is for a quarter/);
	assert.ok("fact" in save(opened(page(PAPER, "Accuracy rose by 20% on the full test set of problems.")), "Accuracy rose by 20%", "Accuracy rose by 20% on the full test set", PAPER));
});

test("growth under a quarter's heading is not saved as growth for the year", () => {
	const check = (claim: string, quote: string, heading: string) => { const page = `${"Text. ".repeat(20)}${heading}\n\n${quote}`; return checkPeriod(claim, quote, page, page.indexOf(quote)); };
	const quote = "eCommerce sales up 27%, with strength in store-fulfilled pickup & delivery", mixed = "Q4 FY26 Q4 FY25 FY26 FY25";
	assert.match(check("FY2026 eCommerce sales grew 27%", quote, "Fourth Quarter Highlights").problem ?? "", /"FY2026" as if it covered the year.*annual report/);
	assert.ok(check("eCommerce sales grew 27% in fiscal 2026", quote, mixed).problem);
	assert.deepEqual(check("Q4 FY2026 eCommerce sales grew 27%", quote, mixed), {});
	assert.deepEqual(check("FY2026 eCommerce sales grew 27% (period not stated)", quote, mixed), {});
	assert.deepEqual(check("FY2026 eCommerce sales grew 27%", quote, "Fourth Quarter Highlights. More text about the quarter and what it brought to the stores. Full Year Highlights"), {});
	assert.match(check("eCommerce sales grew 27%", quote, mixed).note ?? "", /for a quarter/);
	// Table rows show both periods, and amounts on a date belong to neither.
	assert.equal(check("FY2026 net sales: $706,413 million, up 4.7%", "Net sales $189,263 $178,830 5.8% $706,413 $674,538 4.7%", mixed).problem, undefined);
	assert.equal(check("FY2026 inventory: $58.9 billion, up 4.3%", "Inventory of $58.9 billion, an increase of $2.4 billion, or 4.3%", mixed).problem, undefined);
});

test("a figure from the part of a table that excludes something says so", () => {
	const row = "Operating income\n\n$\n\n1,822", full = "Operating income\n\n$\n\n2,442";
	const page = `The segment did well.\n\nIncluding Fuel\n\nNet sales\n\n93,015\n\n${full}\n\nExcluding Fuel (1)\n\nNet sales\n\n83,744\n\n${row}\n\n(1)${"We believe this information is useful to investors. ".repeat(4)}\n\nOperating income 5,103`;
	const check = (claim: string, quote: string) => leftOutExclusion(claim, quote, page, page.indexOf(quote));
	assert.equal(check("Sam's Club operating income: $1.822 billion", row), "Excluding Fuel");
	assert.equal(check("Sam's Club operating income excluding fuel: $1.822 billion", row), undefined);
	assert.equal(check("Sam's Club operating income: $2.442 billion", full), undefined);
	assert.equal(check("International operating income: $5.103 billion", "Operating income 5,103"), undefined);
});

test("a draft uses the fiscal years that its facts name", () => {
	const revenue = "FY2026 net sales: $706.413 billion, up 4.7%; total revenues $713.163 billion.", both = "Operating income — fiscal 2026: $29.825 billion; fiscal 2025: $29.348 billion.";
	assert.deepEqual(wrongYears("Total revenue was $713.163B in FY2025 (+4.7%) [F1a2b3c].", [revenue]), ["FY2025, but the cited fact says FY2026"]);
	assert.deepEqual(wrongYears("FY2025 — total revenue $713.163B [F1a2b3c]; net sales $706.413 billion (fiscal 2025) [F1a2b3c]", [revenue]), ["FY2025, but the cited fact says FY2026"]);
	assert.deepEqual(wrongYears("| Revenue | $713.163B [F1a2b3c] |", [revenue], "| Item | FY2025 |"), ["FY2025, but the cited fact says FY2026"]);
	assert.deepEqual(wrongYears("| Revenue | $713.163B [F1a2b3c] |", [revenue], "| Item | FY2026 |"), []);
	assert.deepEqual(wrongYears("Total revenue was $713.163B in fiscal year 2026, against $680.985B in FY2025 [F1a2b3c].", [revenue]), []);
	const fees = "Membership fee revenue was $4.4 billion, $3.8 billion and $3.1 billion for fiscal 2026, 2025 and 2024, respectively.";
	assert.deepEqual(wrongYears("Membership fee revenue: $3.8B (FY25) to $4.4B (FY26) [F1a2b3c].", [fees]), []);
	assert.deepEqual(wrongYears("Net sales: $269.9B (FY2025) [F1a2b3c].", ["FY2026: net sales increased 10.1% to $297.2B from $269.9B."]), []);
	assert.deepEqual(wrongDirections("Online sales grew 16% in Q4 FY25 → 24% in Q4 FY26."), []);
	assert.deepEqual(wrongDirections("Both grew revenue: Bolt +8.1% → +10.1%; Nut +5.1% → +4.7%."), []);
	assert.equal(wrongDirections("Growth accelerated (+5.1% → +4.7%).").length, 1);
	const margins = ["Bolt is the higher-quality, higher-margin business.", "Nut: tariffs, litigation, thin absolute margins.", "Nut's margin is far below Bolt's.", "Nut has the higher margin (4.2% against 3.9%).", "Tariffs may lower margins.", "Fees are a high-margin line."];
	assert.deepEqual(margins.map((text) => marginWithoutFigures(text).length), [1, 1, 1, 0, 0, 0]);
	const labels = ["(release basis, Q4, ex-fuel, 52/53-wk)", "(Q4, 13 weeks)", "(52 weeks, ex fuel)", "(Q4: 9.4%; 52 weeks: 8.4%)", "(52 weeks ended Jan 30, 2026, Q4 reported Feb 19, 2026)"];
	assert.deepEqual(labels.map((label) => quarterOfAYear(`Nut ${label}: stores 4.6%.`).length), [1, 0, 0, 0, 0]);
	const sized = (size: string) => wrongDirections(`Bolt earns fee income ($5,323M → $5,907M [F1a2b3c]); Nut's line is ${size} and bundled ($6,447M → $6,750M [F1a2b3d]).`);
	assert.deepEqual([sized("smaller"), sized("larger")], [['"smaller" with $6,750M against $5,907M'], []]);
	assert.equal(wrongDirections("Online sales grew (25% → 24%).").length, 1);
	const statement = "FY2026 statements of income: net sales $297,247 FY. Prior year: net sales $269,912 FY; membership fees $5,323 FY.";
	assert.deepEqual(wrongYears("FY2025 membership fees were $5.323B and net sales $269.912B [F1a2b3c].", [statement]), []);
	assert.deepEqual(wrongYears("FY2025 net sales were $297.247B [F1a2b3c].", [statement]), ["FY2025, but the cited fact says FY2026"]);
	assert.equal(wrongYears("FY2024 membership fees were $5.323B [F1a2b3c].", [statement]).length, 1);
	assert.deepEqual(wrongYears("Membership fee revenue: $3.8B (FY23) [F1a2b3c].", [fees]), ["FY2023, but the cited fact says FY2026 or FY2025 or FY2024"]);
	assert.deepEqual(wrongYears("It rose from 4% to 17% [F1a2b3c] (FY25 was distorted by timing).", ["FY2026 Q4 growth: +17%."]), []);
	// A fact that lists two years, or none, contradicts neither.
	assert.deepEqual(wrongYears("Operating income: $29.348B in FY2025 and $29.825B in FY2026 [F4d5e6f].", [both]), []);
	assert.deepEqual(wrongYears("Revenue was $713.163B in FY2025 [F1a2b3c].", ["Revenue was $713.163 billion."]), []);
	const saved = fact(save(opened(page(PAPER, revenue)), revenue, revenue, PAPER)), ledger = new Map([["F1a2b3c", { ...saved, id: "F1a2b3c" }]]);
	const found = (draft: string) => checkDraft(draft, ledger).problems.wrongMeanings.flatMap(({ conflicts }) => conflicts);
	assert.deepEqual(found("| Item | FY2025 |\n|---|---|\n| Revenue | $713.163B [F1a2b3c] |"), ["FY2025, but the cited fact says FY2026"]);
	assert.deepEqual(found("| Item | FY2025 |\n|---|---|\n\n| Item | FY2026 |\n|---|---|\n| Revenue | $713.163B [F1a2b3c] |"), []);
});

test("one amount is not saved for two fiscal years", () => {
	const facts = [{ id: "F1a2b3c", claim: "FY2025 net sales: $674.538 billion; total revenues $680.985 billion, up 5.1%." }];
	assert.deepEqual(otherYear("FY2024 total revenues: as reported $680,985 million, up 5.1%.", facts), { id: "F1a2b3c", figure: "680,985", year: "FY2025" });
	assert.equal(otherYear("FY2025 total revenues: $680,985 million.", facts), undefined);
	assert.equal(otherYear("FY2026 total revenues: $713,163 million, against $680,985 million in FY2025.", facts), undefined);
	assert.equal(otherYear("Total revenues: $680,985 million.", facts), undefined);
	assert.equal(otherYear("FY2026 total revenues: $713,163 million vs $680,985 million.", facts), undefined);
	assert.equal(otherYear("FY2024 comparable sales rose 5.1%.", facts), undefined);
	assert.equal(otherYear("FY2026 (called FY2025 in F1a2b3c) total revenues: $680,985 million.", facts), undefined);
});

test("a quote that leaves out columns of a table row is saved with the whole row", () => {
	const texts = opened(page(PAPER, "Revenue table, in millions. Net sales $ 188,913 $ 178,830 5.6 % $ 706,413 $ 674,538 4.7 % Membership and other income 1,743 1,724 1.1 % 6,750 6,447 4.7 % Total revenues"));
	const saved = fact(save(texts, "Membership and other income was $6,750 million vs $6,447 million, up 4.7%", "Membership and other income 6,750 6,447 4.7 %", PAPER));
	assert.equal(saved.quote, "Membership and other income 1,743 1,724 1.1 % 6,750 6,447 4.7 %");
	// Invented figures, another order, and left-out words are still refused.
	for (const quote of ["Membership and other income 6,750 6,999 4.7 %", "Membership and other income 6,447 6,750 4.7 %", "Membership income 6,750 6,447 4.7 %", "Net sales 6,750 6,447 4.7 %"]) assert.ok("problem" in save(texts, "Income rose 4.7%", quote, PAPER), quote);
});

test("shortened rows may skip empty cells and be joined", () => {
	const table = "Shops Net sales $ 23,763 NP $ 23,099 NP 2.9% $ 93,015 NP $ 90,238 NP 3.1% Membership and other income 2 636 NP 595 NP 6.9% 2,525 NP 2,323 NP 8.7% Gross profit 3 2,654 11.2% Online Net sales $ 10,000 NP $ 9,000 NP 11.1% $ 40,000 NP $ 38,000 NP 5.3%";
	const texts = opened(page(PAPER, table));
	const one = fact(save(texts, "Membership and other income was 2,525, up 8.7%", "Membership and other income 2 2,525 NP 2,323 NP 8.7%", PAPER));
	assert.equal(one.quote, "Membership and other income 2 636 NP 595 NP 6.9% 2,525 NP 2,323 NP 8.7%");
	const two = fact(save(texts, "Shops sold 93,015 and online sold 40,000", "Shops Net sales $ 93,015 NP $ 90,238 NP 3.1% … Online Net sales $ 40,000 NP $ 38,000 NP 5.3%", PAPER));
	assert.match(two.quote, /^Shops Net sales \$ 23,763 .* 3\.1% … Online Net sales .* 5\.3%$/);
	const unmarked = fact(save(texts, "Shops sold 93,015 and online sold 40,000", "52 Weeks Ended 1/30/2026 1/31/2025 Shops Net sales $ 93,015 NP $ 90,238 NP 3.1% Online Net sales $ 40,000 NP $ 38,000 NP 5.3%", PAPER));
	assert.equal(unmarked.quote, two.quote);
	const prose = opened(page(PAPER, "In 2026 sales rose 8.1 percent, to 269 billion. Costs were 12 and 14. In 2025 profit rose 5 percent, to 7 billion."));
	assert.ok("problem" in save(prose, "Sales rose 8.1 percent", "In 2026 sales rose 8.1 percent, to 269 billion In 2025 profit rose 5 percent, to 7 billion", PAPER), "sentences are not joined");
	for (const quote of ["Online Net sales $ 40,000 NP $ 38,000 NP 5.3% … Shops Net sales $ 93,015 NP $ 90,238 NP 3.1%", "Shops Net sales $ 93,015 NP $ 90,238 NP 3.1% … Online income $ 40,000 NP $ 38,000 NP 5.3%", "Shops Net sales $ 40,000 NP $ 38,000 NP 5.3%"]) assert.ok("problem" in save(texts, "Online sold 40,000", quote, PAPER), quote);
});

test("a refusal shows where the source has the missing figures", () => {
	const texts = opened(page(PAPER, `Membership fees $5,907 $5,323 $4,828 in the table. ${"Other text about the stores. ".repeat(20)}Membership fee revenue increased 11% in 2026, driven by new member sign-ups.`));
	const quote = "Membership fee revenue increased 11% in 2026, driven by new member sign-ups.";
	const refused = save(texts, "Membership fee revenue was $5,907M, up 11% from $5,323M", quote, PAPER);
	assert.match("problem" in refused ? refused.problem : "", /has them here: "Membership fees \$5,907 \$5,323/);
	const absent = save(texts, "Membership fee revenue was $7,777M, up 11%", quote, PAPER);
	assert.match("problem" in absent ? absent.problem : "", /does not state \$7,777 M.*as its own fact/);
});

test("bold type does not hide a claim of absence", () => {
	const flagged = (text: string) => checkDraft(text, new Map(), new Set()).problems.claimsOfAbsence.length;
	assert.equal(flagged("Walmart reports no standalone membership-fee line."), 1);
	assert.equal(flagged("The study reports no difference between the groups."), 0);
	assert.equal(flagged("Operating margins are computed, not reported lines."), 0);
	assert.equal(checkDraft("Walmart does **not** report a standalone membership-fee line.", new Map(), new Set()).problems.claimsOfAbsence.length, 1);
});

test("the sources' own words answer a claim that something is not disclosed", () => {
	const pages = [{ url: PAPER, content: "Sales rose to $706 billion, from $674 billion. Membership fee revenue was $4.4 billion, $3.8 billion and $3.1 billion for fiscal 2026, 2025 and 2024. Of total net sales, approximately $99.6 billion and $79.3 billion related to eCommerce for fiscal 2026 and 2025." }];
	const shown = (text: string, saved = "") => contradictionsOf([text], quantities(saved), pages, quantities).map(({ passage }) => passage).join("\n");
	for (const text of ["Walmart reports no standalone membership-fee line; it reports other income.", "| Membership fees | $5,907M | **not disclosed** as a line |"]) {
		assert.match(shown(text), /\$4\.4 billion/);
		assert.doesNotMatch(shown(text), /\$706|\$99\.6/);
	}
	assert.match(shown("Absolute e-commerce revenue dollars are **not disclosed** in either report."), /\$99\.6 billion/);
	assert.equal(shown("Walmart does not disclose international comp sales."), "");
	assert.equal(shown("Walmart reports no standalone membership-fee line.", "$4.4 billion"), "");
	assert.deepEqual(topicsOf("The figure is not reported."), []);
	// Searches run in the wrong document settle the claim's form, but the lookup still gets it.
	const settled = checkDraft('Membership fees are not disclosed (not found; searched for "membership fees", "fee income").', new Map(), new Set(["membership fees", "fee income"]));
	assert.equal(settled.problems.claimsOfAbsence.length, 0);
	assert.match(shown(settled.absences.join("\n")), /\$4\.4 billion/);
});

test("growth of total revenue is not reported as growth of net sales", () => {
	const fact = (id: string, claim: string, quote: string) => [id, { id, claim, quote, source: PAPER, title: "Results", kind: "company statement" } as Fact] as const;
	const facts = new Map([fact("Faaaaa1", "FY2025 revenue was $681.0B, up 5.1%.", "Revenue of $681.0 billion, up 5.1%"), fact("Faaaaa2", "FY2025 net sales rose 5.0%.", "Net sales rose 5.0%")]);
	const flagged = (text: string) => checkDraft(text, facts, new Set()).problems.wrongMeanings.flatMap(({ conflicts }) => conflicts ?? []).filter((item) => /growth of/.test(item)).length;
	assert.equal(flagged("It is larger in revenue, but net sales grew slower, by +5.1% [Faaaaa1]."), 1);
	assert.equal(flagged("Total revenue grew 5.0% [Faaaaa2]."), 1);
	assert.equal(flagged("Membership fee revenue grew 5.0% [Faaaaa2]."), 0);
	assert.equal(flagged("Revenue grew 5.1% [Faaaaa1] and net sales grew 5.0% [Faaaaa2]."), 0);
});

test("growth of revenue is not passed off as growth of net sales", () => {
	const facts = new Map([["F000001", { claim: "Revenue rose 5.1%.", quote: "Revenue of $681.0 billion, up 5.1%" }], ["F000002", { claim: "Net sales rose 5.0%.", quote: "Net sales 674,538 642,637 5.0%" }]]) as never;
	assert.equal(salesOrRevenue("Bolt's net-sales growth was 5.1% [F000001].", facts).length, 1);
	assert.deepEqual(["Bolt's net sales grew 5.0% [F000002].", "Revenue grew 5.1% and net sales 5.0% [F000001, F000002].", "Revenue grew 5.1% [F000001]."].flatMap((text) => salesOrRevenue(text, facts)), []);
});

test("a share has no plus sign, and a rounded amount keeps its measure", () => {
	assert.equal(signedShares("It rose (+3.85%, our calculation from [F000001], [F000002]: 10383 ÷ 269912; +3.93%, our calculation from [F000001]: 11685 ÷ 297247).").length, 2);
	assert.deepEqual(signedShares("It grew +11.0% (+11.0%, our calculation from [F000001]: 5907 ÷ 5323 − 1), 3.85% (our calculation from [F000001]: 10383 ÷ 269912)."), []);
	const facts = new Map([["F000001", { claim: "Total revenues were $713,163M.", quote: "" }], ["F000002", { claim: "Net sales were $297.2 billion.", quote: "" }]]) as never;
	assert.equal(mixedAmounts("Scale ($713.2B [F000001] vs $297.2B [F000002] net sales).", facts).length, 1);
	assert.deepEqual(mixedAmounts("Scale ($297.2B [F000002] vs $706.4B net sales).", facts), []);
});

test("notes about unsaved figures and quarter labels on years are flagged", () => {
	assert.deepEqual(["Growth is read from the release but not saved as sentence facts.", "This is read, not saved.", "The deal has not saved the company."].map((text) => unsavedFigures(text).length), [1, 1, 0]);
	assert.deepEqual(["Release basis (14-week, ex-fuel): +4.5% (FY2025) → +4.6% (FY2026).", "Q4 (14-week): +4.6% (FY2025), +4.0% (FY2026).", "The 14-week quarter ended in FY2025."].map((text) => quarterLabelOnYears(text).length), [1, 0, 0]);
	assert.deepEqual(["Bolt adds tariff context; Acme adds loyalty.", "Acme adds stores; its margin rose.", "Both name trade, with Bolt adding tariff context and Acme leaning on loyalty."].map(isExclusive), [true, false, true]);
	assert.deepEqual(["Digitally-enabled sales are 11% of net sales (e-commerce was ~7% of net sales in 2025).", "E-commerce was 7% of net sales; digitally-enabled sales, a broader measure, were 11% of net sales.", "Digitally-enabled sales rose from 10% of net sales to 11% of net sales.", "Digitally-enabled sales are 11% of net sales (10% in 2025; e-commerce was 7% of net sales)."].map((text) => mixedOnlineShares(text).length), [1, 0, 0, 0]);
});

test("growth between two stated amounts is recalculated", () => {
	const wrong = ["$5.907B, up 11.1% from $5.323B", "5,907 ÷ 5,323 − 1 = **+11.1%**", "+11.1% (5,907 ÷ 5,323 − 1)", "$90M down 5% from $100M"];
	assert.deepEqual(wrong.map((text) => wrongDivisions(text).length), [1, 1, 1, 1]);
	const right = ["$5.907B, up 11.0% from $5.323B", "$297.2 billion, up 10.1% from $269.9 billion", "+15.8% (4.4 ÷ 3.8 − 1)", "35.8 ÷ 29.5 − 1 ≈ +21.4%", "$90M, down 10% from $100M", "2025, up 10.3% from 2024"];
	assert.deepEqual(right.flatMap((text) => wrongDivisions(text)), []);
	assert.equal(bothMoveAlike("Both margins were roughly flat/slightly improving: Acme 3.85% → 3.93%; Bolt ~4.31% → ~4.18%.").length, 1);
	assert.deepEqual(["Both margins rose: 3.85% → 3.93%; 4.1% → 4.2%.", "Acme improved (3.85% → 3.93%); Bolt fell (4.31% → 4.18%)."].flatMap(bothMoveAlike), []);
});

test("a quote that starts in the middle of a passage shows what it is about", () => {
	const before = "Bolt Club segment. Comparable sales rose 2.9% and 4.7%, driven by transactions.";
	assert.match(subjectBefore("Additionally, growth was partially offset by lower fuel sales.", before)!, /Bolt Club segment/);
	assert.match(subjectBefore("Additionally, growth fell.", "It was driven by transactions and units.", " Bolt Club eCommerce rose.")!, /Bolt Club/);
	assert.equal(subjectBefore("It is difficult to predict demand.", before), undefined);
	const page = "Global online sales grew 16% this quarter. Bolt Club U.S. Strong growth in membership income, up 13%", joined = "Global online sales grew 16% … Strong growth in membership income, up 13%";
	assert.deepEqual(subjectLeftOut("Bolt Club membership income rose 13%.", joined, page), ["Bolt Club"]);
	assert.deepEqual([subjectLeftOut("Bolt Club membership income rose 13%.", "Bolt Club U.S. … Strong growth in membership income, up 13%", page), subjectLeftOut("Bolt Club income rose 13%.", "Strong growth in membership income, up 13%", page), subjectLeftOut("Acme Corp income rose 13%.", joined, page)], [[], [], []]);
	assert.deepEqual([subjectBefore("Net sales rose 5%.", before), subjectBefore("The company grew 5%.", before), subjectBefore("This rose 5%.", "")], [undefined, undefined, undefined]);
});

test("a copied table that names each period twice gets its columns back", () => {
	const table = "were as follows: 16 Weeks 16 Weeks 52 Weeks 52 Weeks Adjusted* Adjusted* U.S. 10.7% 7.2% 8.2% 6.6% Other International 7.0% (6.2%) 9.8% 6.5% Total Company 9.4% 6.7% 8.4% 6.6% *Excluding fuel.";
	const total = pairedColumns(table, table.indexOf("Total"), table.length);
	assert.deepEqual(total, [{ figure: "9.4%", heading: "16 Weeks" }, { figure: "6.7%", heading: "16 Weeks Adjusted" }, { figure: "8.4%", heading: "52 Weeks" }, { figure: "6.6%", heading: "52 Weeks Adjusted" }]);
	assert.equal(pairedColumns(table, 0, table.length).length, 12);
	assert.deepEqual([swappedLabels("Total 8.4% reported / 6.6% adjusted", total), swappedLabels("Total 6.6% reported", total)], [[], ["6.6% reported"]]);
	assert.equal(guessedYear("Prior-year total 6.7%", table, total), "Prior-year");
	assert.deepEqual(unconfirmedColumns("It rose 8.4% reported.", [{ id: "F1a2b3c", quote: table }]), []);
	// As a page has it in Markdown, and as an agent shortens the quote.
	assert.equal(pairedColumns(table.replaceAll("*", "\\*"), 0, table.length).length, 12);
	assert.equal(pairedColumns(table.replace(/U\.S\..*(?=Total)/, "… "), 0, table.length).length, 4);
	// One heading or one figure too few: nothing is assigned.
	assert.deepEqual([table.replace("Adjusted* ", ""), table.replace("52 Weeks 52 Weeks", "52 Weeks 12 Weeks"), table.replace(/ 7\.2%| \(6\.2%\)| 6\.7%/g, "")].map((text) => pairedColumns(text, 0, text.length).length), [0, 0, 0]);
	assert.deepEqual(["Growth (8.4%) could not be verified and is omitted.", "The figures were omitted as unverified.", "The company omitted the dividend of $1."].map((text) => omittedFigures(text).length), [1, 1, 0]);
});

test("a share of 11% may stand as 0.11 in a formula", () => {
	const fact = (id: string, claim: string) => [id, { id, claim, quote: claim, source: PAPER, title: "Results", kind: "company statement", scale: "m" } as Fact] as const;
	const facts = new Map([fact("Faaaaa1", "Online sales were 11% of net sales."), fact("Faaaaa2", "Net sales were $297,247.")]);
	const open = (text: string) => { const { problems } = checkDraft(text, facts, new Set()); return problems.calculationsNotReproduced.length + problems.wrongCalculations.length; };
	assert.equal(open("Online sales were about $32.7B (our calculation from [Faaaaa1], [Faaaaa2]: 0.11 × 297,247 = 32,697)."), 0);
	assert.equal(open("Online sales were about $35.7B (our calculation from [Faaaaa1], [Faaaaa2]: 0.12 × 297,247 = 35,670)."), 1);
});

test("one label for two measures and results left as fractions are reported", () => {
	const fact = (id: string, claim: string) => [id, { id, claim, quote: claim, source: PAPER, title: "Results", kind: "company statement", scale: "m" } as Fact] as const;
	const facts = new Map([fact("Faaaaa1", "FY2026 Nut revenue was $713.2 billion."), fact("Faaaaa2", "FY2026 Bolt net sales were $297.2 billion."), fact("Faaaaa3", "FY2026: net sales $706,413; total revenue $713,163; operating income $29,825.")]);
	const conflicts = (text: string) => { const { problems } = checkDraft(text, facts, new Set()); return [...problems.wrongMeanings.flatMap((item) => item.conflicts ?? []), ...problems.wrongCalculations, ...problems.calculationsNotReproduced]; };
	assert.match(String(conflicts("Nut is larger ($713.2B vs $297.2B net sales [Faaaaa1, Faaaaa2]).")[0]), /713\.2 is total revenue in the cited fact/);
	assert.deepEqual(conflicts("Nut is larger ($713.2B total revenue vs $297.2B net sales [Faaaaa1, Faaaaa2])."), []);
	assert.match(String(conflicts("Operating margin (our calculation from [Faaaaa3]: 29,825 ÷ 713,163 = 0.0418).")[0]), /Write the result as 4\.18%/);
	assert.deepEqual(conflicts("The operating margin was 4.18% (our calculation from [Faaaaa3]: 29,825 ÷ 713,163)."), []);
	assert.deepEqual(conflicts("The operating margin was 4.18% (our calculation from [Faaaaa3]: 29,825 ÷ 713,163 = 0.0418)."), []);
});

test("the number in a web address is not a figure, with or without https", () => {
	for (const text of ["See ojs.aaai.org/index.php/ICAPS/article/view/42891 [F1a2b3c].", "See https://example.org/view/42891."]) assert.deepEqual(quantities(text), [], text);
	assert.equal(quantities("It rose 5.2% and/or 7 units.").length, 2);
});

test("the address decides the source type where it can, and FY2025 in a title matches 2025", () => {
	assert.equal(sourceKind("https://www.sec.gov/Archives/edgar/data/1/a.htm", "peer-reviewed"), "official filing");
	assert.equal(sourceKind("https://arxiv.org/abs/2401.00001", "peer-reviewed"), "arXiv copy, peer review not checked");
	assert.equal(sourceKind("https://arxiv.org/abs/2401.00001", "preprint"), "preprint");
	assert.equal(sourceKind("https://example.org/a", "news"), "news");
	const source = "https://example.org/bolt-20250831.htm", quote = "Net sales increased 8% to $269,912 in the year.";
	const texts = opened(page(source, `Form 10-K. Bolt Wholesale Corporation. For the fiscal year ended August 31, 2025. ${quote}`, { title: "bolt-20250831" }));
	assert.equal(fact(checkFact(texts, { claim: "Net sales increased 8%.", quote, source, title: "Bolt Form 10-K FY2025" })).title, "Bolt Form 10-K FY2025");
});

test("a claim that only one side has something needs a search in the other side's source", () => {
	const flagged = (text: string, searched: string[] = []) => checkDraft(text, new Map(), new Set(searched)).problems.exclusiveClaims.length;
	for (const text of ["Both disclose tariff risk; Acme additionally discloses labor risk.", "Only Acme reports labor risk.", "Both disclose inflation; Bolt flags privacy; Acme flags AI competition.", "Acme additionally quantifies its dependence on one state.", "Unlike Bolt, Acme faces labor risk."]) assert.equal(flagged(text), 1, text);
	for (const text of ["Additionally, Acme discloses labor risk.", "Both disclose labor risk.", "Acme only recently reported labor risk."]) assert.equal(flagged(text), 0, text);
	const named = 'Acme additionally discloses labor risk (searched for "employees" in the report of Bolt).';
	assert.equal(flagged(named), 1);
	assert.equal(flagged(named, ["employees"]), 0);
});

test("a publication date counts only when the document states it", () => {
	const text = "ISSAQUAH, Wash., September 24, 2026 - Costco today announced its results.";
	assert.deepEqual(["2026-09-24", "2026-09", "2026", "2026-10-07", "2025", "2999", "soon"].map((date) => statesDate(text, date)), [true, true, true, false, false, false, false]);
});

test("a title may add the kind of document to the printed one", () => {
	const texts = opened({ ...page(PAPER, `Exhibit 99.1\n\nCOSTCO WHOLESALE CORPORATION REPORTS FOURTH QUARTER RESULTS\n\nNet sales were $297.2 billion last year.`), details: { ...page(PAPER, "").details, title: "Document" } });
	const titled = (title: string) => { const result = checkFact(texts, { claim: "Net sales were $297.2 billion", quote: "Net sales were $297.2 billion last year.", source: PAPER, title }); return "fact" in result ? result.fact.title : undefined; };
	assert.equal(titled("Costco Wholesale Corporation Reports Fourth Quarter Results (Exhibit 99.1)"), "Costco Wholesale Corporation Reports Fourth Quarter Results (Exhibit 99.1)");
	assert.equal(titled("Walmart Annual Shareholder Letter and Outlook"), "Document");
});

test("a written formula is repeated as it stands", () => {
	const known = quantities("Operating income $11,685 million and $10,383 million; revenue $303,154 million and $275,235 million; fees $5,907 million; other income $6,750 million; shares of 4.7% and 5.1%");
	const check = (text: string, figure: string) => { const { status, working } = recalculate(quantities(figure)[0]!, known, text); return [status, working]; };
	assert.deepEqual(check("Income grew 12.5% (our calculation from [F1a2b3c]: 11,685/10,383 − 1 = 12.5%)", "12.5%"), ["matches", "11,685/10,383 − 1"]);
	assert.deepEqual(check("Income grew 12.6% (our calculation: (11,685 − 10,383) ÷ 10,383)", "12.6%"), ["wrong", "(11,685 − 10,383) ÷ 10,383 = 12.5%"]);
	assert.deepEqual(check("The margin was $11.685B / $303.2B = 9.85%", "9.85%"), ["wrong", "$11.685B / $303.2B = 3.85%"]);
	assert.deepEqual(check("It gained 0.4 points (5.1% − 4.7%)", "0.4"), ["matches", "(5.1% − 4.7%)"]);
	assert.deepEqual(check("Margin 4.24% (12,850 ÷ 303,154)", "4.24%"), ["not reproduced", undefined]);
	assert.deepEqual(check("Income grew 12.5%", "12.5%"), ["not reproduced", undefined]);
	assert.deepEqual(formulas("In 2025/2026 [1, 2] it rose 3–4% (see p. 7).", known).filter(({ result }) => result !== undefined), []);
});

test("an abbreviation does not end a sentence", () => {
	assert.equal(sentences("Guidance: adj. EPS $2.75, incl. VIZIO, vs. Costco [F1a2b3c].").length, 1);
	assert.equal(sentences("Sales rose 5%. Margins fell.").length, 2);
	assert.equal(sentences("With fuel it was 4.5% [F1a2b3c]. 10-K calendar comps: 4.3% [F4d5e6f]. e-commerce rose 9%.").length, 3);
});

test("a quote may end at a number that another number follows, but not inside one", () => {
	const text = "We operated 774 gas stations at the end of 2026.\n\n4\n\nPaid members 84,100 81,000 76,200\n\n1 Includes 1,010 others and a rate of 18% or 0.85";
	for (const quote of ["We operated 774 gas stations at the end of 2026.", "Paid members 84,100 81,000 76,200", "81,000 76,200"]) assert.ok(findQuote(text, quote), quote);
	for (const quote of ["Paid members 84,100 81,000 76,2", "Paid members 84", "Includes 1", "010 others", "8% or 0.85", "85"]) assert.equal(findQuote(text, quote), undefined, quote);
});

test("a quote may come from a part of a fetched page that was not shown", () => {
	const cache = mkdtempSync(join(tmpdir(), "stored-pages-")), row = "Membership fees\n\n$\n\n5,907\u00a0\n\n$\n\n5,323\u00a0";
	writeFileSync(join(cache, "page1.json"), JSON.stringify({ urls: [{ url: PAPER, title: "Annual Report", content: `(amounts in millions)\n\n${row}`, error: null }, { url: REPO, title: "", content: "404", error: "Not found" }] }));
	const read = (extra: Record<string, unknown>) => { const texts = new SourceTexts(); captureSourceText(texts, { toolName: "fetch_content", input: { urls: [PAPER, REPO] }, content: [{ type: "text", text: "2 URLs fetched" }], details: { urls: [PAPER, REPO], successful: 1, responseId: "page1", ...extra } }, "/w", cache); return texts; };
	assert.equal(fact(save(read({}), "Membership fees were $5.907 billion", "Membership fees $ 5,907 $ 5,323", PAPER)).title, "Annual Report");
	assert.match(problem(save(read({}), "Membership fees were $5.970 billion", "Membership fees $ 5,970 $ 5,323", PAPER)), /not in the text/);
	assert.deepEqual(read({}).sources(), [PAPER]);
	assert.deepEqual(read({ mode: "answer" }).sources(), []);
	assert.deepEqual(read({ responseId: "../page1" }).sources(), []);
});

test("a claim that something is not disclosed needs two searches that were run", () => {
	const log = join(mkdtempSync(join(tmpdir(), "searches-")), "log.jsonl");
	assert.equal(searchedTerms(log).size, 0);
	for (const findText of ["eCommerce", ["online sales"]]) logSearch({ toolName: "get_search_content", input: { responseId: "a", findText }, content: [], details: { url: PAPER, matchCount: 0 } }, log);
	const absent = (text: string) => checkDraft(text, new Map(), searchedTerms(log)).problems.claimsOfAbsence;
	const claim = "Full-year segment e-commerce growth is not separately disclosed";
	assert.equal(absent(`${claim}.`).length, 1);
	assert.equal(absent(`${claim} (not found; searched for "ecommerce").`).length, 1);
	assert.deepEqual(absent(`${claim} (not found; searched for "ecommerce", "digital sales").`)[0]?.notSearched, ["digital sales"]);
	assert.equal(absent(`${claim} (not found; searched the 10-K for "eCommerce" and "online sales").`).length, 0);
	assert.equal(absent(`${claim} (not found; searched for "eCommerce net sales", "online sales").`).length, 0);
	for (const text of ["Walmart: NOT APPLICABLE as a subscription model.", "The company does not report membership fees.", "No official dollar figure is disclosed for either company."]) assert.equal(absent(text).length, 1, text);
	for (const text of ["The gain is not statistically significant.", "Margins are derived by us and not stated by the company.", "The authors report no gain."]) assert.equal(absent(text).length, 0, text);
});

test("a file name gives way to the title printed in the document", () => {
	const quote = "Net sales increased 10.1 percent, to $297.2 billion.", text = `Costco Wholesale Corporation Reports Fourth Quarter Results. ${quote}`;
	const title = (pageTitle: string, given: string) => fact(checkFact(opened(page(PAPER, text, { title: pageTitle })), { claim: "Net sales rose 10.1%", quote, source: PAPER, title: given })).title;
	const printed = "Costco Wholesale Corporation Reports Fourth Quarter Results";
	assert.deepEqual([title("cost-20260830", printed), title("Document", printed)], [printed, printed]);
	assert.equal(title("Document", "Costco Beats Everyone Again"), "Document");
	const untitled = (pageTitle?: string) => problem(checkFact(opened(page(PAPER, text, { title: pageTitle })), { claim: "Net sales rose 10.1%", quote, source: PAPER }));
	assert.match(untitled("Document"), /Save the fact again with title/);
	assert.deepEqual([untitled(undefined), untitled("Costco Annual Report")], ["", ""]);
	assert.equal(title("Kinetics: Rethinking Test-Time Scaling Laws", printed), "Kinetics: Rethinking Test-Time Scaling Laws");
});

test("the same amount written with another scale is the same figure", () => {
	const texts = opened(page(PAPER, "Net income was $1,200 million on 410,000 orders, or 0.5% of sales of $240 billion."));
	const quote = "Net income was $1,200 million on 410,000 orders, or 0.5% of sales of $240 billion.";
	fact(save(texts, "Net income was $1.2 billion on ~410k orders", quote, PAPER));
	assert.match(problem(save(texts, "Net income was $1.2 million", quote, PAPER)), /does not state \$1\.2 million/);
	assert.match(problem(save(texts, "Net income was €1.2 billion on 41k orders", quote, PAPER)), /does not state €1\.2 billion, 41 k/);
	assert.match(problem(save(texts, "Net income was 1,200% higher", "Net income was $1,200 million on 410,000 orders", PAPER)), /does not state/);
});

test("quotes match across line wraps, Markdown and LaTeX but not inside other numbers", () => {
	assert.ok(findQuote("performance of a **$14\\times$ larger**\nmodel [in tests](https://a.b/c)", "a 14× larger model in tests"));
	assert.ok(findQuote("accuracy was high in most of the trials we ran, and it later fell sharply", "accuracy was high in most … it later fell sharply"));
	assert.equal(findQuote("more than 18% better than before", "8% better than before"), undefined);
	assert.equal(findQuote("fell by 1.5 points overall", "fell by 15 points overall"), undefined);
	assert.equal(findQuote("it later fell sharply after accuracy was high in most", "accuracy was high in most … it later fell sharply"), undefined);
});

test("links to the same paper are one source", () => {
	for (const link of ["https://arxiv.org/pdf/2408.03314v2", "https://arxiv.org/html/2408.03314", "arXiv:2408.03314", "https://doi.org/10.48550/arXiv.2408.03314", "2408.03314"]) assert.equal(sourceKey(link), "arxiv:2408.03314", link);
	assert.equal(sourceKey("https://www.example.com/a/?utm_source=x"), sourceKey("https://example.com/a"));
	assert.notEqual(sourceKey("https://example.com/a?id=1"), sourceKey("https://example.com/a?id=2"));
});

test("a file in a cloned repository is cited by its GitHub address", () => {
	const quote = "o4-mini reported 99.5% pass@1 with a Python interpreter.", root = "/tmp/clones/abc";
	const texts = opened(page("https://github.com/lab/notes/blob/main/README.md", `Repository cloned to: ${root}\n\nReadme`), { toolName: "read", input: { path: `${root}/docs/a b.md` }, content: [{ type: "text", text: quote }] });
	const saved = fact(save(texts, "o4-mini reported 99.5%", quote, `${root}/docs/a b.md`));
	assert.deepEqual([saved.source, saved.read_as], ["https://github.com/lab/notes/blob/main/docs/a%20b.md", "page"]);
});

test("an index record supplies the official title and authors", () => {
	const text = "We show an improvement of 21.6 points on the test set.";
	const texts = opened({ toolName: "feynman_science_database_search", input: {}, content: [], details: { results: [{ title: "The Full Official Title", authors: ["Ada First", "Bo Second"], abs_url: "https://arxiv.org/abs/2408.15240", published: "2024-08-27T00:00:00Z", abstract: text }] } });
	const saved = fact(save(texts, "Improves by 21.6 points", text, "https://arxiv.org/pdf/2408.15240"));
	assert.deepEqual([saved.title, saved.published, saved.read_as], ["The Full Official Title", "2024-08-27", "index record"]);
	const { report } = renderReport(`It improves by 21.6 points [${saved.id}].`, new Map([[saved.id, saved]]));
	assert.match(report, /21\.6 points \[1\]\./);
	assert.match(report, /1\. Ada First et al\., 2024-08-27\. The Full Official Title\. https:\/\/arxiv\.org\/abs\/2408\.15240/);
});

test("a draft is checked sentence by sentence", () => {
	const other = "The study covered 1,250 patients in 14 hospitals across the region.";
	const texts = opened(page(PAPER, oracle), page(REPO, other));
	const a = fact(save(texts, "Oracle@N reaches 96.4%", oracle, PAPER)), b = fact(save(texts, "1,250 patients took part", other, REPO));
	const facts = new Map([[a.id, a], [b.id, b]]);
	assert.equal(checkDraft(`Oracle@N reaches 96.4% at N = 64. [${a.id}] The study had 1250 patients [${b.id}].`, facts).blocking, 0);
	const swapped = checkDraft(`Oracle@N reaches 96.4% [${b.id}]. The study had 1250 patients [${a.id}].`, facts).problems.figuresNotInFact;
	assert.deepEqual(swapped.map((row) => row.savedAs), [[a.id], [b.id]]);
	const bad = checkDraft("It reaches 71.4%. It rose 9.9% (not checked against the full text). See [F000000].", facts);
	assert.deepEqual([bad.problems.figuresWithoutFact.length, bad.problems.unknownFacts.length, bad.labelled.length], [1, 1, 1]);
	assert.equal(checkDraft("```\n99.9%\n```\n## Sources\n1. Title 45.6%", facts).blocking, 0);
	assert.equal(checkDraft("## Also mentioned\n- A study of 45.6% of a very long and detailed list of model names", facts).untagged.length, 0);
	assert.deepEqual(sentences("One is 5%. [F1a2b3c] Two is 6% (e.g. here). Three."), ["One is 5%. [F1a2b3c]", "Two is 6% (e.g. here).", "Three."]);
});

test("quantities separate figures from prose numbers", () => {
	assert.deepEqual(quantities("In 2025, 3 of 14B models (GPT-4, o1) gained 25 basis points [3, 4] at $5").filter((q) => !q.minor).map((q) => q.value + q.unit), ["14b", "25bp", "5"]);
});

test("section numbers and version names are not figures, but results next to a name are", () => {
	const main = (text: string) => quantities(text).filter((q) => !q.minor).map((q) => q.value + q.unit);
	assert.deepEqual(main("Kinetics (2506.05333, 2504.00294v1) costs $2506.05333"), ["2506.05333"]);
	assert.deepEqual(main("As §5.2 and Table 3.1 show, Claude 3.7 Sonnet, GPT-4.5 and Llama 3.1-70B differ"), ["70b"]);
	assert.deepEqual(main("MATH 23.4 and GSM8K 52.9% at 2,000 tokens, up 1.24"), ["23.4", "52.9%", "2000", "1.24"]);
});

test("the tools save, refuse to write a report with an unsupported figure, then write it", async () => {
	const dir = mkdtempSync(join(tmpdir(), "facts-"));
	type Tool = { name: string; execute: (...args: unknown[]) => Promise<{ details: Record<string, unknown> }> };
	const tools = new Map<string, Tool>(); type Hook = (event: unknown, ctx: unknown) => Promise<{ content: { text: string }[] } | undefined>;
	const hooks: Hook[] = [], calls: Hook[] = [], hook = async (event: unknown) => (await Promise.all(hooks.map((handler) => handler(event, { cwd: dir })))).filter(Boolean);
	registerFactLedgerTools({ registerTool: (tool: Tool) => tools.set(tool.name, tool), on: (name: string, handler: Hook) => { if (name === "tool_result") hooks.push(handler); if (name === "tool_call") calls.push(handler); }, getActiveTools: () => [] } as never);
	const run = async (name: string, params: unknown) => (await tools.get(name)!.execute("1", params, undefined, undefined, { cwd: dir })).details;
	await hook(page(PAPER, oracle));
	const ledger = "outputs/.drafts/x-facts.jsonl";
	writeFileSync(join(dir, "d.md"), "It reaches 96.4%.\n");
	const before = await run("feynman_fact_check", { path: "d.md", ledger });
	assert.deepEqual([before.factsInLedger, (before.figuresWithoutFact as unknown[]).length], [0, 1]);
	assert.deepEqual([before.textUnchanged, before.firstStep], [undefined, undefined]);
	writeFileSync(join(dir, "d-draft.md"), "It reaches 96.4%.\n");
	assert.match(String((await run("feynman_fact_check", { path: "d-draft.md", ledger })).firstStep), /cp -n d-draft\.md d-cited\.md/);
	assert.match(String((await run("feynman_fact_check", { path: "d.md", ledger })).textUnchanged), /has not changed since your last check.*a few lines at a time/);
	// Lookup after lookup without a correction: the sixth reminds the agent, and a change to the text starts the count again.
	const lookup = async () => (await hook({ toolName: "web_search", input: {}, content: [] })).flatMap((reply) => reply!.content).filter(({ text }) => /lookups in a row/.test(text)).length;
	const lookUp = async (times: number) => { const reminders: number[] = []; for (let at = 0; at < times; at++) reminders.push(await lookup()); return reminders; };
	assert.deepEqual(await lookUp(6), [0, 0, 0, 0, 0, 0], "a reviewer only reads the text");
	writeFileSync(join(dir, "d.md"), "It reaches 96.4 pct.\n");
	assert.deepEqual(await lookUp(7), [0, 0, 0, 0, 0, 0, 1]);
	writeFileSync(join(dir, "d.md"), "It reaches 96.4 percent.\n");
	assert.deepEqual(await lookUp(7), [0, 0, 0, 0, 0, 0, 1]);
	const blocked = async () => (await Promise.all(calls.map((handler) => handler({ toolName: "fetch_content", input: {} }, { cwd: dir })))).filter((reply) => (reply as { block?: boolean } | undefined)?.block).length;
	assert.equal(await blocked(), 0);
	await lookUp(6);
	assert.equal(await blocked(), 1);
	await run("feynman_fact_check", { path: "d.md", ledger });
	assert.equal(await blocked(), 1, "another check of the same text is no correction");
	writeFileSync(join(dir, "d.md"), "It reaches 96.4 per cent.\n");
	assert.equal(await blocked(), 0);
	await lookUp(1);
	for (let at = 0; at < 12; at++) await hook({ toolName: "bash", input: { command: "grep -n revenue filing.txt" }, content: [] });
	assert.equal(await blocked(), 1, "searches in downloaded files count");
	writeFileSync(join(dir, "d.md"), "It reaches 96.4 per  cent.\n");
	assert.equal(await blocked(), 0);
	const result = await run("feynman_fact_save", { ledger, facts: [{ claim: "Oracle@N reaches 96.4%", quote: oracle, source: PAPER }, { claim: "It reaches 99.1%", quote: oracle, source: PAPER }] });
	const [saved] = result.saved as { id: string }[];
	assert.equal((result.rejected as unknown[]).length, 1);
	writeFileSync(join(dir, "d.md"), `# T\n\nIt reaches 96.4% [${saved!.id}]. It cuts cost 45.2% [${saved!.id}].\n`);
	assert.deepEqual([(await run("feynman_fact_check", { path: "d.md", ledger, output: "outputs/x.md" })).ok], [false]);
	assert.throws(() => readFileSync(join(dir, "outputs/x.md")));
	// The agent copies the draft into place instead of fixing it.
	const bash = { toolName: "bash", input: { command: "cp d.md outputs/x.md" }, content: [{ type: "text", text: "copied" }] };
	writeFileSync(join(dir, "outputs/x.md"), readFileSync(join(dir, "d.md"), "utf8"));
	assert.match((await hook(bash))[0]!.content.at(-1)!.text, /not built by feynman_fact_check/);
	assert.equal(existsSync(join(dir, "outputs/x.md")), false);
	writeFileSync(join(dir, "d.md"), `# T\n\nIt reaches 96.4% [${saved!.id}].\n`);
	assert.equal((await run("feynman_fact_check", { path: "d.md", ledger, output: "outputs/x.md" })).ok, true);
	assert.match(readFileSync(join(dir, "outputs/x.md"), "utf8"), /96\.4% \[1\]\.\n\n## Sources\n\n1\. A page\. https/);
	assert.match(readFileSync(join(dir, "outputs/x.evidence.md"), "utf8"), /52\.9% at N = 1/);
	assert.deepEqual(await hook(bash), []);
	// A filing that the text calls unread is asked for once.
	writeFileSync(join(dir, "e.md"), `# T\n\nIt reaches 96.4% [${saved!.id}, ${saved!.id} context].\n\nFull Item 1A text of the 10-K not read directly.\n`);
	const unread = await run("feynman_fact_check", { path: "e.md", ledger, output: "outputs/e.md" });
	assert.match(String(unread.written), /^Nothing was written\. Look at filingsNotRead/);
	assert.equal((unread.filingsNotRead as { sentences: string[] }).sentences.length, 1);
	assert.equal(((await run("feynman_fact_check", { path: "e.md", ledger, output: "outputs/e.md" })).written as string[]).length, 2);
	assert.match(readFileSync(join(dir, "outputs/e.md"), "utf8"), /96\.4% \[1\]\./);
	const report = readFileSync(join(dir, "outputs/x.md"), "utf8");
	writeFileSync(join(dir, "outputs/x.md"), report.replace("96.4", "99.4"));
	assert.match((await hook(bash))[0]!.content.at(-1)!.text, /changed after the check/);
	assert.equal(readFileSync(join(dir, "outputs/x.md"), "utf8"), report);
	assert.match(readFileSync(join(dir, "outputs/.drafts/x-edited.md"), "utf8"), /99\.4/);
	// An entry edited by hand is dropped, because its ID no longer matches its content.
	const text = readFileSync(join(dir, ledger), "utf8");
	assert.equal(parseLedger(text.replace("reaches 96.4%", "reaches 99.4%")).damaged.length, 1);
});

test("a resumed session still knows what it read", async () => {
	const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
	const texts = registerSourceCapture({ on: (name: string, handler: (event: unknown, ctx: unknown) => void) => handlers.set(name, handler) } as never);
	const { content, details } = page(PAPER, oracle);
	const messages = [{ role: "assistant", content: [{ type: "toolCall", id: "a", name: "fetch_content", arguments: { url: PAPER } }] }, { role: "toolResult", toolCallId: "a", toolName: "fetch_content", content, details, isError: false }];
	handlers.get("session_start")!({}, { cwd: "/work", sessionManager: { getBranch: () => messages.map((message) => ({ type: "message", message })) } });
	assert.deepEqual(texts.sources(), [PAPER]);
});

test("agents and workflows use the ledger, and gaps go back to a researcher", () => {
	const read = (path: string) => readFileSync(path, "utf8");
	for (const agent of ["researcher", "verifier"]) assert.match(read(`.feynman/agents/${agent}.md`), /^tools:.*\bfeynman_fact_save\b/m);
	assert.match(read(".feynman/agents/verifier.md"), /^tools:.*\bfeynman_fact_check\b/m);
	for (const name of ["lit", "deepresearch"]) {
		const prompt = read(`prompts/${name}.md`);
		assert.match(prompt, /"ledger": "outputs\/\.drafts\/<slug>-facts\.jsonl", "output": "outputs\/<slug>\.md"/);
		assert.match(prompt, /"agent": "researcher",\n\s*"task": "Follow-up on/);
		assert.match(prompt, /Do not write the finished report yourself/);
	}
});

test("a reader that saves nothing for several pages is reminded, and saving stops the reminder", () => {
	let hook: (event: unknown, ctx: unknown) => { content: { text: string }[] } | undefined = () => undefined, active = ["feynman_fact_save"];
	registerSourceCapture({ on: (name: string, handler: typeof hook) => { if (name === "tool_result") hook = handler; }, getActiveTools: () => active } as never);
	const read = (count: number) => Array.from({ length: count }, () => hook(page(PAPER, oracle), { cwd: "/work" })?.content.at(-1)!.text);
	assert.deepEqual(read(5), Array(5).fill(undefined));
	assert.match(read(1)[0]!, /read 6 pages since you last saved a fact/);
	hook({ toolName: "feynman_fact_save", input: {}, content: [] }, { cwd: "/work" });
	assert.deepEqual(read(5), Array(5).fill(undefined));
	active = [];
	assert.equal(read(1)[0], undefined);
});

test("a judgment in the summary must be in the review before the report is written", async () => {
	const tools = new Map<string, { execute: (...args: unknown[]) => Promise<{ details: Record<string, unknown> }> }>();
	registerFactLedgerTools({ on() {}, registerTool(tool: { name: string }) { tools.set(tool.name, tool as never); } } as never);
	const cwd = mkdtempSync(join(tmpdir(), "gate-")), at = (path: string) => join(cwd, "outputs", path);
	for (const dir of [".drafts", ".plans"]) mkdirSync(at(dir), { recursive: true });
	const saved = fact(save(opened(page(PAPER, "Acme fees were $5.9 billion. Bolt fees were $6.7 billion.")), "Acme fees were $5.9 billion and Bolt fees $6.7 billion", "Acme fees were $5.9 billion. Bolt fees were $6.7 billion.", PAPER));
	writeFileSync(at(".drafts/deal-facts.jsonl"), `${JSON.stringify(saved)}\n`);
	writeFileSync(at(".drafts/deal-cited.md"), `# Deal\n\n## Executive summary\n\nBolt has a smaller, flat fee line of $6.7 billion [${saved.id}].\n\n## Evidence (per fact)\n\n- **${saved.id}** — words of my own [${saved.id}]\n`);
	// A verifier copied the text with fact IDs, wrote the numbered version over it and deleted the copy.
	writeFileSync(at(".drafts/deal-draft2.md"), "# Deal\n");
	await assert.rejects(tools.get("feynman_fact_check")!.execute("1", { path: "outputs/.drafts/deal-draft2.md", ledger: "outputs/.drafts/deal-facts.jsonl", output: "outputs/.drafts/deal-cited.md" }, undefined, undefined, { cwd }), /deal-rendered\.md/);
	assert.match(readFileSync(at(".drafts/deal-cited.md"), "utf8"), /\[F[0-9a-f]{6}\]/);
	const build = async () => (await tools.get("feynman_fact_check")!.execute("1", { path: "outputs/.drafts/deal-cited.md", ledger: "outputs/.drafts/deal-facts.jsonl", output: "outputs/deal.md" }, undefined, undefined, { cwd })).details;
	const review = (text: string) => writeFileSync(at(".drafts/deal-verification.md"), text);
	writeFileSync(at(".plans/deal.md"), "Plan\n\n## The user's question, word for word\n\nCompare fees.");
	for (let time = 0; time < 2; time++) assert.match(String((await build()).comparisonMissing), /Run feynman_compare/);
	assert.match(String((await build()).reviewIncomplete), /run the reviewer first/);
	review("# Review\n\nAll figures are right.");
	const held = String((await build()).reviewIncomplete);
	assert.match(held, /Question coverage[\s\S]*Judgments checked[\s\S]*"smaller", "flat" in: Bolt has/);
	assert.equal(existsSync(at("deal.md")), false);
	const coverage = "## Question coverage\n| Item | Figure |\n|---|---|\n| Fees | $6.7 billion |\n";
	review(`${coverage}\n## Judgments checked\n| Words | Correct? |\n|---|---|\n| larger | no |\n`);
	assert.match(String((await build()).reviewIncomplete), /"smaller", "flat"/);
	review(`${coverage}\n## Judgments checked\n| Words | Correct? |\n|---|---|\n| smaller, flat | no: $6.7 against $5.9 billion |\n`);
	assert.equal((await build()).reviewIncomplete, undefined);
	assert.doesNotMatch(readFileSync(at("deal.md"), "utf8"), /words of my own|Review incomplete/);
});

test("the report is not written while a source of the draft that exists is missing", async () => {
	const tools = new Map<string, { execute: (...args: unknown[]) => Promise<{ details: Record<string, unknown> }> }>(), originalFetch = globalThis.fetch;
	registerFactLedgerTools({ on() {}, registerTool(tool: { name: string }) { tools.set(tool.name, tool as never); } } as never);
	const cwd = mkdtempSync(join(tmpdir(), "lost-")), at = (path: string) => join(cwd, "outputs", path);
	mkdirSync(at(".drafts"), { recursive: true });
	const saved = fact(save(opened(page(PAPER, oracle)), "Oracle@N reaches 96.4%", oracle, PAPER)), text = `# T\n\nOracle@N reaches 96.4% [${saved.id}].\n`;
	writeFileSync(at(".drafts/t-facts.jsonl"), `${JSON.stringify(saved)}\n`);
	writeFileSync(at(".drafts/t-draft.md"), `${text}\n## Sources\n\n1. SpecCoT speculation — https://papers.example.org/speccot\n`);
	writeFileSync(at(".drafts/t-cited.md"), text);
	const build = async () => (await tools.get("feynman_fact_check")!.execute("1", { path: "outputs/.drafts/t-cited.md", ledger: "outputs/.drafts/t-facts.jsonl", output: "outputs/t.md" }, undefined, undefined, { cwd })).details;
	globalThis.fetch = async (input) => String(input).includes("speccot") ? new Response("<title>SpecCoT: Speculation for Reasoning</title>", { headers: { "content-type": "text/html" } }) : new Response("{}", { status: 404 });
	try {
		const held = await build();
		assert.match(JSON.stringify(held), /droppedButReal.*SpecCoT: Speculation for Reasoning/);
		assert.equal(existsSync(at("t.md")), false);
		writeFileSync(at(".drafts/t-cited.md"), `${text}\n## Also mentioned\n\n- SpecCoT: Speculation for Reasoning — https://papers.example.org/speccot\n`);
		assert.equal((await build()).droppedButReal, undefined);
		assert.match(readFileSync(at("t.md"), "utf8"), /SpecCoT/);
	} finally { globalThis.fetch = originalFetch; }
});

test("a source that is said not to publish something needs searches, also next to a calculation", () => {
	const saved = fact(save(opened(page(PAPER, "Fees were 6,750 and revenue 713,163 million.")), "Fees were 6,750 and revenue 713,163 million", "Fees were 6,750 and revenue 713,163 million", PAPER)), facts = new Map([[saved.id, saved]]);
	const absent = (text: string) => checkDraft(text, facts, new Set()).problems.claimsOfAbsence.length;
	assert.equal(absent(`Bolt does not publish a fee line; fees are 0.95% (our calculation from [${saved.id}]: 6,750 / 713,163).`), 1);
	assert.equal(absent(`The share is 0.95% (our calculation, not stated in the release, from [${saved.id}]: 6,750 / 713,163).`), 0);
});

test("the hint for a refused table row shows the row with the same figures", () => {
	const text = `Net sales: $674.5 billion, and adjusted EPS of $2.51 are the base for guidance. ${"Other text. ".repeat(60)} Net sales $ 180,554 $ 173,388 4.1 % $ 674,538 $ 642,637 5.0 %`;
	assert.match(nearestPassage(text, "Net sales $ 674,538 $ 642,637 5.0 % Membership and other income 6,447") ?? "", /674,538 \$ 642,637/);
});

test("a figure is not given to a part of the company that its fact does not mention", () => {
	const facts = new Map([["F111111", { claim: "Membership fee revenue was $4.4B", quote: "Membership fee revenue was $4.4 billion", source: PAPER }], ["F222222", { claim: "Sam's Club membership income was $2.5B", quote: "Sam’s Club U.S. 2,525", source: PAPER }]]);
	const names = (text: string) => foreignSubjects(text, facts, textOfLedger(facts)).flatMap((item) => item.names);
	assert.deepEqual(names("Walmart has Sam's Club membership income of $4.4B [F111111]."), ["Sam's Club"]);
	assert.deepEqual(names("| Walmart Sam's Club membership income | $4.4B [F111111] |"), ["Sam's Club"]);
	assert.deepEqual(names("Fees were $4.4B [F111111], and Sam's Club had $2.5B [F222222]."), []);
	assert.deepEqual(names("In Q4 FY2026 the Annual Report gives $4.4B [F111111]."), []);
});

test("a direction word must fit the pair of figures after it", () => {
	assert.deepEqual(wrongDirections("Sales accelerated (5.9% → 8.4% reported; 7.6% → 6.6% adjusted)."), ['"accelerated" with 7.6% → 6.6']);
	assert.deepEqual(wrongDirections("Sales accelerated (5.9% → 8.4%) but slowed when adjusted (7.6% → 6.6%). Margins slipped (4.35% → 4.22%)."), []);
	assert.deepEqual(wrongDirections("Income rose ($10,383M → $11,685M)."), []);
	assert.deepEqual(wrongDirections("The error improved (12% → 8%), and training accelerated (10 → 2 hours)."), []);
	assert.deepEqual(wrongDirections("Income fell ($10,383M → $11,685M)."), ['"fell" with $10,383M → $11,685']);
});

test("two shares of two measures are not one share", () => {
	const facts = [{ claim: "", quote: "operations, which comprised 86% and 83% of net sales and operating income in 2026, respectively", source: PAPER }];
	assert.deepEqual(measuresOf(facts[0]!.quote), { first: "86", second: "83", of: "net sales", and: "operating income" });
	assert.deepEqual(mixedMeasures("It is concentrated (U.S./Canada ~83–86% of sales).", facts), ["86% is of net sales, 83% is of operating income"]);
	assert.deepEqual(mixedMeasures("It made 86% of net sales and 83% of operating income there.", facts), []);
	assert.deepEqual(mixedMeasures("U.S./Canada made 86% and 84% (FY25) / 86% and 83% (FY26) of net sales and operating income.", facts), []);
	assert.deepEqual(mixedMeasures("It made 86% of its sales there.", facts), []);
});

test("a calculation that code can repeat loses the label that says it was not repeated", () => {
	const inputs = quantities("$11,685 million, $297,247 million, $4.4 billion, $3.8 billion").filter((item) => !item.minor);
	const label = (text: string) => confirmLabels(text, inputs, quantities).text;
	assert.equal(label("Margin was 3.93% [our calculation, not repeated by code: 11,685 ÷ 297,247]."), "Margin was 3.93% [our calculation: 11,685 ÷ 297,247].");
	assert.equal(label("Fees grew +15.8% (our calculation, not repeated by code: 4.4 ÷ 3.8 − 1 [F111111])."), "Fees grew +15.8% (our calculation: 4.4 ÷ 3.8 − 1 [F111111]).");
	for (const text of ["Margin was 4.93% (our calculation, not repeated by code: 11,685 ÷ 297,247).", "Margin was 3.93% (our calculation, not repeated by code: 11,999 ÷ 305,318).", "The median was 3.93% (our calculation, not repeated by code: median of 12 values)."]) assert.equal(label(text), text);
	const many = quantities("$150.4 billion, $706,413 million, $99.6 billion, $79.3 billion, $29.5 billion, $12.1 billion, 706,413 and 79.3 and $79,300").filter((item) => !item.minor);
	const among = (text: string) => confirmLabels(text, many, quantities).text;
	assert.equal(among("150.4 ÷ 706.413 = 21.3% (our calculation, not repeated by code: 150.4 ÷ 706.413)."), "150.4 ÷ 706.413 = 21.3% (our calculation: 150.4 ÷ 706.413).");
	const chain = "150.4 ÷ (79.3 + 29.5 + 12.1) − 1 = 150.4 ÷ 120.9 − 1 = **+24.4%** (our calculation, not repeated by code: 150.4 ÷ 120.9 − 1)";
	assert.equal(among(chain), chain.replace(", not repeated by code", ""));
	for (const text of [chain.replace("24.4", "26.4"), "Sales grew 24.4% (our calculation, not repeated by code: 150.4 ÷ 120.9 − 1)."]) assert.equal(among(text), text);
});

test("a quote that runs on into the footnote still gets the table's column headings", () => {
	const html = `Intro. <table><tr><td></td><td>52 Weeks</td><td>52 Weeks</td></tr><tr><td></td><td></td><td>Adjusted*</td></tr><tr><td>Total Company</td><td>8.4%</td><td>6.6%</td></tr></table>\n\n*Excluding gasoline prices. More text.`;
	const markdown = "Intro.\n\n| | 52 Weeks | 52 Weeks Adjusted* |\n|---|---|---|\n| Total Company | 8.4% | 6.6% |\n\n*Excluding gasoline prices. More text.";
	for (const page of [html, markdown]) {
		const columns = columnsOf(page, page.indexOf("Total Company"), page.indexOf(" More text"));
		assert.deepEqual(columns.map(({ figure, heading }) => [figure, /Adjusted/.test(heading)]), [["8.4%", false], ["6.6%", true]]);
		assert.deepEqual(columnsOf(page, page.indexOf("More text"), page.length), []);
	}
});

test("two shares are not given to two places", () => {
	const facts = [{ claim: "", quote: "operations, which comprised 86% and 83% of net sales and operating income in 2026", source: PAPER }];
	assert.equal(mixedMeasures("Costco depends on them (86% U.S./83% Canada of sales and operating income).", facts).length, 1);
	assert.deepEqual(mixedMeasures("They are 86% and 83% of net sales and operating income; 86%/83% in 2026.", facts), []);
	assert.deepEqual(mixedMeasures("Net sales (86%) and operating income (83%) come from there.", facts), []);
});

test("amounts near a searched term are shown when no fact carries them", () => {
	const url = "https://example.com/10-k", draft = 'Full-year eCommerce growth is not disclosed (not found; searched for "full year", "eCommerce").';
	const pages = [{ url, content: "Total 482,975 462,415 Of total net sales, approximately $99.6 billion, $79.3 billion and $65.4 billion related to eCommerce for fiscal 2026, 2025 and 2024. The full year brought $1.2 billion and $1.3 billion of tax." }];
	assert.match(figuresLeftOut(draft, [], pages, quantities).map(({ passage }) => passage).join("\n"), /^[^\n]*\$99\.6 billion[^\n]*eCommerce[^\n]*$/);
	assert.deepEqual(figuresLeftOut(draft, quantities("$99.6 billion"), pages, quantities), []);
	assert.deepEqual(figuresLeftOut("Sales rose.", [], pages, quantities), []);
});

test("no standalone line is a claim of absence", () => {
	const count = (text: string) => checkDraft(`# T\n\n${text}\n`, new Map()).absences.length;
	assert.deepEqual(['Bolt: no standalone "membership fee income" line; it reports a broader one.', "Bolt has no separate membership-fee line.", "The shop has no separate entrance."].map(count), [1, 1, 0]);
	assert.ok(topicsOf('Bolt: no standalone "membership fee income" line.').includes("membership fee"));
});

test("growth is worked out from saved amounts instead of called not disclosed", () => {
	const facts = [{ id: "F111111", claim: "Acme U.S. eCommerce net sales were $99.6 billion in fiscal 2026 and $79.3 billion in fiscal 2025." }, { id: "F222222", claim: "Acme eCommerce sales increased $8.5 billion or 7.0% in fiscal 2026 and $7.2 billion in 2025." }, { id: "F333333", claim: "Acme membership fees were $4.4 billion in 2026 and $3.8 billion in 2025." }];
	const absence = 'No full-year eCommerce growth percentage is disclosed by Acme (not found; searched for "eCommerce").', open = (text: string, said = absence) => growthToWorkOut([said], text, facts, quantities).map(({ id }) => id);
	assert.deepEqual(open(absence), ["F111111"]);
	assert.deepEqual(open("U.S. online sales rose 25.6% (our calculation from [F111111]: 99.6 ÷ 79.3 − 1)."), []);
	assert.deepEqual(open("", "Acme discloses no eCommerce margin."), []);
	// Sentences saved word for word start with "Of Acme's total", and the company may stand only at the start of the paragraph.
	const saved = [{ id: "F444444", claim: "Of Acme U.S.'s total net sales, approximately $99.6 billion and $79.3 billion related to eCommerce for fiscal 2026 and 2025, respectively" }, { id: "F555555", claim: "Acme operating income: $29,825 million (FY2026) vs $29,348 million (FY2025)" }];
	const sentence = "Full-year e-commerce growth rate is NOT stated in the releases — do not extrapolate.";
	assert.deepEqual(growthToWorkOut([sentence], `- Acme: $99.6B vs $79.3B [F444444]. ${sentence}`, saved, quantities).map(({ id }) => id), ["F444444"]);
	assert.deepEqual(growthToWorkOut([sentence], `- Bolt: 11% of sales. ${sentence}`, saved, quantities), [], "another company");
	assert.deepEqual(growthToWorkOut(["Acme full-year e-commerce growth rate (not stated in sources read)."], "", saved, quantities).map(({ id }) => id), ["F444444"], "its operating income has nothing to do with it");
});

test("an amount right behind the searched words answers the search", () => {
	const pages = [{ url: "https://example.com/10-k", content: "Membership fee revenue is recognized over time. Membership fee revenue was $4.4 billion, $3.8 billion and $3.1 billion for fiscal 2026, 2025 and 2024, respectively. Deferred fees were $2.0 billion." }];
	const absence = 'The fee is not disclosed (not found; searched for "membership fee" in the 10-K).', passages = (text: string, all = pages) => statedAfterTerm([absence], text, all, quantities).map(({ passage }) => passage);
	assert.deepEqual(passages(absence), ["Membership fee revenue was $4.4 billion, $3.8 billion and $3.1 billion for fiscal 2026, 2025 and 2024, respectively."]);
	assert.deepEqual([passages(`${absence} Fees rose to $4.4 billion.`), passages(absence, [{ url: "https://example.com/r", content: "Membership fee revenue grew 15.1%." }])], [[], []]);
	assert.deepEqual(statedAfterTerm(['Not found (searched for "fees").'], "", pages, quantities), []);
});

test("a source named beside a fact from another source is reported", () => {
	const facts = new Map([["F111111", { claim: "Oracle@N reaches 96.4%", quote: "Oracle@N reaches 96.4%", title: "Sampling Is Not Selecting", source: "https://sol.example.org/1" }], ["F222222", { claim: "Gains flatten", quote: "gains flatten", title: "Leal critique", source: "https://arxiv.org/abs/2612.02436" }]]);
	const names = (text: string) => foreignSources(text, facts, ["- cooking-agi measuring.en.md — https://github.com/x/cooking-agi"]).flatMap((item) => item.names);
	assert.deepEqual(names("Oracle@N is an upper bound (cooking-agi measuring [F111111]; Sampling Is Not Selecting [F111111])."), ["cooking-agi measuring"]);
	assert.deepEqual(names("Gains flatten (Leal [F111111])."), ["Leal"]);
	const pav = new Map([["F111111", { claim: "PAVs are 8% better", quote: "8% better", source: "https://arxiv.org/abs/2410.08146" }], ["F222222", { claim: "x", quote: "x", authors: ["Amrith Setlur"], source: "https://example.org/other" }]]);
	assert.deepEqual(foreignSources("Verifiers help (Setlur et al. [F111111]).", pav, ["19. Setlur et al. Rewarding Progress. https://arxiv.org/abs/2410.08146"]), []);
	assert.deepEqual(names("Gains flatten (Leal [F222222]; Nature 2025 [F111111]; release figure [F111111]; unknown name [F111111])."), []);
});

test("a filing that was read without saving a fact still contradicts not disclosed", async () => {
	const tools = new Map<string, { execute: (...args: unknown[]) => Promise<{ details: Record<string, unknown> }> }>(), before = process.env.PI_WEB_ACCESS_CACHE_ROOT;
	registerFactLedgerTools({ on() {}, registerTool(tool: { name: string }) { tools.set(tool.name, tool as never); } } as never);
	const cwd = mkdtempSync(join(tmpdir(), "unread-")), release = "https://www.sec.gov/Archives/edgar/data/104169/000010416926000032/earningsrelease.htm";
	mkdirSync(join(cwd, "web-search-cache"));
	process.env.PI_WEB_ACCESS_CACHE_ROOT = cwd;
	try {
		const saved = fact(save(opened(page(release, "Acme net sales were $706.4 billion.")), "Acme net sales were $706.4 billion", "Acme net sales were $706.4 billion.", release));
		writeFileSync(join(cwd, "facts.jsonl"), `${JSON.stringify(saved)}\n`);
		writeFileSync(join(cwd, "t-cited.md"), `# T\n\nAcme net sales were $706.4 billion [${saved.id}]. Acme does not disclose full-year eCommerce sales (searched for "eCommerce", "online").\n`);
		const check = async () => (await tools.get("feynman_fact_check")!.execute("1", { path: "t-cited.md", ledger: "facts.jsonl" }, undefined, undefined, { cwd })).details;
		assert.equal((await check()).statedInSources, undefined);
		writeFileSync(join(cwd, "web-search-cache", "a1.json"), JSON.stringify({ urls: [{ url: "https://stock.example.com/0000104169-26-000055.pdf", title: "10-K", content: "Of total net sales, approximately $99.6 billion, $79.3 billion and $65.4 billion related to eCommerce for fiscal 2026, 2025 and 2024, respectively." }] }));
		assert.match(JSON.stringify((await check()).statedInSources), /99\.6 billion/);
		writeFileSync(join(cwd, "t-cited.md"), `# T\n\nAcme net sales were $706.4 billion [${saved.id}]. Acme releases show only Q4 global eCommerce growth.\n`);
		assert.match(JSON.stringify((await check()).statedInSources), /99\.6 billion/);
	} finally { if (before === undefined) delete process.env.PI_WEB_ACCESS_CACHE_ROOT; else process.env.PI_WEB_ACCESS_CACHE_ROOT = before; }
});

test("a release without an opened annual report of the same company is named", () => {
	const releases = [{ source: "https://stock.acme.com/content/0000104169-26-000032/earningsreleasefy26q4.htm", title: "Press release" }, { source: "https://arxiv.org/abs/2408.03314", title: "Scaling" }];
	const report = (url: string, start: string) => ({ url, title: "", content: `${start} ${"text ".repeat(5000)}` });
	assert.deepEqual(annualReportsNotOpened(releases, []), ["Press release"]);
	assert.deepEqual(annualReportsNotOpened(releases, [report("https://www.sec.gov/Archives/edgar/data/909832/x/bolt.htm", "Bolt annual report on Form 10-K")]), ["Press release"]);
	assert.deepEqual(annualReportsNotOpened(releases, [report("https://www.sec.gov/Archives/edgar/data/104169/x/f.htm", "Annual report on Form 10-K")]), []);
	assert.deepEqual(annualReportsNotOpened(releases, [report("https://example.org/f.pdf", "ACME Inc. Form 10-K")]), []);
});

test("a review may not answer a question about full years with one quarter", () => {
	const gaps = (period: string, figure: string) => reviewGaps(`## Question coverage\n\n| Item | Subject | Period | Figure in the text |\n|---|---|---|---|\n| E-commerce | Bolt | ${period} | ${figure} |\n`, [], true);
	assert.match(gaps("FY2025–FY2026", "Q4 global +16%→+24%; U.S. +20%→+27%").join(), /one quarter[\s\S]*Q4 global/);
	assert.deepEqual(gaps("FY2025–FY2026", "Q4 global +24%; full year: MISSING"), []);
	assert.deepEqual(gaps("FY2025–FY2026", "$79.3B→$99.6B (+25.6%); Q4 +27%"), []);
	assert.deepEqual(gaps("Q4 FY2026", "Q4 global +24%"), []);
});

test("level growth is not flat sales", () => {
	assert.deepEqual(["Adjusted basis was essentially flat ($29.504B → $31.096B; +5.4%).", "Operating income was nearly flat (+1.6%).", "The margin was flat (4.33% → 4.36%).", "Fees were stable (−7.2%)."].map((text) => flatWithGrowth(text).length), [1, 0, 0, 1]);
	assert.deepEqual(["Bolt leads: net income +13.9% (our calculation: 9,226 ÷ 8,099 − 1) vs essentially flat operating income (+1.6%).", "Net income rose 13.9% vs 10.5%.", "Operating income rose 1.6% and net income 10.5%."].map((text) => differentProfits(text).length), [1, 0, 0]);
	assert.deepEqual(["Full-year growth is not disclosed (searched for \"online\"; annual report not opened).", "Fees are not found; the 10-K was not read.", "The 10-K was not read.", "Not disclosed; the annual report was not opened (https://example.org/r.pdf: 403).", "The annual report has not changed."].map((text) => reportNotOpened(text).length), [1, 1, 0, 0, 0]);
	assert.deepEqual(["The share for 2025 is not disclosed in the parts read.", "It is not disclosed in the FY2025 10-K (searched for \"digital\").", "The share rose in parts of Asia."].map((text) => onlyPartsRead(text).length), [1, 0, 0]);
	assert.deepEqual(["Both disclose tariff risks; Bolt additionally concentrates in Ohio, while Acme discloses tariff and cyber risks.", "Both disclose tariff risks; Bolt also relies on Ohio."].map(isExclusive), [true, false]);
	assert.deepEqual(["Bolt has flat-to-down comp sales.", "Its comp sales moved sideways (4.5% → 4.6%).", "Risks: tariffs, flat store demand.", "Segment comps were roughly flat-to-slower (4.5% → 4.6%).", "Bolt has flat comp sales growth.", "Comparable sales were flat (0.1%).", "Comp sales fell (-1.2%).", "Comp sales grew at a steady 4.6%."].map((text) => flatSales(text).length), [1, 1, 1, 1, 0, 0, 0, 0]);
	assert.deepEqual(["The quote and the figure are now saved as facts.", "It also names competition (per research note).", "The files are now saved in the cloud.", "Pandemics are also listed (research note quotes them; not re-saved to the ledger)."].map((text) => editingNotes(text).length > 0), [true, true, true, true]);
});

test("a review may not call a measure covered without its figure", () => {
	const gaps = (row: string) => reviewGaps(`## Question coverage\n\n| # | Item | Status |\n|---|---|---|\n${row}\n`, [], true);
	assert.match(gaps("| 4 | E-commerce growth both years | Covered (release + 10-K, FY2025) |").join(), /"covered" is not a figure[\s\S]*E-commerce growth/);
	assert.deepEqual(["| 4 | E-commerce growth | 15.6% / 20.9% |", "| 4 | E-commerce growth, FY2025 | MISSING |", "| 6 | Main risks | Covered (key quotes) |", "| 7 | Synthesis | Covered |"].flatMap(gaps), []);
});

test("a calculation may write a cited amount in another form", () => {
	const facts = new Map([["F111111", { ...fact(save(opened(page(PAPER, "Fees were $4.4 billion.")), "Fees were $4.4 billion", "Fees were $4.4 billion.", PAPER)), id: "F111111" }], ["F222222", { ...fact(save(opened(page(PAPER, "Net sales were $706,413 million.")), "Net sales were $706,413 million", "Net sales were $706,413 million.", PAPER)), id: "F222222" }]]);
	const problems = (working: string, before = "Fees are") => { const { calculationsNotReproduced, wrongCalculations } = checkDraft(`${before} (our calculation: ${working}, from [F111111], [F222222]).`, facts, new Set()).problems; return [calculationsNotReproduced.length, wrongCalculations.length]; };
	for (const working of ["4,400 ÷ 706,413 = 0.62%", "4.4 ÷ 706.413 = 0.62%", "4.4 ÷ 706.4 = 0.62%"]) assert.deepEqual(problems(working), [0, 0], working);
	assert.deepEqual(problems("4.4 ÷ 706.4 = 0.62%", "Fees are part of $706.4B in net sales"), [0, 0]);
	assert.deepEqual(problems("4,400 ÷ 706,413 = 0.9%"), [0, 1]);
	assert.deepEqual(problems("4,500 ÷ 706,413 = 0.64%"), [1, 0]);
	assert.deepEqual(problems("4.4 ÷ 706.4 = 0.62%", "Fees are part of $709.4B in net sales"), [1, 0]);
});

test("a ranking of risks needs a fact that says it, or a label as the writer's judgment", () => {
	const facts = new Map([["F111111", { claim: "Smaller models carry a higher risk of failure", quote: "a higher risk of failure", source: PAPER }]]);
	const count = (text: string) => rankedRisks(text, facts).length;
	assert.equal(count("Bolt is larger and faces more execution/tariff risk [F111111]."), 1);
	assert.equal(count("Its risks are more execution-sensitive."), 1);
	assert.equal(count("Bolt has a warehouse arm, and heavier exposure to tariffs. It discloses a wider risk set."), 2);
	assert.equal(count("Bolt faces more tariff risk (our judgment: it imports more)."), 0);
	assert.equal(count("Smaller models carry a higher risk [F111111]."), 0);
	assert.equal(count("Both disclose tariff risk; more details follow."), 0);
	const listed = new Map([["F222222", { claim: "Top operational risk: keeping staff", quote: "Our failure to retain staff could harm us.", source: PAPER }]]);
	assert.equal(rankedRisks("Bolt flags staff as its top strategic/operational risks [F222222].", listed).length, 1);
	assert.equal(rankedRisks("Bolt lists staff among its operational risks [F222222].", listed).length, 0);
	assert.equal(addedRank("Top operational risk: keeping staff", "Our failure to retain staff could harm us."), "Top operational risk");
	assert.equal(addedRank("Tariffs are the top risk", "We consider tariffs the top risk."), undefined);
	assert.equal(addedRank("Smokers have a higher risk (HR 2.1)", "an increased risk (HR 2.1)"), undefined);
});

test("a note to the editor may not stand in the report", () => {
	assert.equal(editingNotes('Ord (writing, tobyord.com; add date 25 June 2025, label "Jan 2025" unverified) argues this.').length, 1);
	assert.equal(editingNotes("The date is TBD.").length, 1);
	assert.equal(editingNotes("Slug: `ttc` · Status: synthesized draft (citations pending verifier)").length, 1);
	assert.equal(editingNotes("*Draft — facts carry IDs; to be cited by the verifier.*").length, 1);
	assert.equal(editingNotes("The merger is pending; the draft rule was published.").length, 0);
	assert.equal(editingNotes("Agents that search, add citations, and change the source code help.").length, 0);
	assert.equal(editingNotes("Verifiers add latency; the date of release is unverified.").length, 0);
});

test("a figure after \"vs\" may belong to the year before the one that the fact names", () => {
	const claims = ["Bolt FY2026 net sales $706.413B vs $674.538B (+4.7%)."];
	assert.deepEqual(wrongYears("Net sales were $706.413B in FY2026 vs $674.538B in FY2025.", claims), []);
	assert.equal(wrongYears("Net sales were $706.413B in FY2025.", claims).length, 1);
	assert.equal(wrongYears("Net sales were $674.538B in FY2024.", claims).length, 1);
});

test("no 'membership fee income' line is disclosed: the topic is membership fee", () => {
	assert.deepEqual(topicsOf('- Walmart: no single "membership fee income" line is disclosed; it discloses "membership and other income" [F1].').includes("membership fee"), true);
	assert.deepEqual(topicsOf("There is no doubt. The figure is not reported."), []);
});

test("a formula may use the result of an earlier one", () => {
	const inputs = ["99.6", "79.3", "35.8", "29.5"].map((value) => ({ value, unit: "b", currency: "$", text: `$${value} billion`, minor: false }));
	const [, , last] = formulas("99.6 + 35.8 = 135.4; 79.3 + 29.5 = 108.8; 135.4 ÷ 108.8 − 1", inputs);
	assert.equal(last?.result?.toFixed(4), "0.2445");
	assert.equal(formulas("99.6 + 35.8 = 139.4; 139.4 ÷ 79.3", inputs)[1]?.result, undefined);
});

test("a list of searches does not excuse \"not disclosed\" when a saved fact states the amount", () => {
	const add = (id: string, claim: string): [string, Fact] => [id, { id, claim, quote: claim, source: "https://example.com/10-k", title: "Annual report" } as Fact];
	const facts = new Map([add("F0dbd67", "Bolt membership fee revenue was $4.4 billion in fiscal 2026."), add("F000001", "Acme membership fee revenue was $5.9 billion in fiscal 2026."), add("F000002", "Bolt net sales were $706 billion in fiscal 2026.")]);
	const searches = new Set(["membership fee income", "membership and other income"]);
	const absent = (text: string) => checkDraft(text, facts, searches).problems.claimsOfAbsence as { savedAs?: string[] }[];
	const claim = '- Bolt: no single "membership fee income" line is disclosed (not found; searched for "membership fee income", "membership and other income").';
	assert.deepEqual(absent(claim).map(({ savedAs }) => savedAs), [["F0dbd67"]]);
	assert.deepEqual(absent(`${claim}\n\nMembership fee revenue was $4.4 billion [F0dbd67].`), []);
	assert.deepEqual(absent('- Bolt: net sales for clubs are not disclosed (not found; searched for "membership fee income", "membership and other income").'), []);
});

test("the reason in a judgment label must be true and sourced", () => {
	const count = (text: string) => weakReasons(text).length;
	assert.equal(count("Bolt discloses more (our judgment: 8 Item 1A passages listed here vs 6 Acme passages [F0dbd67, F0dbd68])."), 1);
	assert.equal(count("Bolt is more diversified (our judgment: three reportable segments vs Acme's single operation [release table, not saved as a fact])."), 1);
	assert.equal(count("Bolt is more diversified (our judgment: three segments vs one)."), 1);
	assert.equal(count("Bolt is larger (our judgment: revenue $713.2B vs $303.2B [F0dbd67; F0dbd68])."), 0);
	assert.equal(count("Acme is steadier (our judgment: its fees recur every year)."), 0);
	assert.equal(count("Other passages are not individually saved as facts."), 0);
});

test("a judgment label covers only its own part of the sentence", () => {
	const risks = (text: string) => rankedRisks(text, new Map()).length;
	assert.equal(risks("Both grow slowly (our judgment: margins are flat; sales rose); tariffs are its most structural risk."), 1);
	assert.equal(risks("Both grow slowly; tariffs are its most structural risk (our judgment: imports are a third of sales)."), 0);
	assert.equal(risks("In our judgment tariffs are the biggest risk; privacy is a more serious risk."), 0);
	assert.equal(risks("The main risks are tariffs and privacy."), 0);
});

test("a figure for a part of the company is not given to the whole", () => {
	const quote = "Net sales growth was due to our international markets, which includes strong eCommerce growth of $6.3 billion and $4.7 billion for fiscal 2026 and 2025.";
	const facts = new Map([["F0dbd67", { id: "F0dbd67", claim: "Bolt eCommerce grew by $6.3B.", quote, source: "https://example.com/10-k" } as Fact]]);
	assert.equal(leftOutScope("Bolt discloses eCommerce gains of $6.3B in FY2026 [F0dbd67].", facts).length, 1);
	assert.equal(leftOutScope("Bolt's international eCommerce sales grew by $6.3B in FY2026 [F0dbd67].", facts).length, 0);
	assert.equal(leftOutScope("Bolt names online growth abroad as a driver in 2026 [F0dbd67].", facts).length, 0);
	facts.set("F0dbd68", { id: "F0dbd68", claim: "Bolt opened 28 stores.", quote: "We opened 28 stores: 18 in the U.S., five in our Canadian segment and five elsewhere.", source: "https://example.com/10-k" } as Fact);
	assert.equal(leftOutScope("Bolt opened 28 stores [F0dbd68].", facts).length, 0);
	assert.deepEqual(foreignSubjects("Excluding FX, sales rose 8% [F0dbd67].", facts, "excluding fx"), []);
});

test("a count from a table in thousands keeps its scale", () => {
	const make = (id: string, quote: string, scale: string): [string, Fact] => [id, { id, claim: quote, quote, scale, source: "https://example.com/10-k" } as Fact];
	const facts = new Map([make("F0dbd67", "Paid members 84,100 81,000 76,200", "k"), make("F0dbd68", "Net sales 297,247 269,912 Stores 10,955 10,771", "m")]);
	assert.equal(lostScale("Paid members 81,000 (2025) → 84,100 (2026) [F0dbd67].", facts).length, 2);
	assert.deepEqual(lostScale("Paid members 81,000 thousand → 84,100 thousand [F0dbd67].", facts), []);
	assert.deepEqual(lostScale("Paid members rose to 84.1 million [F0dbd67].", facts), []);
	assert.equal(lostScale("Paid members 84,100k; others 81,000 [F0dbd67].", facts).length, 1, "the unit of one part does not cover the next");
	assert.deepEqual(lostScale("| Members | 84,100 [F0dbd67] |", facts, "| Item | 2026 (in thousands) |"), []);
	assert.equal(lostScale("Net sales were $297,247 in 2026 [F0dbd68].", facts).length, 1);
	assert.deepEqual(lostScale("It runs 10,955 stores [F0dbd68].", facts), []);
	assert.deepEqual(lostScale("Growth was 10.1% (our calculation from [F0dbd68]: $297,247 ÷ $269,912 − 1).", facts), []);
});

test("web pages are opened as text, not as raw code", () => {
	let hook: (event: unknown) => unknown = () => undefined;
	registerSourceCapture({ on: (name: string, handler: typeof hook) => { if (name === "tool_call") hook = handler; } } as never);
	const mode = (input: Record<string, unknown>, toolName = "fetch_content") => { hook({ toolName, input }); return input.mode; };
	assert.equal(mode({ mode: "raw", url: "https://example.com/report-2026.htm" }), "readable");
	assert.equal(mode({ mode: "raw", urls: ["https://example.com/a.html", "https://example.com/b.html?x=1"] }), "readable");
	assert.equal(mode({ mode: "raw", url: "https://example.com/facts.json" }), "raw");
	assert.equal(mode({ mode: "raw", urls: ["https://example.com/a.html", "https://example.com/facts.json"] }), "raw");
	assert.equal(mode({ url: "https://example.com/a.html" }), undefined);
});

test("labels of a table that lost its columns are not guessed", () => {
	const flat = { id: "Fee9cdc", quote: "were as follows: 16 Weeks 16 Weeks 52 Weeks 12 Weeks Adjusted\\* Adjusted\\* U.S. 10.7% 7.2% 8.2% 6.6% Total Company 9.4% 6.7% 8.4% 6.6%" };
	assert.equal(unconfirmedColumns("Total 8.4% adj. / 6.6% rep. [Fee9cdc].", [flat]).length, 1);
	assert.deepEqual(unconfirmedColumns("Total 8.4% adj. / 6.6% rep. (column not confirmed) [Fee9cdc].", [flat]), []);
	assert.deepEqual(unconfirmedColumns("Total comparable sales rose 8.4% [Fee9cdc].", [flat]), []);
	assert.deepEqual(unconfirmedColumns("Total 8.4% reported, 6.6% adjusted [Fee9cdc, F000001].", [flat, { id: "F000001", quote: "Total Company 8.4% 6.6%", columns: [{ figure: "8.4%", heading: "52 Weeks" }, { figure: "6.6%", heading: "52 Weeks Adjusted" }] }]), []);
	const paired = { ...flat, quote: flat.quote.replace("12 Weeks", "52 Weeks") };
	assert.match(String(unconfirmedColumns("Total 8.4% adj. / 6.6% rep. [Fee9cdc].", [paired])[0]), /contradict "8\.4% adj"|contradict "8\.4% adj/);
	assert.deepEqual(unconfirmedColumns("Total 8.4% rep. / 6.6% adj. [Fee9cdc].", [paired]), []);
	assert.equal(isExclusive("Both disclose competition; Acme adds currency risk; Bolt adds tariffs."), true);
});

test("a long page that was already shown is not shown again, but stays quotable and searchable", () => {
	const handlers = new Map<string, (event: unknown, ctx: unknown) => { content: { text: string }[] } | undefined>();
	const texts = registerSourceCapture({ on: (name: string, handler: never) => { handlers.set(name, handler); }, getActiveTools: () => [] } as never);
	const url = "https://example.com/report-2026.htm", page = `Operating income was 29,825 million. ${"Other text of the filing. ".repeat(600)}`;
	const open = (address: string, text: string, input = {}, details = {}) => handlers.get("tool_result")!({ toolName: "fetch_content", input: { url: address, ...input }, content: [{ type: "text", text }], details: { urls: [address], responseId: "id2", successful: 1, totalChars: 378793, mode: "readable", ...details } }, { cwd: "/tmp" });
	assert.equal(open(url, page), undefined);
	const again = open(`${url}?utm_source=x`, page);
	assert.equal(again?.content.length, 1);
	assert.match(again!.content[0]!.text, /already opened.*responseId: "id2"/s);
	assert.doesNotMatch(again!.content[0]!.text, /29,825/);
	assert.equal(texts.containing("Operating income was 29,825 million").length, 1);
	// A short page, another page, another way of reading it, and a question about it are shown.
	assert.equal(open("https://example.com/short", "Short page."), undefined);
	assert.equal(open("https://example.com/short", "Short page."), undefined);
	assert.equal(open("https://example.com/other", page), undefined);
	assert.equal(open(url, page, {}, { mode: "raw" }), undefined);
	assert.equal(open(url, page, { prompt: "What is the income?" }), undefined);
	// The note itself is no source when a session is resumed.
	const resumed = new SourceTexts();
	captureSourceText(resumed, { toolName: "fetch_content", input: { url }, content: again!.content.map((part) => ({ type: "text", ...part })), details: { urls: [url], mode: "readable" } }, "/tmp");
	assert.deepEqual(resumed.sources(), []);
});

test("growth that sped up or slowed must fit the rates of the years named", () => {
	const text = "Comparable-sales growth decelerated at both companies (Costco +8% FY2026 vs +6% FY2025 reported [Fc80e02]; Walmart U.S. +4.3% FY2026 vs +4.8% FY2025 [F559669]); e-commerce keeps expanding.";
	assert.deepEqual(wrongDirections(text), ['"decelerated" with +8% FY2026 vs +6% FY2025']);
	assert.deepEqual(wrongDirections(text.replace("decelerated", "accelerated")), ['"accelerated" with +4.3% FY2026 vs +4.8% FY2025']);
	assert.deepEqual(wrongDirections("Growth slowed from 4.8% in fiscal 2025 to 4.3% in fiscal 2026."), []);
	assert.deepEqual(wrongDirections("Growth accelerated from 4.8% in fiscal 2025 to 4.3% in fiscal 2026.").length, 1);
	assert.deepEqual(wrongDirections("Sales grew 4.7% in FY2026 vs 5.0% in FY2025."), []);
	assert.deepEqual(wrongDirections("Costs slowed. Sales rose 8% in FY2026 vs 6% in FY2025."), []);
	assert.deepEqual(speedWithoutRates(text), []);
	assert.equal(speedWithoutRates("Walmart prints 4.2% and 4.4%. Comparable-sales growth decelerated at both companies; e-commerce keeps expanding (+21%, +20%).").length, 1);
	assert.equal(speedWithoutRates("Sales growth slowed (+8.1% → +5.0%).").length, 0);
	assert.equal(speedWithoutRates("Speculative decoding accelerated inference.").length, 0);
	assert.equal(leadWithoutRates("Growth favors Bolt on sales (+10.1% vs +4.7%), and Nut's operating-income growth (+8.6% in FY2025) outpaced Bolt's net-income growth.").length, 1);
	assert.deepEqual(leadWithoutRates("Bolt outgrew Nut on net sales (+10.1% vs +4.7%) and Nut's +8.6% outpaced Bolt's 8.1%."), []);
});

test("a label before a list of figures is compared with their columns", () => {
	const columns = [["8.2%", ""], ["6.6%", " Adjusted*"], ["8.4%", ""], ["6.7%", " Adjusted*"], ["20.9%", ""], ["20.7%", " Adjusted*"]].map(([figure, end]) => ({ figure: figure!, heading: `52 Weeks${end}` }));
	assert.equal(swappedLabels("Comparable sales (52 weeks, adjusted ex-gas/FX): U.S. 8.2%, Total Company 8.4%; unadjusted U.S. 6.6% and digital 20.7%.", columns).length, 2);
	assert.deepEqual(swappedLabels("Comparable sales, unadjusted: U.S. 8.2%, total 8.4%; adjusted: U.S. 6.6%.", columns), []);
	assert.deepEqual(swappedLabels("Total unadjusted 8.4%, adjusted 6.6%; U.S. unadjusted 8.2%, adjusted 6.6%.", columns), []);
	assert.deepEqual(swappedLabels("Adjusted, sales grew 6.6%, less than the 8.4% headline.", columns), []);
	assert.deepEqual(swappedLabels("Adjusted EPS rose while sales grew 8.4%.", columns), []);
});

test("only filings that were not read are asked for", () => {
	assert.equal(filingsNotRead(["Bolt risks are a heading-level parse; the 10-K was not opened.", "MD&A not read.", "The 10-K shows 4%.", "The blog post was not opened.", "Costs not yet read in the lab notes."]).length, 2);
});

test("a prior year is not guessed from a table that lost its columns", () => {
	const flat = "as follows: 16 Weeks 16 Weeks 52 Weeks 52 Weeks Adjusted\\* Adjusted\\* U.S. 10.7% 7.2% 8.2% 6.6% Total 9.4% 6.7% 8.4% 6.6%";
	assert.equal(guessedYear("52-week: U.S. 8.2%; prior-year 52-week: U.S. 7.2%", flat, []), "prior-year");
	assert.equal(guessedYear("52-week: U.S. 8.2% (6.6% adjusted)", flat, []), undefined);
	assert.match(String(lostColumnsNote("52-week: U.S. 8.2% (6.6% adjusted)", flat, [])), /Exhibit 99\.1 sec\.gov/);
	assert.equal(lostColumnsNote("52-week: U.S. 8.2% (6.6% adjusted)", flat, [{ figure: "8.2%", heading: "52 Weeks" }]), undefined);
	assert.equal(guessedYear("Sales rose 8.2%, after 7.2% last year", "Sales rose 8.2%, compared with 7.2% last year", []), undefined);
	assert.equal(guessedYear("U.S. 8.2%, prior year 7.2%", flat, [{ figure: "7.2%", heading: "2025" }]), undefined);
});

test("the one said to be ahead has the higher rate", () => {
	assert.deepEqual(wrongDirections("Bolt outgrew Nut on net sales (+10.1% vs +4.7%) and on online sales (+20.9% vs roughly +24–27% in Q4), while Nut earns more."), ['"outgrew" with +20.9% vs roughly +24–27%']);
	assert.deepEqual(wrongDirections("Bolt outgrew Nut on net sales (+10.1% vs +4.7%), but Nut led online (+20.9% vs +24%)."), []);
	assert.deepEqual(wrongDirections("Bolt grew faster than Nut (8–10% vs 4.7%)."), []);
	assert.deepEqual(wrongDirections("Bolt outgrew Nut. Fees rose 11% vs 15.8%."), []);
});
