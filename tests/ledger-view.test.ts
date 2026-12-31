import assert from "node:assert/strict";
import test from "node:test";

import { shortLedger } from "../extensions/research-tools/ledger-view.js";

const fact = { id: "F1a2b3c", claim: "Sales were $15,817", quote: "Sales $ 15,817 $ 13,335", source: "https://bolt.example/10-k", title: "Bolt 10-K", scale: "m", read_as: "page", context: "long text ".repeat(50), text_sha256: "abc", checked_at: "2026-12-31" };

test("a printed ledger is shown short, with everything that an agent needs", () => {
	const shown = shortLedger(`12:${JSON.stringify(fact)}\n---\n${JSON.stringify({ ...fact, quote: fact.claim, scale: undefined })}`)!;
	assert.match(shown, /2 facts/);
	assert.match(shown, /^12:\[F1a2b3c\] Sales were \$15,817 \| quote: Sales \$ 15,817 \$ 13,335 \| Bolt 10-K: https:\/\/bolt\.example\/10-k \| amounts without a unit are in millions$/m);
	assert.match(shown, /^\[F1a2b3c\] Sales were \$15,817 \| Bolt 10-K: https:\/\/bolt\.example\/10-k$/m);
	assert.doesNotMatch(shown, /long text|checked_at/);
});

test("other output and lines that were cut off stay as they are", () => {
	assert.equal(shortLedger("nothing to see"), undefined);
	assert.equal(shortLedger(JSON.stringify(fact).slice(0, 700)), undefined);
	assert.equal(shortLedger('{"text_sha256": "x"}'), undefined);
});
