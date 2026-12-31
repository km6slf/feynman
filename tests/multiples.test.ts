import assert from "node:assert/strict";
import test from "node:test";

import { checkDraft, type Fact } from "../extensions/research-tools/fact-ledger.js";
import { claimAgainstItsFigures, editingNotes, leadWithoutRates, wrongMultiples } from "../extensions/research-tools/meaning.js";

test("more than doubled has to be more than twice as much", () => {
	assert.match(wrongMultiples("Bolt's growth more than doubled Nut's (8.4% reported vs 4.3–4.6%).")[0]!, /1\.95 times/);
	assert.deepEqual(wrongMultiples("Bolt grew more than twice as fast (10.1% vs 4.7%)."), []);
	assert.deepEqual(wrongMultiples("Bolt grew over 2× as fast as Nut."), []);
	assert.equal(wrongMultiples("Bolt grew more than three times as fast (10.1% vs 4.7%).").length, 1);
});

test("steeper growth needs the rate of both sides", () => {
	assert.equal(leadWithoutRates("Nut's base is far larger; Bolt's online *growth* (~21%) is steeper.").length, 1);
	assert.equal(leadWithoutRates("Nut's online growth is faster.").length, 1);
	assert.deepEqual(leadWithoutRates("Nut's online growth (24.4%) is steeper than Bolt's (20.9%)."), []);
	assert.deepEqual(leadWithoutRates("Bolt's margin is higher."), []);
});

test("a reminder to save a figure is not report text", () => {
	assert.equal(editingNotes("Net sales were $5M (+5%) [TO BE SAVED] vs $4M.").length, 1);
	assert.equal(editingNotes("It is paid [TO BE SAVED — F8b4afb states the accrual].").length, 1);
	assert.deepEqual(editingNotes("The stores (to be opened in 2027) are large."), []);
});

test("right results are not reported as unsupported", () => {
	const fact = (id: string, claim: string, quote = claim, scale?: string) => [id, { id, claim, quote, source: "https://bolt.example/10-k", title: "Report", kind: "official filing", ...(scale ? { scale } : {}) } as Fact] as const;
	const facts = new Map([
		fact("Faaaaa1", "Bolt's net sales grew 10.1% to $297.2 billion"), fact("Faaaaa2", "Nut's net sales grew 4.7% to $706.4 billion"),
		fact("Faaaaa3", "Net sales were $269,912 million", "Net sales $ 269,912 Membership fees 5,323 Total revenue 275,235", "m"), fact("Faaaaa4", "Operating income was $10,383 million", "Operating income 10,383", "m"),
		fact("Faaaaa5", "The gross margin was 11.09%, against 11.12% a year before"), fact("Faaaaa6", "Fees were $4.4 billion, from $3.8 billion"),
	]);
	const open = (text: string) => { const { problems } = checkDraft(text, facts, new Set()); return problems.calculationsNotReproduced.length + problems.wrongCalculations.length + problems.figuresNotInFact.length; };
	assert.equal(open("Bolt grew 2.1× as fast (our calculation from [Faaaaa1], [Faaaaa2]: 10.1 ÷ 4.7)."), 0);
	assert.equal(open("Bolt grew 2.6× as fast (our calculation from [Faaaaa1], [Faaaaa2]: 10.1 ÷ 4.7)."), 1);
	assert.equal(open("The margin was 3.77% (our calculation from [Faaaaa3], [Faaaaa4]: 10,383 ÷ 275,235)."), 0, "the revenue stands only in the quote");
	assert.equal(open("The margin was 3.97% (our calculation from [Faaaaa3], [Faaaaa4]: 10,383 ÷ 275,235)."), 1);
	assert.equal(open("The gross margin was 11.09%, down 3 bps [Faaaaa5]."), 0);
	assert.equal(open("The gross margin was 11.09%, down 5 bps [Faaaaa5]."), 1);
	assert.equal(open("Fees grew 15.8% (our calculation from [Faaaaa6]: 4.4 ÷ 3.8 − 1).\n\nThe growth of 15.8% is high [Faaaaa6]."), 0, "a repeated result");
	assert.equal(open("The growth of 15.8% is high [Faaaaa6]."), 1);
});

