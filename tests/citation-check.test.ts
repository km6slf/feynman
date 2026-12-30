import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { checkCitations, droppedFigures, droppedSources, hasFullTitle, parseSourceEntries, registerCitationCheckTool, uncheckedFigures } from "../extensions/research-tools/citation-check.js";
import { setArxivRetryDelayForTests } from "../extensions/research-tools/science-database-arxiv.js";

const originalFetch = globalThis.fetch;
beforeEach(() => setArxivRetryDelayForTests(0));
afterEach(() => {
	globalThis.fetch = originalFetch;
	setArxivRetryDelayForTests(undefined);
});

type Check = {
	ok: boolean; titlesMatched: number; droppedFigures?: { figures: string[] }[];
	titleProblems: { id: string; line: number; officialTitle: string }[];
	notFound: { id: string }[]; notChecked: { id: string }[]; missingUrl: { entry: string }[];
};

const TITLES: Record<string, string> = {
	"2505.24864": "ProRL: Prolonged Reinforcement Learning Expands Reasoning Boundaries in Large Language Models",
	"2504.13837": "Does Reinforcement Learning Really Incentivize Reasoning Capacity in LLMs Beyond the Base Model?",
	"2408.15240": "Generative Verifiers: Reward Modeling as Next-Token Prediction",
};

function stubIndexes(): void {
	globalThis.fetch = async (input) => {
		const url = new URL(String(input));
		if (url.hostname === "export.arxiv.org") {
			const entries = (url.searchParams.get("id_list") ?? "").split(",").filter((id) => TITLES[id])
				.map((id) => `<entry><id>http://arxiv.org/abs/${id}v1</id><title>${TITLES[id]}</title><published>2025-01-01T00:00:00Z</published><author><name>A. Author</name></author></entry>`);
			return new Response(`<feed xmlns="http://www.w3.org/2005/Atom">${entries.join("")}</feed>`);
		}
		if (url.pathname.includes("10.1038")) return Response.json({ message: { DOI: "10.1038/nature14539", title: ["Deep learning"] } });
		return new Response("{}", { status: 404 });
	};
}

test("shortened titles are reported with the official title", async () => {
	stubIndexes();
	const result = (await checkCitations([
		"# Review", "", "Text [1].", "", "## Sources", "",
		"1. ProRL — https://arxiv.org/abs/2505.24864",
		"2. Does RL Really Incentivize Reasoning Capacity… — https://arxiv.org/abs/2504.13837",
		"3. Zhang et al. — Generative Verifiers: Reward Modeling as Next-Token Prediction — https://arxiv.org/abs/2408.15240",
		"4. LeCun et al. Deep Learning. https://doi.org/10.1038/nature14539",
		"5. Microsoft report — resolved via fetch",
		"6. Made up — arXiv:2501.99999",
	].join("\n"))) as Check;
	assert.equal(result.ok, false);
	assert.equal(result.titlesMatched, 2);
	assert.deepEqual(result.titleProblems.map((row) => [row.line, row.id, row.officialTitle]), [
		[7, "arXiv:2505.24864", TITLES["2505.24864"]],
		[8, "arXiv:2504.13837", TITLES["2504.13837"]],
	]);
	assert.equal(result.titleProblems.some((row) => "possiblyDifferentPaper" in row), false);
	assert.deepEqual(result.missingUrl.map((row) => row.entry), ["5. Microsoft report — resolved via fetch"]);
	assert.deepEqual(result.notFound.map((row) => row.id), ["arXiv:2501.99999"]);
});

test("invented sources are caught by identifier, title and link", async () => {
	globalThis.fetch = async (input) => {
		const url = new URL(String(input));
		if (url.hostname === "export.arxiv.org") return new Response(`<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2403.11207v1</id><title>Spin Waves in Thin Magnetic Films</title></entry></feed>`);
		if (url.hostname === "gone.example.org") return new Response("", { status: 404 });
		if (url.hostname === "blocked.example.org") return new Response("", { status: 403 });
		if (url.hostname === "live.example.org") return new Response("ok");
		if (url.hostname === "nohost.example.org") throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
		if (url.hostname === "api.crossref.org") return new Response("{}", { status: 404 });
		throw new Error(`unexpected request to ${url.hostname}`);
	};
	const result = (await checkCitations([
		"## Sources",
		"1. Adaptive Verifiers for Reasoning — https://arxiv.org/abs/2403.11207",
		"2. Invented Paper — https://doi.org/10.1038/s41586-025-99471-3",
		"3. Invented article — https://gone.example.org/a",
		"4. Invented site — https://nohost.example.org/a",
		"5. Blocked — [link](https://blocked.example.org/a_(b))",
		"6. Real page — https://live.example.org/a",
		"7. Local — http://192.168.1.1/ and http://router/",
	].join("\n"))) as Check & { deadUrls: { line: number }[]; notOpenedUrls: { line: number; url: string }[] };
	assert.equal((result.titleProblems[0] as { possiblyDifferentPaper?: boolean }).possiblyDifferentPaper, true);
	assert.deepEqual(result.notFound.map((row) => row.id), ["10.1038/s41586-025-99471-3"]);
	assert.deepEqual(result.deadUrls.map((row) => row.line), [3, 4].map((n) => n + 1));
	assert.deepEqual(result.notOpenedUrls.map((row) => row.url), ["https://blocked.example.org/a_(b)", "http://192.168.1.1/", "http://router/"]);
	assert.equal(result.ok, false);
});

