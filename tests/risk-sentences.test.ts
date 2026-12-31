import assert from "node:assert/strict";
import test from "node:test";

import { riskFactors, riskSentences } from "../extensions/research-tools/risk-sentences.js";

const filler = "Bolt sells screws in many shops and online, and it opens new shops each year.\n".repeat(80);
const report = `Item 1A. Risk Factors 12\nItem 1B. Unresolved Staff Comments 20\nItem 1. Business\nTariffs may adversely affect the business outside of the section.\nItem 1A. Risk Factors\n${filler}
If the supply of one kind of brass were disrupted for any reason, our shops could lose customers for a long time.
Risks associated with our suppliers could adversely affect our financial performance.
We compete with other sellers of screws in every market where we have shops.
Strong competition could adversely affect our results of operations.
Item 1B. Unresolved Staff Comments\nNone.\nA pandemic could adversely affect our results of operations, said an analyst.`;

test("the risk factors are the section, not its line in the contents", () => {
	assert.match(riskFactors(report), /suppliers/);
	assert.doesNotMatch(riskFactors(report), /outside of the section|said an analyst/);
});

test("each risk subject gets one sentence, a heading before an example", () => {
	assert.deepEqual(riskSentences({ url: "https://sec.example/bolt", content: report }).map(({ subject, sentence }) => [subject, sentence]), [
		["competition", "Strong competition could adversely affect our results of operations."],
		["suppliers", "Risks associated with our suppliers could adversely affect our financial performance."],
	]);
	assert.deepEqual(riskSentences({ url: "https://bolt.example", content: "Tariffs could adversely affect our results of operations in the next year." }), []);
});
