import assert from "node:assert/strict";
import test from "node:test";

import { wrongDivisions } from "../extensions/research-tools/calculations.js";
import { foreignInList } from "../extensions/research-tools/list-subjects.js";
import { decliningButPositive, editingNotes, mixedShareFacts, risksNotNamed, serviceNotInFact } from "../extensions/research-tools/meaning.js";

const facts = new Map<string, { source: string; title?: string }>([["Faaaaaa", { source: "https://sec.example/1", title: "Bolt Annual Report" }], ["Fbbbbbb", { source: "https://sec.example/2", title: "Nut Annual Report" }]]);

test("a list under one company does not cite the report of another", () => {
	const list = (line: string) => `Bolt grew.\n## Risks\nNut (FY2026 10-K Item 1A) [Fbbbbbb]:\n1. Tariffs [Fbbbbbb].\n${line}\n\n## Sales\nFuel costs rose [Faaaaaa].`;
	assert.deepEqual(foreignInList(list("Other themes: fuel costs [Faaaaaa]."), facts).map(({ line, ids, names }) => [line, ids, names]), [[5, ["Faaaaaa"], ["nut"]]]);
	assert.deepEqual(foreignInList(list("Other themes: fuel costs [Fbbbbbb]."), facts), []);
	assert.deepEqual(foreignInList("Bolt has risks.\n1. Fuel [Fbbbbbb].", facts), []);
	// Another heading style ends the list, and a source without a name proves nothing.
	assert.deepEqual(foreignInList("Nut (FY2026 10-K):\n1. Tariffs [Fbbbbbb].\nBolt — its risks\n1. Fuel [Faaaaaa].", facts), []);
	assert.deepEqual(foreignInList(list("Other themes: fuel [Fcccccc]."), new Map([...facts, ["Fcccccc", { source: "https://sec.example/3" }]])), []);
});

test("a formula has one result", () => {
	assert.match(wrongDivisions("35.8 ÷ 29.5 − 1 ≈ 21.0%")[0]!, /21\.36%/);
	assert.deepEqual(wrongDivisions("35.8 ÷ 29.5 − 1 ≈ 21.4%; 4.4 ÷ 3.8 − 1 ≈ 16%; $5.907B, up 11.0% from $5.323B"), []);
});

test("declining sales need a rate below zero", () => {
	assert.equal(decliningButPositive("It has declining Nut Club comparable sales (+2.9%, FY2026 [Faaaaaa]).").length, 1);
	for (const text of ["It has declining comparable sales (−2.9%).", "Declining comparable sales could hurt margins.", "Growth of comparable sales slowed to 2.9%."]) assert.deepEqual(decliningButPositive(text), [], text);
});

test("a service gets a figure only from a fact that names it", () => {
	const quote = "Membership fee revenue was $4.4 billion";
	assert.equal(serviceNotInFact("Membership fee revenue (Nut+) was $4.4B [Fbbbbbb].", [quote]).length, 1);
	assert.deepEqual(serviceNotInFact("Membership fee revenue (Nut+) was $4.4B [Fbbbbbb].", [`${quote} for Nut+`]), []);
	assert.deepEqual(serviceNotInFact("Nut+ is popular [Fbbbbbb].", [quote]), []);
});

test("shares of two measures are not one that grew", () => {
	const quotes = ["Digitally-enabled sales were 11% of total net sales", "e-commerce was approximately 7% of total net sales"];
	assert.equal(mixedShareFacts("The 10-K gives ~7% → 11% of net sales [Faaaaaa] [Fbbbbbb].", quotes).length, 1);
	assert.deepEqual(mixedShareFacts("Digital sales went from 10% to 11% of net sales.", [quotes[0]!, "digitally-enabled sales were 10%"]), []);
});

test("the risks of the other year have to be named", () => {
	assert.equal(risksNotNamed("Bolt (FY2026 10-K Item 1A; FY2025 largely parallel) [Faaaaaa]:").length, 1);
	assert.equal(risksNotNamed("Risks: tariffs [Faaaaaa]. FY2025 carries the same four categories (Strategic, Operational).").length, 1);
	assert.deepEqual(risksNotNamed("FY2025 sales were largely similar."), []);
});

test("the ledger and the notes are not known to the reader", () => {
	for (const text of ["Sales rose 6% [research note].", "Online sales [Faaaaaa, auto-saved strategic risk] matter.", "The figure was reported in the research notes but is not in the fact ledger.", "Figures are noted in the research file."]) assert.ok(editingNotes(text).length, text);
	for (const text of ["Bolt invests in research and files patents.", "The company files its ledger with the court."]) assert.deepEqual(editingNotes(text), [], text);
});

test("one growth rate of e-commerce and one of digital sales are not a trend", () => {
	const quotes = ["Total Company 5.9% 7.6% E-commerce 15.6% 16.1%", "Total Company 8.4% 6.6% Digitally-Enabled 20.9% 20.7%"];
	assert.equal(mixedShareFacts("- Costco e-commerce/digitally-enabled comp sales accelerated (15.6% → 20.9%) [Faaaaaa, Fbbbbbb]", quotes).length, 1);
	assert.equal(mixedShareFacts("E-commerce comparable sales growth rose from 15.6% to 20.9%.", quotes).length, 1);
	assert.deepEqual(mixedShareFacts("Total comparable sales growth rose from 5.9% to 8.4%.", quotes), []);
	assert.deepEqual(mixedShareFacts("Digitally-enabled comparable sales growth was 20.9% vs. 20.7% adjusted.", quotes), []);
});
