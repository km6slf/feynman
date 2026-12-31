import assert from "node:assert/strict";
import test from "node:test";

import { quarterNotSaid } from "../extensions/research-tools/quarter-rates.js";

const facts = new Map([
	["Faaaaaa", { claim: "Nut Q4 FY2026 release: membership fees grew 15.1% globally", quote: "Membership fee revenue grew 15.1% globally" }],
	["Fbbbbbb", { claim: "Nut membership fees were $4.4 billion in FY2026", quote: "$4.4 billion and $3.8 billion for fiscal 2026 and 2025" }],
	["Fcccccc", { claim: "Bolt Q4 release: net sales for the year grew 10.1%", quote: "increased 10.1 % to $297.2 billion" }],
]);

test("the growth of a quarter is not shown as the growth of a year", () => {
	assert.equal(quarterNotSaid('| Nut | "membership fee revenue" $3.8B [Fbbbbbb] → $4.4B [Fbbbbbb] (+15.1% globally per release [Faaaaaa]) |', ["Fbbbbbb", "Faaaaaa"], facts).length, 1);
	assert.deepEqual(quarterNotSaid("Fees rose from $3.8B to $4.4B (+15.8%) [Fbbbbbb]; in Q4 they grew 15.1% [Faaaaaa].", ["Fbbbbbb", "Faaaaaa"], facts), []);
});

test("a yearly rate from a fourth-quarter release is fine", () => {
	assert.deepEqual(quarterNotSaid("Net sales rose from $269.9B to $297.2B (+10.1%) [Fcccccc].", ["Fcccccc"], facts), []);
	assert.deepEqual(quarterNotSaid("Net sales grew 10.1% [Fcccccc].", ["Fcccccc"], facts), []);
});
