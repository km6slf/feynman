import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { type Fact, filingTitle, hasFigures, registerFactLedgerTools } from "../extensions/research-tools/fact-ledger.js";
import { QUESTION_HEADING } from "../extensions/research-tools/plan-check.js";
import { proseOf, unsavedMeasures } from "../extensions/research-tools/unsaved-measures.js";

const fees = "Membership fee revenue was $4.4 billion, $3.8 billion and $3.1 billion for fiscal 2026, 2025 and 2024, respectively";
const online = "Of Bolt's total net sales, approximately $99.6 billion and $79.3 billion related to eCommerce for fiscal 2026 and 2025, respectively";

const cover = "FORM 10-K \\_\\_ ☒ Annual report pursuant to section 13 or 15(d) of the Act For the fiscal year ended January 31, 2026, or ☐ Transition report pursuant to section 13 Commission file number 001-06991. \\_\\_ ![Bolt.gif](bolt.gif) Bolt Stores Inc. (Exact name of registrant as specified in its charter)";

test("a filing named after its file gets the title of its cover", () => {
	assert.equal(filingTitle(cover), "Bolt Stores Inc. Annual Report for the fiscal year ended January 31, 2026");
	assert.equal(filingTitle("Bolt Reports Fourth Quarter Results. Commission file number 1-2."), undefined);
});

test("a sentence is taken without the table before it, and a table is not taken", () => {
	assert.equal(proseOf(fees), fees);
	assert.equal(proseOf(`Other 12,886 10,399 8,724 Total $ 482,975 $ 462,415 $ 441,817 ${online}`), online);
	for (const text of ["Net sales 2026 2025 2024 $ 297,247 $ 269,912 $ 249,625 Membership fees 5,907 5,323 4,828", "Our members may use e-commerce sites", "Fees rose 5% on the site of the shop", "As a result of the factors discussed above, segment operating income increased 5% for fiscal 2026"]) assert.equal(proseOf(text), undefined, text);
});

test("figures for the question that nobody saved are found", () => {
	const content = `Bolt annual report. ${"Words about the shops. ".repeat(3000)}${fees}. ${"More words. ".repeat(50)}Total $ 482,975 $ 462,415 ${online}. ${"More words. ".repeat(50)}`;
	const question = "Compare Bolt and Nut: e-commerce growth and membership fee income.", pages = [{ url: "https://bolt.example/10-k", content }];
	assert.deepEqual(unsavedMeasures(question, pages, () => false).map(({ sentence }) => sentence).sort(), [fees, online].sort());
	assert.deepEqual(unsavedMeasures(question, pages, (text) => text === fees).map(({ sentence }) => sentence), [online]);
	const parts = ["Membership and other income increased 8.7% and 13.3% for fiscal 2026 and 2025, respectively", "Membership and other income increased 4.7% and 17.5% for fiscal 2026 and 2025, respectively"];
	assert.deepEqual(unsavedMeasures(question, [{ url: "https://bolt.example/10-k", content: `${content} ${parts.join(`. ${"More words. ".repeat(50)}`)}. ${"More words. ".repeat(50)}` }], () => false).map(({ sentence }) => sentence).sort(), [fees, online].sort(), "which part of the company is not clear");
	assert.deepEqual(unsavedMeasures(question, [{ url: "https://bolt.example/news", content: fees }], () => false), [], "a short page was read whole");
});

test("figures count as saved only when one fact has them all", () => {
	const fact = (id: string, claim: string) => [id, { id, claim, quote: claim, source: "https://bolt.example/10-k" } as Fact] as const;
	const other = [fact("F1", "Advertising grew to $4.4 billion"), fact("F2", "Costs were $3.8 billion"), fact("F3", "Debt was $3.1 billion")];
	assert.equal(hasFigures(new Map(other), fees), false);
	assert.equal(hasFigures(new Map([...other, fact("F4", fees)]), fees), true);
});

