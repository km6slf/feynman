import assert from "node:assert/strict";
import test from "node:test";

import { statedPart } from "../extensions/research-tools/stated-part.js";

const without = (...figures: string[]) => (text: string) => !figures.some((figure) => text.includes(figure));

test("the part of a claim that the quote states is kept", () => {
	assert.deepEqual(statedPart("FY2026 income was $29,825M (up 1.6%); FY2025 income was $29,348M (up 8.6%).", without("8.6%")), { claim: "FY2026 income was $29,825M (up 1.6%); FY2025 income was $29,348M.", leftOut: ["up 8.6%"] });
	assert.deepEqual(statedPart("Bolt's sales were $5 billion in 2026; sales abroad were $2 billion.", without("$2 billion")), { claim: "Bolt's sales were $5 billion in 2026.", leftOut: ["sales abroad were $2 billion"] });
	assert.deepEqual(statedPart("Sales were $5.2 billion. Margin was 4%.", without("4%"))?.claim, "Sales were $5.2 billion.");
});

test("nothing is left out when that could change the meaning", () => {
	assert.equal(statedPart("Sales were $5 billion, up 8%.", without("8%")), undefined, "one clause");
	assert.equal(statedPart("Bolt's sales were $5 billion; income was $1 billion.", without("$5 billion")), undefined, "the first clause names the subject");
	assert.equal(statedPart("Income was $5 billion (adjusted, up 8%).", without("8%")), undefined, "adjusted is a different measure");
	assert.equal(statedPart("Sales grew in FY2026 (up 8%).", without("8%")), undefined, "no figure is left");
});
