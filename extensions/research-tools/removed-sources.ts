import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { droppedRealSources } from "./citation-check.js";
import { noteForTitle } from "./server-errors.js";

/**
 * The check before delivery stops a report that lost a real source, but by then the verifier that removed it is gone.
 * Told at once, it can put the source back while it still knows what the text said.
 */
export function registerRemovedSourceNote(pi: ExtensionAPI): void {
	const seen = new Map<string, string>(), told = new Set<string>();
	pi.on("tool_result", async (event, ctx) => {
		if (!/^(?:bash|write|edit)$/.test(event.toolName)) return undefined;
		const drafts = resolve(ctx.cwd, "outputs", ".drafts"), command = JSON.stringify(event.input ?? ""), lines: string[] = [];
		for (const name of (await readdir(drafts).catch(() => [] as string[])).filter((entry) => /-(?:cited|revised)\.md$/.test(entry) && command.includes(entry))) {
			const text = await readFile(resolve(drafts, name), "utf8").catch(() => ""), draft = await readFile(resolve(drafts, name.replace(/-(?:cited|revised)\.md$/, "-draft.md")), "utf8").catch(() => "");
			// An empty file is a rewrite that has just begun.
			if (!draft || !text.trim() || seen.get(name) === text) continue;
			seen.set(name, text);
			for (const { entry, foundTitle } of await droppedRealSources(draft, text).catch(() => [])) {
				if (told.has(entry)) continue;
				told.add(entry);
				const noted = await noteForTitle(ctx.cwd, foundTitle);
				lines.push(`- ${name}: ${entry}\n  It exists as: ${foundTitle}${noted ? `\n  The research notes have its address: ${noted}` : ""}`);
			}
		}
		return lines.length ? { content: [...event.content, { type: "text" as const, text: `[Feynman] These sources of the draft exist, and the text no longer lists them or no longer says anything about them. That you could not open a source is no reason to remove it. Put each entry back, with what the draft said about it, and save facts from the source or from another copy of it, which you can find by the full title below. Only if a source that you read contradicts a claim, correct the claim. What you cannot check stays with its source and the words "not checked against the full text":\n${lines.join("\n")}` }] } : undefined;
	});
}