test("a researcher that reads on without saving keeps the key figures, and its notes have to use them", async () => {
	const dir = mkdtempSync(join(tmpdir(), "measures-")), url = "https://bolt.example/10-k", before = process.env.PI_WEB_ACCESS_CACHE_ROOT;
	const content = `${cover} ${"Words about the shops. ".repeat(3000)}${fees}. ${"More words. ".repeat(50)}${online}. ${"More words. ".repeat(50)}`;
	for (const path of ["outputs/.plans", "outputs/.drafts", "web-search-cache"]) mkdirSync(join(dir, path), { recursive: true });
	writeFileSync(join(dir, "outputs/.plans/x-T1.md"), `Brief\n\n${QUESTION_HEADING}\n\nCompare Bolt and Nut: e-commerce growth and membership fee income.`);
	writeFileSync(join(dir, "web-search-cache/abc.json"), JSON.stringify({ urls: [{ url, title: "bolt-20260131", content }] }));
	process.env.PI_WEB_ACCESS_CACHE_ROOT = dir;
	try {
		type Hook = (event: unknown, ctx: unknown) => Promise<{ content: { text: string }[] } | undefined>;
		const hooks: Hook[] = [];
		registerFactLedgerTools({ registerTool: () => {}, on: (name: string, handler: Hook) => { if (name === "tool_result") hooks.push(handler); }, getActiveTools: () => [] } as never);
		const after = async (event: object) => (await Promise.all(hooks.map((handler) => handler({ content: [], input: {}, ...event }, { cwd: dir })))).flatMap((reply) => reply?.content ?? []).map(({ text }) => text).join("\n");
		await after({ toolName: "fetch_content", input: { url }, content: [{ type: "text", text: content.slice(0, 5000) }], details: { responseId: "abc", urls: [url] } });
		const ledger = join(dir, "outputs/.drafts/x-facts.jsonl"), replies: string[] = [];
		for (let count = 0; count < 5; count++) replies.push(await after({ toolName: "web_search" }));
		assert.match(replies.at(-1)!, /After 6 lookups without a saved fact/);
		assert.deepEqual(readFileSync(ledger, "utf8").trim().split("\n").map((line) => JSON.parse(line).claim).sort(), [fees, online].sort());
		assert.match(readFileSync(ledger, "utf8"), /"title":"Bolt Stores Inc\. Annual Report for the fiscal year ended January 31, 2026"/);
		const id = JSON.parse(readFileSync(ledger, "utf8").split("\n").find((line) => line.includes("4.4 billion"))!).id, notes = join(dir, "outputs/.drafts/x-research-bolt.md");
		writeFileSync(notes, `Fees were $4.4 billion [${id}]. Online sales: not found.`);
		const reply = await after({ toolName: "write", input: { path: notes } });
		assert.match(reply, /your notes do not have them.*\n- \[F\w+\] Of Bolt's/);
		assert.doesNotMatch(reply, new RegExp(id));
		assert.equal((await after({ toolName: "edit", input: { path: notes } })).includes("your notes do not have them"), false, "said once");
	} finally {
		if (before === undefined) delete process.env.PI_WEB_ACCESS_CACHE_ROOT; else process.env.PI_WEB_ACCESS_CACHE_ROOT = before;
	}
});

test("the risks of an annual report are put in the notes when the user asked for risks", async () => {
	const before = process.env.PI_WEB_ACCESS_CACHE_ROOT, risk = "Risks associated with our suppliers could adversely affect our financial performance.";
	const url = "https://bolt.example/10-k", content = `${cover}\nItem 1A. Risk Factors\n${"Words about the shops.\n".repeat(400)}${risk}\nItem 1B. Unresolved Staff Comments\nNone.`;
	const claims = async (question: string) => {
		const dir = mkdtempSync(join(tmpdir(), "risks-")), notes = join(dir, "outputs/.drafts/x-research-bolt.md");
		for (const path of ["outputs/.plans", "outputs/.drafts", "web-search-cache"]) mkdirSync(join(dir, path), { recursive: true });
		writeFileSync(join(dir, "outputs/.plans/x-T1.md"), `Brief\n\n${QUESTION_HEADING}\n\n${question}`);
		writeFileSync(join(dir, "web-search-cache/abc.json"), JSON.stringify({ urls: [{ url, title: "bolt-20260131", content }] }));
		process.env.PI_WEB_ACCESS_CACHE_ROOT = dir;
		type Hook = (event: unknown, ctx: unknown) => Promise<{ content: { text: string }[] } | undefined>;
		const hooks: Hook[] = [];
		registerFactLedgerTools({ registerTool: () => {}, on: (name: string, handler: Hook) => { if (name === "tool_result") hooks.push(handler); }, getActiveTools: () => [] } as never);
		const after = async (event: object) => (await Promise.all(hooks.map((handler) => handler({ content: [], input: {}, ...event }, { cwd: dir })))).flatMap((reply) => reply?.content ?? []).map(({ text }) => text).join("\n");
		await after({ toolName: "fetch_content", input: { url }, content: [{ type: "text", text: content.slice(0, 5000) }], details: { responseId: "abc", urls: [url] } });
		writeFileSync(notes, "Risks: not extracted.");
		await after({ toolName: "write", input: { path: notes } });
		await after({ toolName: "edit", input: { path: notes } });
		return readFileSync(notes, "utf8");
	};
	try {
		const notes = await claims("Compare Bolt and Nut: membership fee income and main disclosed risks.");
		assert.match(notes, /^Risks: not extracted\.\n\n## Risks that the annual reports name[\s\S]*### Bolt Stores Inc\. Annual Report[^\n]*\n- suppliers: "Risks associated[^\n]*" \[F\w+\]\n$/);
		assert.equal(notes.split(risk).length, 2, "added once");
		assert.ok(!(await claims("Compare Bolt and Nut: membership fee income.")).includes(risk));
	} finally {
		if (before === undefined) delete process.env.PI_WEB_ACCESS_CACHE_ROOT; else process.env.PI_WEB_ACCESS_CACHE_ROOT = before;
	}
});

test("a researcher that looks up more and more has to write its notes first", async () => {
	const dir = mkdtempSync(join(tmpdir(), "notes-"));
	mkdirSync(join(dir, "outputs/.drafts"), { recursive: true });
	type Hook = (event: unknown, ctx: unknown) => unknown;
	const results: Hook[] = [], calls: Hook[] = [];
	registerFactLedgerTools({ registerTool: () => {}, on: (name: string, handler: Hook) => { if (name === "tool_result") results.push(handler); if (name === "tool_call") calls.push(handler); }, getActiveTools: () => [] } as never);
	const after = (event: object) => Promise.all(results.map((handler) => handler({ content: [], input: {}, ...event }, { cwd: dir })));
	const blocked = async () => (await Promise.all(calls.map((handler) => handler({ toolName: "web_search", input: {} }, { cwd: dir })))).some((reply) => (reply as { block?: boolean } | undefined)?.block);
	const lookUp = async (times: number) => { for (let count = 0; count < times; count++) await after({ toolName: "web_search" }); };
	await lookUp(40);
	assert.equal(await blocked(), false, "an agent without a brief for notes is free");
	await after({ toolName: "read", input: { path: "outputs/.plans/x-T1.md" }, content: [{ type: "text", text: "Output: write findings to outputs/.drafts/x-research-bolt.md." }] });
	assert.equal(await blocked(), true);
	writeFileSync(join(dir, "outputs/.drafts/x-research-bolt.md"), "# Bolt");
	assert.equal(await blocked(), false);
});
