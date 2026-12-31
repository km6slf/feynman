import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { recordValue, stringValue } from "./science-database-utils.js";

const MARK = "// Researchers are spread over the models in FEYNMAN_RESEARCHER_MODELS.";

export const researcherModels = (env: NodeJS.ProcessEnv = process.env): string[] =>
	[...new Set((env.FEYNMAN_RESEARCHER_MODELS ?? "").split(",").map((model) => model.trim()).filter((model) => /^[\w.-]+\/[\w./:-]+$/.test(model)))];

/** Gives each researcher in a workflow script its own model, in turn. A model that the script names itself stays, and a missing key, which would stop the whole workflow, is filled in. */
export function spreadResearchers(script: string, models: string[]): string {
	if (models.length < 2 || script.includes(MARK) || !/\bruns\.all\s*\(/.test(script)) return script;
	return `${MARK}
let researcherCount = 0, unnamed = 0;
const allRuns = (items) => runs.all(items.map((item) => ({ ...item, key: item.key ?? "unnamed-" + ++unnamed, ...(item.agent === "researcher" && !item.model ? { model: ${JSON.stringify(models)}[researcherCount++ % ${models.length}] } : {}) })));
${script.replace(/\bruns\.all\s*\(/g, "allRuns(")}`;
}

/** Whether the server behind a model answers. A provider without an address in models.json, such as a subscription, counts as available. */
async function answers(model: string, agentDir: string): Promise<boolean> {
	let provider: Record<string, unknown> = {};
	try { provider = recordValue(recordValue(recordValue(JSON.parse(readFileSync(resolve(agentDir, "models.json"), "utf8"))).providers)[model.split("/")[0]!]); } catch { /* No custom providers. */ }
	const base = stringValue(provider.baseUrl);
	if (!base) return true;
	try {
		// A server that refuses the key is still there.
		return (await fetch(`${base.replace(/\/+$/, "")}/models`, { signal: AbortSignal.timeout(5000) })).status < 500;
	} catch {
		return false;
	}
}

/** Runs researchers side by side, each on its own model, when several models are set. Models that do not answer are left out. */
export function registerResearchModels(pi: ExtensionAPI, env: NodeJS.ProcessEnv = process.env): void {
	const all = researcherModels(env);
	if (env.PI_SUBAGENT_CHILD === "1" || all.length < 2) return;
	pi.on("tool_call", async (event, ctx) => {
		if (event.toolName !== "subagent_workflow") return;
		const input = event.input as { file?: unknown; cwd?: unknown; script?: unknown; options?: Record<string, unknown> };
		const file = typeof input.file === "string" ? resolve(typeof input.cwd === "string" ? input.cwd : ctx.cwd, input.file) : undefined;
		let script = "";
		try { script = file ? readFileSync(file, "utf8") : stringValue(input.script) ?? ""; } catch { return; }
		if (!/\bagent["']?\s*:\s*["']researcher["']/.test(script)) return;
		const up = await Promise.all(all.map((model) => answers(model, getAgentDir()))), models = all.filter((_, index) => up[index]);
		const spread = spreadResearchers(script, models);
		if (spread === script) return;
		if (file) writeFileSync(file, spread);
		else input.script = spread;
		// An agent on a local model tends to allow one run at a time, which leaves the other servers idle.
		input.options = { ...(typeof input.options === "object" ? input.options : {}), globalConcurrencyLimit: models.length };
	});
}
