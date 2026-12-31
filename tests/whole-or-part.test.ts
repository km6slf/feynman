import assert from "node:assert/strict";
import test from "node:test";

import { cutOffName, onlineAgainstAll, partAsWhole, sourceOfGrowth } from "../extensions/research-tools/whole-or-part.js";

test("a name that was cut off before the quote is found", () => {
	assert.equal(cutOffName("Nut Club U.S. 2.9% 4.7% (1.9)% (1.5)%\n\nNut U.S. ", "comparable sales increased 4.3%"), "Nut U.S.");
	assert.equal(cutOffName("Fees rose.\n\nNut U.S. ", "Comparable sales increased 4.3%"), undefined);
	assert.equal(cutOffName("In fiscal 2026, our ", "comparable sales increased 4.3%"), undefined);
});

test("figures of one segment are not those of the whole company", () => {
	const facts = new Map([["Faaaaaa", { quote: "Nut U.S. comparable sales increased 4.3% and 4.8% in fiscal 2026 and 2025" }], ["Fbbbbbb", { quote: "Total net sales increased 4.3%" }]]);
	assert.equal(partAsWhole("Nut: consolidated comparable sales +4.3% [Faaaaaa].", ["Faaaaaa"], facts).length, 1);
	assert.deepEqual(partAsWhole("Nut U.S. comparable sales rose 4.3% [Faaaaaa]; no consolidated rate is given.", ["Faaaaaa"], facts), []);
	assert.deepEqual(partAsWhole("Nut: consolidated net sales +4.3% [Fbbbbbb].", ["Fbbbbbb"], facts), []);
});

test("where growth comes from needs figures", () => {
	assert.equal(sourceOfGrowth("Nut's comparable-sales growth is broad across segments; Bolt's is concentrated in digitally-enabled sales.").length, 2);
	assert.deepEqual(sourceOfGrowth("Growth is broad across regions (U.S. 8%, Canada 8%, other 10%)."), []);
	assert.deepEqual(sourceOfGrowth("Bolt's stores are concentrated in California."), []);
});

test("online sales are compared with online sales", () => {
	assert.equal(onlineAgainstAll("Bolt had faster growth than Nut (4.7%), and stronger digitally-enabled comparable-sales growth (+21% [Faaaaaa]) than Nut's consolidated comparable-sales growth (+4.3%), but a lower margin.").length, 1);
	assert.deepEqual(onlineAgainstAll("Nut had stronger eCommerce sales growth (24.4%) than Bolt's digitally-enabled sales growth (20.9%)."), []);
	assert.deepEqual(onlineAgainstAll("Bolt had higher comparable sales growth (8%) than Nut's U.S. comparable sales (4.3%)."), []);
});
