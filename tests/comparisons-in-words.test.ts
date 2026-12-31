import assert from "node:assert/strict";
import test from "node:test";

import { fuelLeftOut, wrongDirections } from "../extensions/research-tools/meaning.js";

test("a smaller line has to be smaller than the amounts beside it", () => {
	assert.deepEqual(wrongDirections("Fees are central at Bolt (~$5.3B → ~$5.9B) and shown at Nut only as a smaller line (~$6.45B → ~$6.75B)."), ['"smaller" with 6.75 against 5.9']);
	assert.deepEqual(wrongDirections("Fees are central at Bolt (~$5.3B → ~$5.9B) and shown at Nut only as a smaller line (~$3.8B → ~$4.4B)."), []);
	assert.deepEqual(wrongDirections("Fees are 2% of Bolt's net sales ($5.9B), and at Nut they are a smaller share of $706.4B."), []);
});

test("a falling margin of the other side is not matched to a rise", () => {
	assert.deepEqual(wrongDirections("Bolt's margin rose slightly (3.77% → 3.85%), while Nut's stated margin compressed (4.4% → 4.2%)."), []);
	assert.equal(wrongDirections("Bolt's margin compressed (3.77% → 3.85%).").length, 1);
});

test("slower comparable sales have to say whether fuel is included", () => {
	const facts = new Map([["Faaaaaa", { claim: "Nut comparable sales rose 4.3%.", quote: "Comparable sales increased 4.3% and 4.8%, including fuel", source: "https://nut.example/10-k" }]]);
	assert.equal(fuelLeftOut("Comparable-sales momentum is fading at Nut (4.8% → 4.3%).", facts).length, 1);
	assert.deepEqual(fuelLeftOut("Comparable sales slowed at Nut with fuel (4.8% → 4.3%) and rose without it (4.5% → 4.6%).", facts), []);
	assert.deepEqual(fuelLeftOut("Comparable-sales momentum is fading at Nut (4.8% → 4.3%).", new Map()), []);
	assert.deepEqual(fuelLeftOut("Net sales growth slowed at Nut.", facts), []);
});
