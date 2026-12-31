import assert from "node:assert/strict";
import test from "node:test";

import { recommend, takeRecommended } from "../extensions/research-tools/recommended.js";

test("an address from a hint passes the limit once, and only by itself", () => {
	recommend(["https://arxiv.org/abs/2601.00042"]);
	assert.equal(takeRecommended({ urls: ["https://arxiv.org/abs/2601.00042", "https://x.example/"] }), false);
	assert.equal(takeRecommended({ query: "bolts" }), false);
	assert.equal(takeRecommended({ url: "http://www.arxiv.org/abs/2601.00042/" }), true);
	assert.equal(takeRecommended({ url: "https://arxiv.org/abs/2601.00042" }), false);
});
