import assert from "node:assert/strict";
import test from "node:test";

import { otherCompany } from "../extensions/research-tools/other-company.js";

const from = (number: string, title: string) => ({ source: `https://www.sec.gov/Archives/edgar/data/${number}/x.htm`, title });
const facts = new Map([
	["Faaaaaa", from("1", "Bolt Wholesale Corporation Annual Report")], ["Fbbbbbb", from("2", "Nut Inc. Annual Report")],
	["Fcccccc", from("2", "NUT Q4 results")], ["Fdddddd", { source: "https://news.example/a", title: "News" }],
]);
const lines = (text: string) => otherCompany(text, facts).map(({ line, about, of, ids }) => [line, about, of, ...ids]);

test("notes about one company do not use facts of another", () => {
	assert.deepEqual(lines("# Nut (NT) notes\n\n## Sales\n- Nut stores: +4.3% [Fbbbbbb]\n- Digital sales rose 21% [Faaaaaa]\n- Market view [Fdddddd]"), [[5, "nut", "bolt", "Faaaaaa"]]);
	assert.deepEqual(lines("# Bolt notes\n- Competitors include Nut [Faaaaaa]\n- Strong rivals [Faaaaaa]"), []);
});

test("a report about both is checked by passage, cell and heading", () => {
	assert.deepEqual(lines("# Bolt vs Nut\n- Revenue: Bolt $303B [Faaaaaa]; Nut $713B [Faaaaaa, Fbbbbbb]"), [[2, "nut", "bolt", "Faaaaaa"]]);
	assert.deepEqual(lines("# Bolt vs Nut\n| Item | Bolt | Nut |\n|---|---|---|\n| Sales | 1 [Faaaaaa] | 2 [Fbbbbbb] |\n| Fees | 1 [Faaaaaa] | 2 [Faaaaaa] |"), [[5, "nut", "bolt", "Faaaaaa"]]);
	assert.deepEqual(lines("# Bolt vs Nut\n### Nut\n- Tariffs [Faaaaaa]\n### Bolt\n- Tariffs [Faaaaaa]\n## Both\n- Both disclose tariffs [Faaaaaa, Fbbbbbb]\n- Margin lower than Nut's [Faaaaaa]"), [[3, "nut", "bolt", "Faaaaaa"]]);
});
