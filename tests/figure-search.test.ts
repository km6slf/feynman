import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { describeDocument, figurePassages, figuresInstead, topicWords } from "../extensions/research-tools/figure-search.js";

const filler = "The company opened new buildings and hired more people in many regions. ".repeat(12);
const report = { url: "https://example.org/acme-10k", title: "Acme annual report", content: `For the fiscal year ended January 31, 2026. ${filler}Of Acme U.S.'s total net sales, approximately $99.6 billion and $79.3 billion related to eCommerce for fiscal 2026 and 2025, respectively. ${filler}Of Acme International's total net sales, approximately $35.8 billion and $29.5 billion related to eCommerce for fiscal 2026 and 2025, respectively. ${filler}Digitally-enabled sales grew 21% during 2026. ${filler}Our digital culture matters to us. ${filler}` };
const other = { url: "https://example.org/bolt", title: "Bolt release", content: `Bolt results for the year ended August 30, 2026. ${filler}Bolt e-commerce rose 20.9%.` };

test("every figure on a topic is found, whatever the source calls it", () => {
	const { passages, words, total } = figurePassages("e-commerce or digital sales growth", [report, other], "Acme Inc.");
	assert.deepEqual(words, ["commerce", "digital"]);
	const text = passages.map((item) => item.text).join("\n");
	for (const figure of ["$99.6 billion", "$35.8 billion", "21%"]) assert.ok(text.includes(figure), figure);
	assert.equal(total, 3, "a passage without a figure and the other company's document are left out");
	assert.match(passages[0]!.document, /Acme annual report, period ended January 31, 2026/);
});

test("the same table is shown once and the size is limited", () => {
	assert.equal(figurePassages("digital commerce", [report, { ...report, url: "https://example.org/copy" }]).total, 3);
	assert.equal(figurePassages("digital commerce", [report], "", 500).passages.length, 1);
	assert.deepEqual(figurePassages("net sales growth", [report]).passages, [], "no telling word");
});

test("a document without a period keeps its title or address", () => {
	assert.equal(describeDocument({ url: "https://example.org/x", content: "Nothing here." }), "https://example.org/x");
	assert.deepEqual(topicWords("Membership fees"), ["member", "fee"]);
});

test("a search without a match shows the figures near its words", () => {
	const cache = mkdtempSync(join(tmpdir(), "figures-"));
	writeFileSync(join(cache, "abc.json"), JSON.stringify({ urls: [report] }));
	const search = (findText: string, matchCount = 0) => figuresInstead({ toolName: "get_search_content", input: { responseId: "abc", findText }, details: { matchCount, url: report.url } }, cache);
	assert.match(search("eCommerce net sales")!, /\$99\.6 billion/);
	assert.deepEqual([search("eCommerce", 3), search("713"), search("penguins")], [undefined, undefined, undefined]);
});
