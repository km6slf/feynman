import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { recommend } from "./recommended.js";

/** What the research notes say about an address: the full title finds a paper that its short name does not. */
export async function notedAs(cwd: string, url: string): Promise<string | undefined> {
	const drafts = resolve(cwd, "outputs", ".drafts"), address = url.replace(/^https?:\/\/(?:www\.)?|[/#?]+$/g, "");
	for (const name of (await readdir(drafts).catch(() => [] as string[])).filter((entry) => /-research-[\w-]+\.md$/.test(entry))) {
		const lines = (await readFile(resolve(drafts, name), "utf8").catch(() => "")).split("\n");
		// The entry of a source list ends with its address. A shorter address can be the start of a longer one.
		const found = lines.find((line) => line.trim().replace(/[/>).\s]+$/, "").endsWith(address));
		if (found) return found.trim().replace(/^(?:[-*]|\[?\d+\]?[.:)]?)\s*/, "").slice(0, 300);
	}
	return undefined;
}

/** Papers have several copies. The notes often give the arXiv number where they cite the source: "ReSCALE (ICAPS 2026, arXiv 2603.21162) … [21]". */
export async function otherCopies(cwd: string, url: string): Promise<string[]> {
	const drafts = resolve(cwd, "outputs", ".drafts"), address = url.replace(/^https?:\/\/(?:www\.)?|[/#?]+$/g, ""), copies = new Set<string>();
	for (const name of (await readdir(drafts).catch(() => [] as string[])).filter((entry) => /-research-[\w-]+\.md$/.test(entry))) {
		const lines = (await readFile(resolve(drafts, name), "utf8").catch(() => "")).split("\n");
		const number = lines.map((line) => line.trim().replace(/[/>).\s]+$/, "").endsWith(address) ? /^\[?(\d+)\]?[.:)\s]/.exec(line.trim())?.[1] : undefined).find(Boolean);
		if (!number) continue;
		for (const line of lines.filter((text) => text.includes(`[${number}]`))) {
			// With several papers in a line, nothing says which of them the number belongs to.
			const ids = [...new Set([...line.matchAll(/\barxiv(?:\.org\/abs\/|[:\s]+)(\d{4}\.\d{4,5})/gi)].map((match) => match[1]!))];
			if (ids.length === 1) copies.add(`https://arxiv.org/abs/${ids[0]}`);
		}
	}
	return [...copies].slice(0, 2);
}

/** The line of the notes' source lists that has the words of a title and an address. */
export async function noteForTitle(cwd: string, title: string): Promise<string | undefined> {
	const drafts = resolve(cwd, "outputs", ".drafts"), wordsIn = (text: string) => text.toLowerCase().match(/[a-z]{4,}/g) ?? [], wanted = [...new Set(wordsIn(title))];
	for (const name of (await readdir(drafts).catch(() => [] as string[])).filter((entry) => /-research-[\w-]+\.md$/.test(entry))) {
		const found = (await readFile(resolve(drafts, name), "utf8").catch(() => "")).split("\n").find((line) => {
			const known = new Set(wordsIn(line.replace(/https?:\/\/\S+/g, " ")));
			return line.length < 400 && /https?:\/\//.test(line) && wanted.length > 2 && wanted.filter((word) => known.has(word)).length >= Math.min(wanted.length, Math.max(3, known.size * 0.5));
		});
		if (found) return found.trim().replace(/^(?:[-*]|\[?\d+\]?[.:)]?)\s*/, "").slice(0, 300);
	}
	return undefined;
}

/** A verifier met "HTTP 520", searched for the short name of the paper, found nothing and removed a real study. */
export function registerServerErrorNote(pi: ExtensionAPI): void {
	pi.on("tool_result", async (event, ctx) => {
		if (event.toolName !== "fetch_content") return undefined;
		const text = event.content.map((part) => part.type === "text" ? part.text : "").join("\n"), input = event.input as { url?: unknown; urls?: unknown };
		const asked = [input.url, ...(Array.isArray(input.urls) ? input.urls : [])].filter((url): url is string => typeof url === "string" && /^https?:/i.test(url));
		const failed = asked.filter((url) => {
			const place = text.indexOf(`${url}: Error`), message = asked.length === 1 ? text.slice(0, 600) : place < 0 ? "" : text.slice(place, place + url.length + 80);
			return /\bHTTP 5\d\d\b/.test(message);
		});
		if (!failed.length) return undefined;
		const lines = await Promise.all(failed.map(async (url) => { const [noted, copies] = await Promise.all([notedAs(ctx.cwd, url), otherCopies(ctx.cwd, url)]); recommend(copies); return `- ${url}${noted ? `\n  The research notes list it as: ${noted}\n  Search for that full title.` : ""}${copies.length ? `\n  The notes name another copy, open it now: ${copies.join(" , ")}` : ""}`; }));
		return { content: [...event.content, { type: "text" as const, text: `[Feynman] A server error (HTTP 5xx) is a fault of the site at this moment. It says nothing about the source, so do not remove it or its findings from the text. Open the address again after your next steps:\n${lines.join("\n")}` }] };
	});
}