test("faster and slower have to agree with the rates beside them", () => {
	const wrong = "Bolt's digital business grew much faster (comp +21%, 11% of net sales) than Nut's consolidated e-commerce (~+24% computed, ~21% of net sales).";
	assert.match(claimAgainstItsFigures(wrong)[0]!, /"faster" stands beside 21% and 24%/);
	assert.deepEqual(claimAgainstItsFigures(wrong.replace("faster", "slower")), []);
	assert.deepEqual(claimAgainstItsFigures("Nut grew faster (24.4%) than Bolt (20.9%)."), []);
	assert.equal(claimAgainstItsFigures("Nut grew more slowly (24.4%) than Bolt (20.9%).").length, 1);
	for (const text of ["Bolt grew faster than Nut.", "Nut grew faster than Bolt (21%), at 24%.", "Nut offers faster online growth (24.4% vs 20.9%).", "Bolt grew faster (10.1%) than Nut (net sales; 4.7%).", "Bolt grew faster — +10.1% in FY2026 — on smaller scale (Bolt $297.2B vs Nut $706.4B, with +15.5% in fees)."]) assert.deepEqual(claimAgainstItsFigures(text), [], text);
	const worked = "Bolt's digital business grew much faster (comp +21% [Faaaaaa], 11% of net sales [Fbbbbbb]) than Nut's e-commerce (our calc from [Fcccccc], [Fdddddd]: (99.6+35.8+15.0) ÷ (79.3+29.5+12.1) − 1 ≈ +24.4%; ≈ 21.3% of net sales).";
	assert.match(claimAgainstItsFigures(worked)[0]!, /21% and 24\.4%/);
	assert.match(claimAgainstItsFigures("Bolt has faster e-commerce acceleration ( digitally-enabled comp +21% [Faaaaaa] vs Nut's e-commerce ≈ +24.4%, our calc).")[0]!, /21% and 24\.4%/);
	assert.deepEqual(claimAgainstItsFigures("Nut has faster membership-fee-revenue growth (≈ +15.8% vs Bolt ≈ +11.0%)."), []);
});

test("much higher margins need more than a small difference", () => {
	const text = "Bolt has steady operating margins (~3.9%), while Nut has much higher operating margins (~4.2%).";
	assert.match(claimAgainstItsFigures(text)[0]!, /difference of 0\.3 percentage points/);
	assert.deepEqual(claimAgainstItsFigures(text.replace("4.2", "8.4")), []);
	assert.deepEqual(claimAgainstItsFigures(text.replace("much", "slightly")), []);
});

test("\"our calc\" is read as a calculation", () => {
	const fact = (id: string, quote: string): [string, Fact] => [id, { id, claim: quote, quote, source: "https://bolt.example/10-k", read_as: "page", context: "", text_sha256: "", checked_at: "" } as Fact];
	const facts = new Map([fact("Faaaaaa", "Fees were $5,907 million, compared to $5,323 million")]);
	const problems = (text: string) => Object.values(checkDraft(text, facts).problems).flat().length;
	assert.equal(problems("Fees were $5,907 million (our calc: 5,907 ÷ 5,323 − 1 = +11.0%) [Faaaaaa]."), 0);
	assert.notEqual(problems("Fees were $5,907 million (our calc: 5,907 ÷ 5,323 − 1 = +14.0%) [Faaaaaa]."), 0);
});

test("a placeholder for a fact is an editing note", () => {
	for (const text of ["Brand quality is essential [pending fact].", "Pandemics are named [pending fact or removal].", "Nut grew 4.7% [passage].", "No counts are disclosed (searched for \"member\" — pending)."]) assert.equal(editingNotes(text).length, 1, text);
	assert.deepEqual(editingNotes("Litigation is pending in two courts."), []);
});
