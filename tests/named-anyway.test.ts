import assert from "node:assert/strict";
import test from "node:test";

import { namedAnyway } from "../extensions/research-tools/named-anyway.js";

const filing = "Item 1A. The increased use of AI by attackers adds to our cybersecurity risks and threats. We sell many goods in our stores. A growing patchwork of AI laws may create obligations and liability for us. Our e-commerce sites are said to grow.";
const pages = [{ url: "https://bolt.example/10-k", content: filing }];

test("a search that found the subject does not support that the filing never names it", () => {
	const found = namedAnyway(['Item 1A does not name AI as a risk (not found; searched for "artificial intelligence" and "AI")'], pages);
	assert.deepEqual(found.map(({ term }) => term), ["AI", "AI"]);
	assert.match(found[0]!.passage, /cybersecurity risks and threats/);
});

test("nothing is shown without a hit, for one passing mention, or for amounts", () => {
	assert.deepEqual(namedAnyway(['It does not name tariffs as a risk (searched for "tariffs", "duties")'], pages), []);
	assert.deepEqual(namedAnyway(['It does not mention e-commerce risks (searched for "e-commerce", "C++ (web)")'], pages), []);
	assert.deepEqual(namedAnyway(['No fee figure is disclosed (searched for "AI", "fees")'], pages), []);
	assert.deepEqual(namedAnyway(['It lists no margin (searched for "operating income")'], [{ url: "x", content: "Our risks may lower operating income a lot. New laws may lower operating income too." }]), []);
});
