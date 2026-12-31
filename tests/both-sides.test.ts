import assert from "node:assert/strict";
import test from "node:test";

import { comparedWithoutBoth, oneSidedLead, ratesWithoutYears, steadierWithoutRates } from "../extensions/research-tools/both-sides.js";
import { wrongDivisions } from "../extensions/research-tools/calculations.js";
import { fuelLeftOut } from "../extensions/research-tools/meaning.js";

test("a comparison of shares or rates gives the figure of both sides", () => {
	assert.equal(comparedWithoutBoth("- Bolt grows faster (net sales +10.1% vs +4.7%) and has a larger digitally-enabled share (11% vs segment-level amounts that are a much smaller share of a far larger business).").length, 1);
	assert.deepEqual(comparedWithoutBoth("Nut has a larger online share (21.3%) than Bolt (11%)."), []);
	assert.deepEqual(comparedWithoutBoth("Fees ($4.4B) are a smaller share of revenue than Bolt's (2.0% vs 0.62%)."), []);
	assert.deepEqual(comparedWithoutBoth("Fees ($4.4B) are a much smaller share of revenue than Bolt's (our calculation: 5,907 ÷ 297,247 ≈ 2.0%; our calculation: 4,400 ÷ 706,413 ≈ 0.62%)."), []);
	assert.deepEqual(comparedWithoutBoth("Nut may face slower growth than its rivals."), []);
	assert.deepEqual(comparedWithoutBoth("Net sales are larger than Bolt's ($706B vs $297B)."), []);
});

test("a slowdown is not excused by the adjusted figures of the other company", () => {
	const facts = new Map([["Faaaaaa", { claim: "Nut comparable sales", quote: "Comparable sales with fuel 4.3% 4.8%", source: "https://nut.example/10-k" }]]);
	assert.equal(fuelLeftOut("Comparable-sales deceleration is more visible at Nut (4.8→4.3) than at Bolt (5.9→8.4 reported; adjusted 7.6→6.6).", facts).length, 1);
	assert.deepEqual(fuelLeftOut("Adjusted comparable sales slowed at Bolt (7.6% → 6.6%).", facts), []);
});

test("proof of faster growth needs the rate of the other side", () => {
	const nut = "; Nut looks like the larger business — net sales +4.7%, global eCommerce +24% in Q4, but slower stores";
	assert.match(oneSidedLead(`Bolt looks like the higher-growth, membership-driven company — net sales +10.1%, digitally-enabled comp +21%, membership fees +11% — but carries risk${nut}.`)[0]!, /membership fees/);
	assert.deepEqual(oneSidedLead(`Bolt looks like the higher-growth company — net sales +10.1%${nut}.`), []);
	assert.deepEqual(oneSidedLead("Bolt is the higher-growth company (net sales +10.1%)."), []);
});

test("a written-out growth formula is rounded, not cut", () => {
	assert.equal(wrongDivisions("Online sales: 99.6 ÷ 79.3 − 1 ≈ **+25.5%** [Faaaaaa]").length, 1);
	assert.deepEqual(wrongDivisions("Online sales: 99.6 ÷ 79.3 − 1 ≈ +25.6%; 15.0 ÷ 12.1 − 1 = 24.0%"), []);
});

test("two rates joined by then name their years", () => {
	assert.equal(ratesWithoutYears("Bolt grew faster in sales (+10.1% then +8.1%) than Nut (+4.7% then +5.0%).").length, 2);
	assert.deepEqual(ratesWithoutYears("Bolt grew +8.1% in FY2025, then +10.1% in FY2026."), []);
	assert.deepEqual(ratesWithoutYears("Bolt grew +8.1% then +10.1% (FY2025, FY2026)."), []);
});

test("steadier growth needs several years of both sides", () => {
	assert.equal(steadierWithoutRates("Bolt grew faster (+10.1%) while Nut delivered steadier e-commerce dollar growth across segments.").length, 1);
	assert.deepEqual(steadierWithoutRates("Nut had steadier growth (5.0% and 4.7%) than Bolt (8.1% and 10.1%)."), []);
});
