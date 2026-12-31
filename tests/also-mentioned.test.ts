import assert from "node:assert/strict";
import test from "node:test";

import { withoutCited } from "../extensions/research-tools/also-mentioned.js";

const keyOf = (url: string) => url.replace(/\/$/, "");
const cited = [{ key: "https://a.example/bolts", title: "Counting Bolts in Very Large Shops" }, { key: "https://n.example/2", title: "Nuts" }];
const line = "No finding in this report relies on a checked quote from these sources.";

test("cited sources leave Also mentioned, and their other address is kept", () => {
	const { body, otherAddresses } = withoutCited(`Text.\n\n## Also mentioned\n\n${line}\n- Counting Bolts — https://a.example/bolts/\n- Doe 2026 — Counting Bolts in Very Large Shops — https://journal.example/7\n- Nuts, first — https://n.example/1 ; Nuts, second — https://n.example/2\n- Whales — https://w.example/`, cited, keyOf);
	assert.equal(body, `Text.\n\n## Also mentioned\n\n${line}\n- Nuts, first — https://n.example/1\n- Whales — https://w.example/`);
	assert.deepEqual([...otherAddresses], [["https://a.example/bolts", ["https://journal.example/7"]]]);
});

test("a section of cited sources only disappears, and a report without one stays as it is", () => {
	assert.equal(withoutCited(`Text.\n\n## Also mentioned\n\n${line}\n- Counting Bolts — https://a.example/bolts`, cited, keyOf).body, "Text.");
	assert.equal(withoutCited("Text https://a.example/bolts.", cited, keyOf).body, "Text https://a.example/bolts.");
});
