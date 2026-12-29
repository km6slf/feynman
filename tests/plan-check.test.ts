import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { periodsAsked, planProblems, registerPlanCheck, unfinished, withQuestion } from "../extensions/research-tools/plan-check.js";

const QUESTION = "Compare Acme and Bolt using their two most recent full fiscal years: revenue and membership fees.";

test("the number of periods is read from the question", () => {
	const counts = [QUESTION, "revenue over the last 3 years", "the past five fiscal quarters", "scaling laws since 2020", "two companies in recent years"].map((text) => periodsAsked(text)?.count);
	assert.deepEqual(counts, [2, 3, 5, undefined, undefined]);
});

test("a brief that drops a period or guesses an absence is reported", () => {
	assert.match(planProblems(QUESTION, "1. FY2026 revenue\n2. FY2026 fees").join("\n"), /two most recent full fiscal years, but this file names only FY2026/);
	assert.match(planProblems(QUESTION, "1. FY2026 revenue\n7. Also FY2025 figures if easily available.").join("\n"), /not optional: "7\. Also FY2025/);
	assert.match(planProblems(QUESTION, "FY2026 and FY2025 revenue\nBolt does NOT charge membership fees.").join("\n"), /before the research: "Bolt does NOT/);
	assert.match(planProblems(QUESTION, "Revenue for each company in its most recent full fiscal year.\nFY2026, FY2027").join("\n"), /but this asks for one/);
	assert.deepEqual(planProblems(QUESTION, "FY2026 and FY2025. Do NOT use third-party estimates."), []);
	assert.deepEqual(planProblems(QUESTION, "FY2026 and FY2025 revenue, by segment if available\nWhich membership fees does Bolt report?"), []);
	assert.deepEqual(planProblems("How do solar cells age?", "1. Which studies measured ageing after 2020, if available?"), []);
});

test("briefs get the exact question once, and plans of earlier runs stay as they are", async () => {
	const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
	const pi = { on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) => handlers.set(name, handler) } as never;
	registerPlanCheck(pi, { PI_SUBAGENT_CHILD: "1" });
	assert.equal(handlers.size, 0);
	registerPlanCheck(pi, {});
	const cwd = mkdtempSync(join(tmpdir(), "plan-")), dir = join(cwd, "outputs", ".plans");
	mkdirSync(dir, { recursive: true });
	const old = join(dir, "old-T1.md"), brief = join(dir, "deal-T1.md");
	writeFileSync(old, "Old brief");
	utimesSync(old, 1000, 1000);
	const written = () => handlers.get("tool_result")!({ toolName: "write", content: [] }, { cwd }) as Promise<{ content: { text: string }[] } | undefined>;
	writeFileSync(brief, "FY2026 revenue");
	assert.equal(await written(), undefined);
	handlers.get("input")!({ text: `/deepresearch ${QUESTION}` }, {});
	handlers.get("input")!({ text: "yes" }, {});
	assert.match((await written())!.content[0]!.text, /Correct outputs\/\.plans\/deal-T1\.md/);
	assert.equal(readFileSync(brief, "utf8"), withQuestion(QUESTION, "FY2026 revenue"));
	assert.equal(await written(), undefined);
	assert.equal(withQuestion(QUESTION, readFileSync(brief, "utf8")), readFileSync(brief, "utf8"));
	assert.equal(readFileSync(old, "utf8"), "Old brief");
	const plan = join(dir, "deal.md");
	writeFileSync(plan, "FY2026 and FY2025 revenue");
	assert.equal(await written(), undefined);
	assert.match(readFileSync(plan, "utf8"), new RegExp(`${QUESTION.replace(/[.]/g, "\\.")}\\n\\nThe report must cover every item`));
	mkdirSync(join(cwd, "outputs", ".drafts"));
	writeFileSync(join(cwd, "outputs", ".drafts", "deal-draft.md"), "- FY2025 fees: not extracted (only FY2026)");
	assert.match((await written())!.content[0]!.text, /not looked up:\n- - FY2025 fees[\s\S]*Compare Acme/);
	assert.equal(await written(), undefined);
	assert.deepEqual(unfinished("## Gaps / not captured\nRisks [read, not saved]\nFees not captured (not found; searched for \"fee\", \"dues\")"), []);
});
