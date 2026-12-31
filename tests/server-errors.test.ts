import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { registerServerErrorNote } from "../extensions/research-tools/server-errors.js";

test("a server error is no reason to remove a source, and the notes give its full title", async () => {
	const dir = mkdtempSync(join(tmpdir(), "server-")), url = "https://journal.example/article/view/42";
	mkdirSync(join(dir, "outputs/.drafts"), { recursive: true });
	writeFileSync(join(dir, "outputs/.drafts/x-research-recent.md"), `BoltSearch (${url}) is new.\n\n## Sources\n20. Other study — ${url}1\n21. Doe et al., "Searching for Bolts in Large Shops", 2026 — ${url}\n`);
	const handlers: ((event: unknown, ctx: unknown) => Promise<{ content: { text: string }[] } | undefined>)[] = [];
	registerServerErrorNote({ on: (_name: string, handler: never) => handlers.push(handler) } as never);
	const ask = async (input: object, text: string) => (await handlers[0]!({ toolName: "fetch_content", input, content: [{ type: "text", text }] }, { cwd: dir }))?.content.at(-1)?.text;
	const several = await ask({ urls: ["https://good.example/a", url] }, `## Fetched URLs\n- A (500 chars)\n- ${url}: Error - HTTP 520: <none>`);
	assert.match(several!, /do not remove it[\s\S]*view\/42\n {2}The research notes list it as: Doe et al\., "Searching for Bolts in Large Shops"/);
	assert.doesNotMatch(several!, /good\.example/);
	assert.match((await ask({ url: "https://b.example/p" }, "Error: HTTP 503: Service Unavailable"))!, /b\.example\/p$/);
	assert.equal(await ask({ url }, "Error: HTTP 404: Not Found"), undefined);
	assert.equal(await ask({ url }, "The full text of the article."), undefined);
});