test("an index outage is reported as not checked, never as a bad citation", async () => {
	globalThis.fetch = async () => new Response("", { status: 503 });
	const result = (await checkCitations("## Sources\n1. Deep learning — https://doi.org/10.1038/nature14539\n2. ProRL — https://arxiv.org/abs/2505.24864")) as Check;
	assert.deepEqual(result.notChecked.map((row) => row.id).sort(), ["10.1038/nature14539", "arXiv:2505.24864"]);
	assert.deepEqual([...result.notFound, ...result.titleProblems], []);
});

test("every arXiv title is still checked through the fallback index when arXiv is down", async () => {
	globalThis.fetch = async (input) => {
		const id = /ARXIV:(.+)$/.exec(new URL(String(input)).pathname)?.[1];
		if (!id) return new Response("", { status: 503 });
		return id === "2401.00012"
			? new Response("{}", { status: 404 })
			: Response.json({ paperId: `p${id}`, title: `Full Title ${id}`, year: 2024, authors: [{ name: "A" }], externalIds: { ArXiv: id } });
	};
	const ids = Array.from({ length: 12 }, (_, index) => `2401.${String(index + 1).padStart(5, "0")}`);
	const result = (await checkCitations(`## Sources\n${ids.map((id, index) => `${index + 1}. Full Title ${id} — https://arxiv.org/abs/${id}`).join("\n")}`)) as Check;
	assert.equal(result.titlesMatched, 11);
	assert.deepEqual(result.notFound, []);
	assert.deepEqual(result.notChecked.map((row) => row.id), ["arXiv:2401.00012"]);
});

test("titles match across case, punctuation, markup and line wraps", () => {
	assert.equal(hasFullTitle('1. "Scaling LLM test‑time compute, optimally"', "Scaling LLM Test-Time Compute Optimally"), true);
	assert.equal(hasFullTitle("Schrodinger operators", "<i>Schrödinger</i> Operators"), true);
	assert.equal(hasFullTitle("Scaling LLM Test-Time Compute", "Scaling LLM Test-Time Compute Optimally"), false);
	assert.equal(parseSourceEntries("## References\n- Author\n  A Wrapped Title https://arxiv.org/abs/2408.15240")[0]?.text, "- Author A Wrapped Title https://arxiv.org/abs/2408.15240");
});

test("DOIs keep their own parentheses but not a Markdown link's", () => {
	const doi = (line: string) => parseSourceEntries(`## Sources\n${line}`)[0]?.doi;
	assert.equal(doi("1. [Paper](https://doi.org/10.1016/S0140-6736(97)11096-0)"), "10.1016/S0140-6736(97)11096-0");
	assert.equal(doi("1. Paper. doi:10.1038/nature14539."), "10.1038/nature14539");
});

// The two confirmed facts a verifier and a reviewer removed from a real /lit run.
test("figures lost since the draft are listed", () => {
	const draft = "- Smaller model beats a ~14× larger model [8].\n- More effective above ~14B.\n- Gains of 52.9% → 96.4% and >4x.\n\n## Sources\n1. X — https://arxiv.org/abs/2408.03314";
	const final = "- Beats materially larger models [8].\n- More effective above a threshold.\n- Gains of 52.90% → 96.4 and >4×.\n\n## Sources\n1. X — https://arxiv.org/abs/2408.03314";
	assert.deepEqual(droppedFigures(draft, final).map((row) => row.figures), [["14x"], ["14b"]]);
	assert.deepEqual(droppedFigures(draft, draft), []);
});

// A verifier kept a wrong figure in a methods list because it never recorded that source.
test("figures without a row in the evidence file are listed", () => {
	const evidence = "| Claim | Source | Exact quote | Where read | Status |\n|---|---|---|---|---|\n| beats a 14× larger model | Snell | \"outperform a 14x larger model\" | abstract | supported |";
	assert.deepEqual(uncheckedFigures("- Beats a 14x larger model [8].\n- PRMs are >31% more accurate [18].", evidence), [{ figures: ["31%"], text: "- PRMs are >31% more accurate [18]." }]);
});

test("one amount written in two scales is one figure", () => {
	const evidence = "| Fees | 10-K | \"$5,907\" million, and \"$15.0 billion\" | page | supported |";
	assert.deepEqual(uncheckedFigures("Fees were $5.907B and sales $15B.", evidence), []);
	assert.deepEqual(uncheckedFigures("Fees were $5.908B and sales $16B.", evidence).map((row) => row.figures), [["5.908b", "16b"]]);
	assert.deepEqual(droppedFigures("Sales were $99.6 billion.", "Sales were $99.6B."), []);
});

test("citation numbers, years, links and arXiv IDs are not figures", () => {
	assert.deepEqual(droppedFigures("In 2024, 3 groups [12, 13] (arXiv 2408.03314, https://x.org/99.9) agreed.", "None."), []);
});

test("the tool reads files relative to the workspace", async () => {
	stubIndexes();
	const cwd = mkdtempSync(join(tmpdir(), "citation-check-"));
	writeFileSync(join(cwd, "draft.md"), "Up 12.5%.\n\n## Sources\n1. X");
	writeFileSync(join(cwd, "final.md"), "Up.\n\n## Sources\n1. X");
	let execute: ((...args: unknown[]) => Promise<{ details: unknown }>) | undefined;
	registerCitationCheckTool({ registerTool: (tool: { execute: typeof execute }) => { execute = tool.execute; } } as never);
	const { details } = await execute!("call", { path: "final.md", baseline_path: "draft.md" }, undefined, undefined, { cwd });
	assert.deepEqual((details as Check).droppedFigures?.map((row) => row.figures), [["12.5%"]]);
});

test("the verifier may call the check, and the workflows run it against the draft", () => {
	assert.match(readFileSync(".feynman/agents/verifier.md", "utf8"), /^tools:.*\bfeynman_citation_check\b/m);
	for (const name of ["lit", "deepresearch"]) {
		const prompt = readFileSync(`prompts/${name}.md`, "utf8");
		assert.match(prompt, /feynman_citation_check/);
		assert.match(prompt, /"baseline_path": "outputs\/\.drafts\/<slug>-draft\.md"/);
		assert.match(prompt, /<slug>-evidence\.md/);
	}
});

test("a claim is not removed because an abstract does not mention it, and the reviewer does not edit", () => {
	for (const agent of ["verifier", "reviewer"]) assert.match(readFileSync(`.feynman/agents/${agent}.md`, "utf8"), /missing from the abstract/i);
	assert.match(readFileSync(".feynman/agents/reviewer.md", "utf8"), /do not edit the artifact/i);
});

// A true finding was deleted because the draft credited it to the wrong source in its own list.
test("a figure missing from its cited source is looked for in the other sources before removal", () => {
	assert.match(readFileSync(".feynman/agents/verifier.md", "utf8"), /`absent`: first rule out a wrong citation/);
	assert.match(readFileSync(".feynman/agents/reviewer.md", "utf8"), /citation to be corrected, not for removal/);
	for (const name of ["lit", "deepresearch"]) assert.match(readFileSync(`prompts/${name}.md`, "utf8"), /correct the citation/);
});

test("a source that cannot be shown to exist is removed, not kept with a caveat", () => {
	assert.match(readFileSync(".feynman/agents/verifier.md", "utf8"), /`no such source`: remove the source and every claim/);
	assert.match(readFileSync(".feynman/agents/reviewer.md", "utf8"), /cannot be shown to exist must be removed/);
	for (const name of ["lit", "deepresearch"]) assert.match(readFileSync(`prompts/${name}.md`, "utf8"), /remove the source and every claim that depends only on it/);
});

test("sources that a report loses are listed, unless they moved to another link or list", () => {
	const draft = "SpecCoT helps.\n\n## Sources\n1. SpecCoT step-level speculation. https://aclanthology.org/a.pdf\n2. Kinetics: Rethinking Test-Time Scaling Laws. https://proceedings.neurips.cc/x\n3. Scaling Laws. arXiv:2408.00724v2\n4. Chinchilla. https://arxiv.org/abs/2203.15556\n";
	const report = "SpecCoT helps.\n\n## Also mentioned\n\nNo finding relies on these.\n\n- Chinchilla. https://arxiv.org/pdf/2203.15556\n\n## Sources\n\n1. Sadhukhan et al. Kinetics: Rethinking Test-Time Scaling Laws. https://arxiv.org/abs/2506.05333\n2. Wu. https://arxiv.org/abs/2408.00724\n";
	assert.deepEqual(droppedSources(draft, report), ["1. SpecCoT step-level speculation. https://aclanthology.org/a.pdf"]);
	assert.deepEqual(parseSourceEntries(report).map(({ line, arxivId }) => [line, arxivId]), [[7, "2203.15556"], [11, "2506.05333"], [12, "2408.00724"]]);
});

test("a dropped source that exists must come back, and an invented one may go", async () => {
	stubIndexes();
	const indexes = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		const url = new URL(String(input));
		const html = (title: string) => new Response(`<html><head><title>${title}</title></head></html>`, { headers: { "content-type": "text/html" } });
		if (url.href === "https://aclanthology.org/2025.x.1/") return html("SpecCoT: Accelerating Chain-of-Thought Reasoning - ACL Anthology");
		if (url.hostname === "parked.example.org") return html("Domain for sale");
		if (url.hostname === "api.openalex.org") return Response.json({ results: [] });
		return indexes(input, init);
	};
	const draft = ["# D", "", "## Sources", "", "1. SpecCoT (ACL 2025) — https://aclanthology.org/2025.x.1.pdf", "2. ProRL prolonged reinforcement learning — https://arxiv.org/abs/2505.24864", "3. Quantum Herding of Tokens — https://parked.example.org/a", "4. Invented Paper on Llamas — arXiv:2501.99999", "5. Generative Verifiers: Reward Modeling as Next-Token Prediction — https://arxiv.org/abs/2408.15240"].join("\n");
	const report = `# R\n\n## Sources\n\n1. ${TITLES["2408.15240"]} — https://arxiv.org/abs/2408.15240`;
	const result = (await checkCitations(report, draft)) as unknown as { ok: boolean; droppedButReal: { entry: string }[]; droppedSources: { entry: string }[] };
	assert.equal(result.ok, false);
	assert.deepEqual(result.droppedButReal.map(({ entry }) => entry.slice(0, 2)), ["1.", "2."]);
	assert.deepEqual(result.droppedSources.map(({ entry }) => entry.slice(0, 2)), ["3.", "4."]);
	const restored = (await checkCitations(`${report}\n2. ${TITLES["2505.24864"]} — https://arxiv.org/abs/2505.24864\n\n## Also mentioned\n\n- SpecCoT: Accelerating Chain-of-Thought Reasoning — https://aclanthology.org/2025.x.1.pdf`, draft)) as unknown as { droppedButReal: unknown[] };
	assert.deepEqual(restored.droppedButReal, []);
	const otherCopy = (await checkCitations("## Sources\n1. Generative Verifiers: A Conference Version — https://live.example.org/p.pdf", "## Sources\n1. Reward Modeling as Next-Token Prediction — https://arxiv.org/abs/2408.15240")) as unknown as { droppedButReal: unknown[] };
	assert.deepEqual(otherCopy.droppedButReal, []);
});

test("a dropped paper is not mistaken for a listed one with a similar title", () => {
	const draft = "## Sources\n1. Xia et al., 2025 — A Survey of Test Time Scaling for Reasoning — https://arxiv.org/abs/2504.13828\n2. Kaplan et al. 2020 — Scaling Laws for Neural Language Models — https://arxiv.org/abs/2001.08361";
	const report = "## Sources\n1. A Survey on Test-Time Scaling in Large Language Models: What, How, Where, and How Well? https://arxiv.org/abs/2503.24235\n2. Provable Scaling Laws for the Test-Time Compute of Large Language Models. https://proceedings.neurips.cc/p.pdf";
	assert.equal(droppedSources(draft, report).length, 2);
});

test("a paper that the draft cites only in its text counts as dropped when the report no longer names it", () => {
	const draft = "Majority voting works [Wang arXiv 2203.11171; survey arXiv 2510.12164] (https://arxiv.org/abs/2401.00001).\n\n## Sources\n1. Wang et al. Self-Consistency — https://arxiv.org/abs/2203.11171";
	const report = "Majority voting works [1].\n\n## Sources\n1. Wang et al. Self-Consistency — https://arxiv.org/abs/2203.11171";
	assert.deepEqual(droppedSources(draft, report), ["arXiv:2510.12164", "arXiv:2401.00001"]);
	assert.deepEqual(droppedSources(draft, report.replace("[1]", "[1; arXiv 2510.12164; arXiv 2401.00001]")), []);
	assert.deepEqual(droppedSources(draft, `${report}\n2. A Survey on Parallel Reasoning — https://arxiv.org/abs/2510.12164\n3. Another — https://arxiv.org/abs/2401.00001`), []);
});
