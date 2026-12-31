import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { registerResearchModels, researcherModels, spreadResearchers } from "../extensions/research-tools/research-models.js";

const script = `return await runs.all([
  { key: "a", agent: "researcher", task: "Read T1 (see [notes]) and write a.md." },
  { key: "b", agent: "researcher", task: "Read T2." },
  { key: "c", agent: "researcher", task: "Read T3.", model: "x/own" },
  { key: "d", agent: "writer", task: "Write." },
]);
`;
const run = async (text: string) => {
	let got: { key: string; model?: string }[] = [];
	const AsyncFunction = (async () => {}).constructor as new (...args: string[]) => (runs: unknown) => Promise<unknown>;
	await new AsyncFunction("runs", text)({ all: async (items: typeof got) => (got = items) });
	return got.map(({ key, model }) => [key, model]);
};

test("researchers get the models in turn", async () => {
	assert.deepEqual(await run(spreadResearchers(script, ["p/one", "q/two"])), [["a", "p/one"], ["b", "q/two"], ["c", "x/own"], ["d", undefined]]);
	assert.deepEqual(await run(spreadResearchers('const r = await runs.all([{ key: "a", agent: "researcher", task: "x" }]); return r;', ["p/one", "q/two"])), [["a", "p/one"]]);
	assert.deepEqual(await run(spreadResearchers('return await runs.all([{ agent: "researcher", task: "x" }, { agent: "researcher", task: "y" }]);', ["p/one", "q/two"])), [["unnamed-1", "p/one"], ["unnamed-2", "q/two"]]);
	assert.equal(spreadResearchers(script, ["p/one"]), script);
	const once = spreadResearchers(script, ["p/one", "q/two"]);
	assert.equal(spreadResearchers(once, ["p/one", "q/two"]), once);
	assert.deepEqual(researcherModels({ FEYNMAN_RESEARCHER_MODELS: " p/one, q/two,p/one,bad" }), ["p/one", "q/two"]);
});

test("the workflow file is changed before it runs, and one at a time becomes side by side", async () => {
	const cwd = mkdtempSync(join(tmpdir(), "spread-")), handlers: ((event: unknown, ctx: unknown) => Promise<void>)[] = [];
	const pi = { on: (_name: string, handler: (event: unknown, ctx: unknown) => Promise<void>) => handlers.push(handler) };
	registerResearchModels(pi as never, { FEYNMAN_RESEARCHER_MODELS: "nobody/one,nobody/two" });
	writeFileSync(join(cwd, "w.js"), script);
	const input = { file: "./w.js", options: { globalConcurrencyLimit: 1 } };
	await handlers[0]!({ toolName: "subagent_workflow", input }, { cwd });
	assert.equal(input.options.globalConcurrencyLimit, 2);
	assert.match(readFileSync(join(cwd, "w.js"), "utf8"), /nobody\/two/);
	registerResearchModels(pi as never, {});
	assert.equal(handlers.length, 1, "nothing changes without the setting");
});
