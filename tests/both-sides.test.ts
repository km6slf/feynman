import assert from "node:assert/strict";
import test from "node:test";

import { comparedWithoutBoth } from "../extensions/research-tools/both-sides.js";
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
