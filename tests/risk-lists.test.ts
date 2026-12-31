import assert from "node:assert/strict";
import test from "node:test";

import { checkDraft } from "../extensions/research-tools/fact-ledger.js";
import { editingNotes, scopeWithoutFact } from "../extensions/research-tools/meaning.js";
import { risksLeftOut, thinRiskLists } from "../extensions/research-tools/risk-lists.js";

const before = "- **Bolt (FY2025 10-K, filed March 14, 2025):** competition [F1a2b3c]; suppliers; cyberattacks; litigation; foreign-exchange rates";
const report = (now: string) => `## Main risks\n${before}\n${now}\n## Caveats\n`;

test("a much shorter list of risks for the other year is questioned", () => {
	const [thin, ...rest] = thinRiskLists(report("- Bolt (FY2026 10-K): suppliers; stores"));
	assert.equal(rest.length, 0);
	assert.equal(thin!.line, 3);
	assert.match(thin!.conflict, /leave out competition, cyberattacks and information systems, currencies, litigation/);
});

test("similar lists, other companies and other sections are left alone", () => {
	assert.deepEqual(thinRiskLists(report("- Bolt (FY2026 10-K): competition; suppliers; data breaches; litigation")), []);
	assert.deepEqual(thinRiskLists(report("- Nut (FY2026 10-K): suppliers")), []);
	assert.deepEqual(thinRiskLists(report("- Bolt (FY2026 10-K): suppliers").replace("## Main risks", "## Sales")), []);
});

test("the other year's risks can stand at the end of the same line", () => {
	const both = (rest: string) => `## Risks\nBolt (FY2026 10-K, Item 1A): competition [F1a2b3c]; suppliers; cyberattacks; litigation. ${rest}`;
	assert.match(thinRiskLists(both("FY2025 10-K repeats omnichannel/technology-investment risk [Faaaaaa]."))[0]!.conflict, /leave out competition, cyberattacks/);
	for (const rest of ["FY2025 10-K adds pandemics [Faaaaaa].", "FY2025 10-K has the same headings [Faaaaaa].", "FY2025 10-K names competition, suppliers and cyberattacks [Faaaaaa]."]) assert.deepEqual(thinRiskLists(both(rest)), [], rest);
});

test("an instruction between agents is not report text", () => {
	assert.equal(editingNotes("The growth is not stated — do not extrapolate.").length, 1);
	assert.deepEqual(editingNotes("Readers should not extrapolate this trend."), []);
});

test("what a company's figure leaves out needs a fact", () => {
	assert.equal(scopeWithoutFact("Bolt's digitally-enabled metric includes travel; Nut's e-commerce excludes store pickup unless counted.").length, 1);
	assert.deepEqual(scopeWithoutFact("Bolt's e-commerce sales include store pickup [F1a2b3c]."), []);
	assert.deepEqual(scopeWithoutFact("The report includes both years."), []);
});

test("\"not reliably supported\" claims that something is missing", () => {
	for (const text of ["Bolt net income for both years was not reliably supported by saved facts.", "Bolt: operating income only reliably supported; net income not included to avoid unsupported figures."]) assert.equal(checkDraft(text, new Map()).problems.claimsOfAbsence.length, 1, text);
	assert.equal(checkDraft("Bolt is not fully dependent on one supplier.", new Map()).problems.claimsOfAbsence.length, 0);
});

test("risks that the notes name and the report does not are listed for each company", () => {
	const notes = [{ name: "x-research-bolt.md", text: "# Bolt\n## 6. Top risks\n1. competition\n2. cyberattacks\n### More\n3. labor costs\n4. suppliers\n## Sales\nlitigation" }, { name: "x-research-nut.md", text: "## Risks\ncompetition, inflation" }];
	const said = "## Sales\nBolt has suppliers.\n### Risks\nBolt (Item 1A): competition [F1a2b3c].\nNut: competition; inflation.\n## Caveats\nBolt: labor";
	assert.deepEqual(risksLeftOut(said, notes), [{ company: "bolt", leftOut: ["cyberattacks and information systems", "suppliers", "employees and wages"], notes: "x-research-bolt.md" }]);
	assert.deepEqual(risksLeftOut(said.replace("competition [F1a2b3c].", "competition; suppliers; data breaches."), notes), []);
	assert.deepEqual(risksLeftOut("## Sales\nBolt grew.", notes), []);
});
