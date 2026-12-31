import assert from "node:assert/strict";
import test from "node:test";

import { missedQueries, registerSearchMisses } from "../extensions/research-tools/search-misses.js";

const results = (query: string, title: string, url: string) => `## Query: "${query}"\n\nSome text.\n\n---\n\n**Sources:**\n1. ${title}\n   ${url}\n\n`;

test("results about something else are told from fitting ones", () => {
	const text = `**Providers used:** x\n\n${results("Bolt search in large shops", "TeamSpeak", "https://ts.example/")}${results("Nut counting study", "A study of nut counting", "https://nuts.example/a")}`;
	assert.deepEqual(missedQueries(["Bolt search in large shops", "Nut counting study"], text), ["Bolt search in large shops"]);
	assert.deepEqual(missedQueries(["Bolt strength"], "**Provider:** x\n\nNo results."), []);
});

test("a missed search is answered from the registers of papers", async () => {
	const handlers: ((event: unknown) => Promise<{ content: { text: string }[] } | undefined>)[] = [];
	registerSearchMisses({ on: (_name: string, handler: never) => handlers.push(handler) } as never, async (source) => source === "arxiv" ? [{ title: "Searching Bolts in Large Shops", url: "https://arxiv.org/abs/1" }, { title: "Whales", url: "https://arxiv.org/abs/2" }] : Promise.reject(new Error("down")));
	const ask = async (query: string, title: string) => (await handlers[0]!({ toolName: "web_search", input: { query }, content: [{ type: "text", text: results(query, title, "https://x.example/") }] }))?.content.at(-1)?.text;
	const reply = await ask('"bolts" large shops', "TeamSpeak");
	assert.match(reply!, /remove nothing because of it[\s\S]*Registers of papers have: Searching Bolts in Large Shops — https:\/\/arxiv\.org\/abs\/1$/);
	assert.equal(await ask("bolts in large shops", "Bolts in large shops"), undefined);
	assert.match((await ask("Bolt Inc 10-K annual report 2026", "TeamSpeak"))!, /feynman_company_filings gives/);
});
