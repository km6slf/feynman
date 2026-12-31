import assert from "node:assert/strict";
import test from "node:test";

import { keepLessOnSmallModels } from "../src/pi/settings.js";

const models = { providers: { box: { models: [{ id: "small", contextWindow: 64_000 }, { id: "big", contextWindow: 200_000 }, { id: "unknown" }] } } };

test("a model with a small context window keeps less when it summarizes", () => {
	const settings: Record<string, unknown> = {};
	keepLessOnSmallModels(settings, models);
	assert.deepEqual(settings, { compaction: { modelOverrides: { "box/small": { keepRecentTokens: 6400 } } } });
	const again = structuredClone(settings);
	keepLessOnSmallModels(again, models);
	assert.deepEqual(again, settings);
});

test("the user's own values stay", () => {
	const own = { compaction: { keepRecentTokens: 9000 } }, one = { compaction: { modelOverrides: { "box/small": { keepRecentTokens: 1, reserveTokens: 2 } } } };
	for (const settings of [own, one] as Record<string, unknown>[]) {
		const before = structuredClone(settings);
		keepLessOnSmallModels(settings, models);
		assert.deepEqual(settings, before);
	}
	const none: Record<string, unknown> = {};
	keepLessOnSmallModels(none, { providers: {} });
	assert.deepEqual(none, {});
});
