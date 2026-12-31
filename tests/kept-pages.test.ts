import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { keepPages, readingRecord, storedPageIds, storedPages } from "../extensions/research-tools/page-search.js";

test("an opened page stays readable after the package deleted it", () => {
	const root = mkdtempSync(join(tmpdir(), "kept-")), cache = join(root, "web-search-cache"), page = { url: "https://example.org/10-k", title: "10-K", content: "Fees were $4.4 billion." };
	mkdirSync(cache);
	writeFileSync(join(cache, "abc.json"), JSON.stringify({ urls: [page] }));
	keepPages(cache);
	rmSync(join(cache, "abc.json"));
	assert.deepEqual([storedPageIds(cache), storedPages("abc", cache)], [["abc"], [page]]);
	assert.match(readingRecord(cache, join(root, "none")), /4\.4 billion/);
	const old = new Date(Date.now() - 2 * 86_400_000);
	utimesSync(join(root, "opened-pages", "abc.json"), old, old);
	keepPages(cache);
	assert.deepEqual([storedPageIds(cache), storedPages("abc", cache)], [[], []]);
});
