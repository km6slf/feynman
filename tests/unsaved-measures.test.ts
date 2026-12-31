import assert from "node:assert/strict";
import test from "node:test";

import { type Fact, hasFigures } from "../extensions/research-tools/fact-ledger.js";
import { proseOf, unsavedMeasures } from "../extensions/research-tools/unsaved-measures.js";

const fees = "Membership fee revenue was $4.4 billion, $3.8 billion and $3.1 billion for fiscal 2026, 2025 and 2024, respectively";
const online = "Of Bolt's total net sales, approximately $99.6 billion and $79.3 billion related to eCommerce for fiscal 2026 and 2025, respectively";

test("a sentence is taken without the table before it, and a table is not taken", () => {
	assert.equal(proseOf(fees), fees);
	assert.equal(proseOf(`Other 12,886 10,399 8,724 Total $ 482,975 $ 462,415 $ 441,817 ${online}`), online);
	for (const text of ["Net sales 2026 2025 2024 $ 297,247 $ 269,912 $ 249,625 Membership fees 5,907 5,323 4,828", "Our members may use e-commerce sites", "Fees rose 5% on the site of the shop", "As a result of the factors discussed above, segment operating income increased 5% for fiscal 2026"]) assert.equal(proseOf(text), undefined, text);
});

test("figures for the question that nobody saved are found", () => {
	const content = `Bolt annual report. ${"Words about the shops. ".repeat(3000)}${fees}. ${"More words. ".repeat(50)}Total $ 482,975 $ 462,415 ${online}. ${"More words. ".repeat(50)}`;
	const question = "Compare Bolt and Nut: e-commerce growth and membership fee income.", pages = [{ url: "https://bolt.example/10-k", content }];
	assert.deepEqual(unsavedMeasures(question, pages, () => false).map(({ sentence }) => sentence).sort(), [fees, online].sort());
	assert.deepEqual(unsavedMeasures(question, pages, (text) => text === fees).map(({ sentence }) => sentence), [online]);
	assert.deepEqual(unsavedMeasures(question, [{ url: "https://bolt.example/news", content: fees }], () => false), [], "a short page was read whole");
});

test("figures count as saved only when one fact has them all", () => {
	const fact = (id: string, claim: string) => [id, { id, claim, quote: claim, source: "https://bolt.example/10-k" } as Fact] as const;
	const other = [fact("F1", "Advertising grew to $4.4 billion"), fact("F2", "Costs were $3.8 billion"), fact("F3", "Debt was $3.1 billion")];
	assert.equal(hasFigures(new Map(other), fees), false);
	assert.equal(hasFigures(new Map([...other, fact("F4", fees)]), fees), true);
});
