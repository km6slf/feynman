import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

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
		const lines = await Promise.all(failed.map(async (url) => { const noted = await notedAs(ctx.cwd, url); return `- ${url}${noted ? `\n  The research notes list it as: ${noted}\n  Search for that full title.` : ""}`; }));
		return { content: [...event.content, { type: "text" as const, text: `[Feynman] A server error (HTTP 5xx) is a fault of the site at this moment. It says nothing about the source, so do not remove it or its findings from the text. Open the address again after your next steps:\n${lines.join("\n")}` }] };
	});
}
