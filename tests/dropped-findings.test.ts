import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";

import { droppedRealSources } from "../extensions/research-tools/citation-check.js";
import { registerRemovedSourceNote } from "../extensions/research-tools/removed-sources.js";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

const page = "https://journal.example/article/view/42", list = `## Sources\n1. Doe et al., 2026 — Searching for Bolts in Shops — ${page}\n2. Roe et al., 2026 — Counting Nuts in Large Boxes — https://journal.example/article/view/43`;
const draft = `# Bolts\n\nDoe et al. find bolts faster. Roe counts nuts.\n\n${list}`;
/** The journal shows a check for robots, and the register knows only the first paper. */
const stub = (family = "Doe") => {
	globalThis.fetch = async (input) => new URL(String(input)).hostname === "api.crossref.org"
		? Response.json({ message: { items: [{ title: ["Searching for Bolts in Shops: A Study"], author: [{ family }] }] } })
		: new Response("<title>Making sure you are not a bot!</title>", { headers: { "content-type": "text/html" } });
};
const lost = async (current: string) => (await droppedRealSources(draft, current)).map(({ foundTitle }) => foundTitle);

test("a study that is listed while its findings are gone counts as dropped", async () => {
	stub();
	assert.deepEqual(await lost(`# Bolts\n\nRoe counts nuts.\n\n${list}`), ["Searching for Bolts in Shops: A Study"]);
	for (const text of ["Doe et al. find bolts.", "Bolts are found faster [1].", "Many studies agree [1–2].", `See ${page}.`]) assert.deepEqual(await lost(`# Bolts\n\n${text} Roe counts nuts.\n\n${list}`), [], text);
});

test("a paper that no register has under this author stays out", async () => {
	stub("Poe");
	assert.deepEqual(await lost(`# Bolts\n\nRoe counts nuts.\n\n${list}`), []);
	stub();
	assert.deepEqual(await lost("# Bolts\n\nDoe et al. find bolts faster.\n\n## Sources\n1. Doe et al., 2026 — Searching for Bolts in Shops — https://journal.example/article/view/42"), [], "the second paper is unknown to the register");
});

test("an agent that removes a real source is told at once, and only once", async () => {
	stub();
	const dir = mkdtempSync(join(tmpdir(), "removed-")), cited = join(dir, "outputs/.drafts/x-cited.md");
	mkdirSync(join(dir, "outputs/.drafts"), { recursive: true });
	writeFileSync(join(dir, "outputs/.drafts/x-draft.md"), draft);
	const handlers: ((event: unknown, ctx: unknown) => Promise<{ content: { text: string }[] } | undefined>)[] = [];
	registerRemovedSourceNote({ on: (_name: string, handler: never) => handlers.push(handler) } as never);
	const edit = async (text: string) => { writeFileSync(cited, text); return (await handlers[0]!({ toolName: "edit", input: { path: "outputs/.drafts/x-cited.md" }, content: [] }, { cwd: dir }))?.content.at(-1)?.text; };
	assert.equal(await edit(draft), undefined);
	assert.match((await edit(`# Bolts\n\nRoe counts nuts.\n\n${list}`))!, /1\. Doe et al\.[^\n]*\n {2}It exists as: Searching for Bolts in Shops: A Study$/);
	assert.equal(await edit(`# Bolts\n\nRoe counts all nuts.\n\n${list}`), undefined);
});

test("a source without a link is looked up by its title", async () => {
	globalThis.fetch = async (input) => new URL(String(input)).hostname === "api.crossref.org"
		? Response.json({ message: { items: [{ title: ["Torque: Rethinking Bolt Strength Limits"], DOI: "10.1/1" }] } })
		: new Response("", { status: 503 });
	const entries = (first: string) => `## Sources\n${first}\n2. Provable Bolt Strength Limits (Bolts 2025) — proceedings.example.org`;
	const found = async (first: string) => (await droppedRealSources(`# Bolts\n\n${entries(first)}`, "# Bolts\n\n## Sources\n2. Provable Bolt Strength Limits (Bolts 2025) — proceedings.example.org")).map(({ foundTitle }) => foundTitle);
	assert.deepEqual(await found("1. Torque: Rethinking Bolt Strength Limits (Bolts 2025) — proceedings.example.org"), ["Torque: Rethinking Bolt Strength Limits"]);
	const listed = await droppedRealSources(`# Bolts\n\n${entries("1. Torque: Rethinking Bolt Strength Limits (Bolts 2025) — proceedings.example.org")}`, "# Bolts\n\n## Sources\n1. 2025. Torque: Rethinking Bolt Strength Limits. https://archive.example/torque.pdf\n2. Provable Bolt Strength Limits. https://archive.example/p.pdf");
	assert.deepEqual(listed, [], "both are listed with a link");
	assert.deepEqual(await found("1. Torque of Bridges: Rethinking Training Budgets (Bolts 2025) — proceedings.example.org"), []);
});
