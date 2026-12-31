import assert from "node:assert/strict";
import test from "node:test";

import { wrongDivisions } from "../extensions/research-tools/calculations.js";
import { fasterWithoutRates, growthOfAPart, salesOrRevenue } from "../extensions/research-tools/meaning.js";

test("the growth of one segment is not the growth of the whole company", () => {
	const source = "https://bolt.example/10-k", title = "Bolt Inc. annual report", facts = new Map([
		["Faaaaaa", { claim: "Bolt fee income rose 8.7%.", quote: "Fee and other income increased 8.7% and 13.3% for fiscal 2026 and 2025, respectively", source, title, context: "Nut Club sales rose. Fee and other income increased 8.7%" }],
		["Fbbbbbb", { claim: "Bolt fee income.", quote: "Fee and other income(1) 6,750 6,447 5,488", source, title }],
		["Fcccccc", { claim: "Bolt fee income rose 4.7%.", quote: "Fee and other income increased 4.7% for fiscal 2026", source, title }],
	]);
	assert.match(growthOfAPart("Bolt's fee income grew 8.7% [Faaaaaa].", facts)[0]!, /6,447 to 6,750\) give 4\.7%/);
	assert.deepEqual(growthOfAPart("Fee income of the Nut Club grew 8.7% [Faaaaaa].", facts), []);
	assert.deepEqual(growthOfAPart("Bolt's fee income grew 4.7% [Fcccccc].", facts), []);
	assert.deepEqual(growthOfAPart("Bolt's fee income grew [Faaaaaa].", facts), []);
});

test("a growth rate has to fit the two amounts beside it", () => {
	assert.equal(wrongDivisions("Income $6.750B (FY2025 $6.447B; +8.7% FY2026)").length, 1);
	assert.equal(wrongDivisions("Income was $6.750B in FY2026, up from $6.447B in FY2025 (+8.7%)").length, 1);
	assert.deepEqual(wrongDivisions("Income $6.750B (FY2025 $6.447B; +4.7%), sales $706.4B (+4.7%; FY2025 $674.5B +5.0%)"), []);
});

test("faster growth than the other side needs the rates of both", () => {
	assert.equal(fasterWithoutRates("Bolt's faster revenue and membership-fee growth vs Nut suggests stronger economics, but its margin (3.8% of revenue) is below Nut's (4.2%).").length, 1);
	assert.equal(fasterWithoutRates("Bolt has faster sales and fee growth than Nut (10% vs 5%).").length, 1);
	assert.deepEqual(fasterWithoutRates("Bolt has faster sales growth than Nut (10% vs 5%)."), []);
	assert.deepEqual(fasterWithoutRates("Growth was faster than expected."), []);
});

test("a rate belongs to its own bullet point", () => {
	const facts = new Map([["Faaaaaa", { claim: "Quarter.", quote: "Revenue of $180.6 billion, up 4.1% • Global eCommerce sales grew 16%", source: "https://nut.example/q4" }]]);
	assert.deepEqual(salesOrRevenue("Online net sales grew 16% [Faaaaaa].", facts), []);
	assert.equal(salesOrRevenue("Net sales grew 4.1% [Faaaaaa].", facts).length, 1);
});
