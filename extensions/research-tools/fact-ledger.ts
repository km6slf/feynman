import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import { formatText } from "./science-database-utils.js";
import { comparable, findQuote, registerSourceCapture, sourceKey, type SourceTexts } from "./source-text.js";

export type Fact = {
	id: string; claim: string; quote: string; source: string; title?: string; authors?: string[]; published?: string;
	kind?: string; read_as: string; context: string; text_sha256: string; checked_at: string;
};
type NewFact = { claim: string; quote: string; source: string; kind?: string; published?: string };

const FACT_TAG = /\[(F[0-9a-f]{6}(?:\s*[,;]\s*F[0-9a-f]{6})*)\]/g;
/** A sentence with one of these labels may state a figure without a saved fact. Readers see the label. */
const OPEN_LABEL = /\((?:not checked against the full text|our calculation|our inference|unverified)[^)]*\)/i;
const MIN_QUOTE = 15;
const MAX_QUOTE = 1500;
const CONTEXT = 250;

const factId = (fact: Pick<Fact, "claim" | "quote" | "source">): string =>
	`F${createHash("sha256").update(JSON.stringify([sourceKey(fact.source), fact.claim, fact.quote])).digest("hex").slice(0, 6)}`;

type Quantity = { value: string; unit: string; currency: string; text: string; minor: boolean };
const UNITS: [RegExp, string][] = [
	[/^(?:%|percent\b|per cent\b)/i, "%"], [/^(?:basis points?|bps?)\b/i, "bp"], [/^(?:×|x(?![\p{L}\p{N}])|times\b|-?fold\b)/iu, "x"],
	[/^(?:trillion|tn)\b/i, "t"], [/^(?:billion|bn)\b/i, "b"], [/^(?:million|mn)\b/i, "m"], [/^thousand\b/i, "k"], [/^[BMKTbmkt](?![\p{L}\p{N}])/u, ""],
];

/** Numbers with their scale and currency, so that $4.2 million is not taken for $4.2 billion. */
export function quantities(text: string): Quantity[] {
	const clean = text.replace(/https?:\/\/\S+/g, " ").replace(FACT_TAG, " ").replace(/\barxiv[:\s]*\d{4}\.\d{4,5}(?:v\d+)?/gi, " ")
		.replace(/\[\d+(?:\s*[,–-]\s*\d+)*\]/g, " ").replace(/\\times/g, "×").replace(/\\([%$])/g, "$1");
	return [...clean.matchAll(/(?<![\p{L}\p{N}.])([$€£¥])?\s?(\d+(?:,\d{3})*(?:\.\d+)?)/gu)].map((match) => {
		const rest = clean.slice(match.index + match[0].length).replace(/^[\s$*_-]{0,2}/, "");
		const found = UNITS.find(([pattern]) => pattern.test(rest));
		const unit = found ? found[1] || rest[0]!.toLowerCase() : "";
		const digits = match[2]!.replace(/,/g, "");
		const value = digits.includes(".") ? digits.replace(/0+$/, "").replace(/\.$/, "") : digits;
		// "GPT-4.5", "Claude 3.7 Sonnet" and "§5.2" name something; they are not findings.
		const before = clean.slice(0, match.index), after = clean.slice(match.index + match[0].length);
		const label = /(?:§|\b(?:sections?|sec\.|figures?|fig\.|tables?|appendix|eq\.|equations?|chapters?|versions?)\s?)$/i.test(before + (/^\s/.test(match[0]) ? " " : ""))
			|| /\p{L}-$/u.test(before) || (/\p{Lu}[\p{L}\p{N}]*\s?$/u.test(before) && /^(?:\s\p{Lu}|-[\p{L}\d])/u.test(after));
		// Bare small integers and years are mostly list numbers, dates and prose.
		const minor = !unit && !match[1] && label || !unit && !match[1] && !digits.includes(".") && (Number(value) < 100 || /^(?:19|20)\d\d$/.test(match[2]!));
		return { value, unit, currency: match[1] ?? "", text: (match[0] + (found ? ` ${rest.match(found[0])?.[0] ?? ""}` : "")).trim(), minor };
	});
}

const SCALES: Record<string, number> = { "": 1, k: 1e3, m: 1e6, b: 1e9, t: 1e12 };
/** "410k" is 410,000 and "$1.2 billion" is "$1,200 million". Percentages and multiples have no such scale. */
const sameAmount = (a: Quantity, b: Quantity): boolean => {
	const [x, y] = [a, b].map((item) => Number(item.value) * (SCALES[item.unit] ?? NaN)) as [number, number];
	return Math.abs(x - y) <= 1e-9 * Math.max(x, y);
};
const sameQuantity = (a: Quantity, b: Quantity): boolean =>
	(a.currency === b.currency || !a.currency || !b.currency) && (a.value === b.value && (a.unit === b.unit || !a.unit || !b.unit) || sameAmount(a, b));
const missingFrom = (stated: Quantity[], known: Quantity[]): string[] => [...new Set(stated.filter((item) => !known.some((other) => sameQuantity(item, other))).map((item) => item.text))];

/** Accepts a fact only when the quote is in text that a tool returned for that source in this session. */
export function checkFact(texts: SourceTexts, input: NewFact): { fact: Fact; note?: string } | { problem: string } {
	const { claim, quote, source } = { claim: input.claim.trim(), quote: input.quote.trim(), source: input.source.trim() };
	if (!claim) return { problem: "The claim is empty." };
	const length = comparable(quote).value.length;
	if (length < MIN_QUOTE) return { problem: "The quote is too short to show what the source says. Copy the whole sentence." };
	if (quote.length > MAX_QUOTE) return { problem: `The quote is longer than ${MAX_QUOTE} characters. Copy only the sentence that states the claim.` };
	const opened = texts.get(source);
	const elsewhere = () => texts.containing(quote).filter((entry) => sourceKey(entry.source) !== sourceKey(source)).map((entry) => entry.title ? `${entry.title} (${entry.source})` : entry.source);
	const hits = opened.flatMap((entry) => { const at = findQuote(entry.text, quote); return at ? [{ entry, at }] : []; });
	const hit = hits.find(({ entry }) => entry.readAs !== "index record") ?? hits[0];
	if (!hit) {
		const others = elsewhere();
		if (others.length) return { problem: `This quote is not in ${source}. It is in: ${others.join("; ")}. If that is the source you mean, save the fact again with it.` };
		return { problem: opened.length
			? "The quote is not in the text read from this source so far. Copy the sentence exactly, or find it with get_search_content and findText. If the source does not say it, do not save it."
			: "No text from this source has been read in this session. Open it with fetch_content (then get_search_content if you fetched several urls), or look up its record, and save the fact again. Search result pages, summaries and research notes do not count." };
	}
	const known = quantities(quote), stated = quantities(claim);
	const missing = missingFrom(stated.filter((item) => !item.minor), known);
	if (missing.length) return { problem: `The quote does not state ${missing.join(", ")}. Use the figures, scale and currency as the source gives them, or quote the sentence that states them.` };
	const { entry, at } = hit;
	// A file in a cloned repository is cited by its public address, whichever path the agent gave.
	const cited = sourceKey(source).startsWith("file:") ? entry.source : source;
	const official = opened.find((text) => text.titleIsOfficial) ?? opened.find((text) => text.title);
	const published = official?.published ?? input.published;
	const fact: Fact = {
		id: factId({ claim, quote, source: cited }), claim, quote, source: cited,
		...(official?.title ? { title: official.title } : {}), ...(official?.authors?.length ? { authors: official.authors.slice(0, 3) } : {}),
		...(published ? { published } : {}), ...(input.kind ? { kind: input.kind } : {}),
		read_as: /arxiv\.org\/abs\//i.test(entry.source) && entry.readAs === "page" ? "abstract page" : entry.readAs,
		context: entry.text.slice(Math.max(0, at.start - CONTEXT), at.end + CONTEXT).replace(/\s+/g, " ").trim(),
		text_sha256: createHash("sha256").update(entry.text).digest("hex"), checked_at: new Date().toISOString(),
	};
	const minor = missingFrom(stated.filter((item) => item.minor), known);
	return { fact, ...(minor.length ? { note: `The quote does not contain ${minor.join(", ")} from the claim. Check that the source supports it.` } : {}) };
}

export function parseLedger(text: string): { facts: Map<string, Fact>; damaged: string[] } {
	const facts = new Map<string, Fact>(), damaged: string[] = [];
	for (const line of text.split("\n").filter((item) => item.trim())) {
		try {
			const fact = JSON.parse(line) as Fact;
			// The ID is derived from the content, so an entry changed by hand no longer matches it.
			if (fact.id === factId(fact)) facts.set(fact.id, fact);
			else damaged.push(fact.id ?? line.slice(0, 80));
		} catch { damaged.push(line.slice(0, 80)); }
	}
	return { facts, damaged };
}

const tagsIn = (text: string): string[] => [...text.matchAll(FACT_TAG)].flatMap((match) => match[1]!.split(/\s*[,;]\s*/));

/** Splits prose into sentences and keeps a tag that follows the full stop with its sentence. */
export function sentences(line: string): string[] {
	if (/^\s*\|/.test(line)) return [line];
	const parts = line.split(/(?<=[.!?][)"”*_]*(?:\s?\[F[^\]]*\])*)\s+(?=[\p{Lu}"“(*_[])/u);
	return parts.reduce<string[]>((all, part) => {
		const lead = /^(?:\[F[^\]]*\]\s*|\((?:not checked|our |unverified)[^)]*\)[.\s]*)+/i.exec(part)?.[0] ?? "";
		if (lead && all.length) all[all.length - 1] += ` ${lead.trim()}`;
		const rest = all.length ? part.slice(lead.length) : part;
		if (rest.trim()) all.push(rest);
		return all;
	}, []);
}

type Problem = { line: number; text: string; figures?: string[]; ids?: string[]; savedAs?: string[] };
export type DraftCheck = { problems: { unknownFacts: Problem[]; figuresWithoutFact: Problem[]; figuresNotInFact: Problem[] }; labelled: Problem[]; untagged: Problem[]; used: string[]; blocking: number };

export function checkDraft(markdown: string, facts: Map<string, Fact>): DraftCheck {
	const unknownFacts: Problem[] = [], figuresWithoutFact: Problem[] = [], figuresNotInFact: Problem[] = [], labelled: Problem[] = [], untagged: Problem[] = [];
	const used = new Set<string>();
	const quoted = new Map([...facts].map(([id, fact]) => [id, quantities(fact.quote)] as const));
	let fenced = false, section = "";
	for (const [index, line] of markdown.split("\n").entries()) {
		if (/^\s*(?:```|~~~)/.test(line)) { fenced = !fenced; continue; }
		const heading = /^#{1,6}\s+(.*)/.exec(line);
		if (heading) { section = heading[1]!; continue; }
		if (fenced || !line.trim() || /^(?:\d+\.\s*)?(?:sources|references|bibliography|also mentioned|removed unsupported)/i.test(section)) continue;
		for (const sentence of sentences(line)) {
			const row = { line: index + 1, text: sentence.trim().slice(0, 300) };
			const ids = tagsIn(sentence);
			for (const id of ids) used.add(id);
			const unknown = ids.filter((id) => !facts.has(id));
			if (unknown.length) unknownFacts.push({ ...row, ids: unknown });
			const stated = quantities(sentence).filter((item) => !item.minor);
			const missing = missingFrom(stated, ids.flatMap((id) => quoted.get(id) ?? []));
			if (OPEN_LABEL.test(sentence)) { if (missing.length || !ids.length) labelled.push({ ...row, ...(missing.length ? { figures: missing } : {}) }); continue; }
			if (missing.length) {
				// Suggest the facts that state the most of the missing figures.
				const wanted = stated.filter((item) => missing.includes(item.text));
				const matches = [...quoted].map(([id, known]) => ({ id, count: wanted.filter((item) => known.some((other) => sameQuantity(item, other))).length }));
				const best = Math.max(0, ...matches.map(({ count }) => count));
				const savedAs = best ? matches.filter(({ count }) => count === best).map(({ id }) => id).slice(0, 3) : [];
				(ids.length ? figuresNotInFact : figuresWithoutFact).push({ ...row, figures: missing, ...(ids.length ? { ids } : {}), ...(savedAs.length ? { savedAs } : {}) });
			} else if (!ids.length && sentence.replace(/[^\p{L}]/gu, "").length > 40 && !/^\s*\|/.test(sentence)) untagged.push(row);
		}
	}
	return { problems: { unknownFacts, figuresWithoutFact, figuresNotInFact }, labelled, untagged, used: [...used].filter((id) => facts.has(id)), blocking: unknownFacts.length + figuresWithoutFact.length + figuresNotInFact.length };
}

function link(source: string): string {
	const key = sourceKey(source);
	return key.startsWith("arxiv:") ? `https://arxiv.org/abs/${key.slice(6)}` : key.startsWith("doi:") ? `https://doi.org/${key.slice(4)}` : source;
}

/** Replaces fact IDs with numbered citations and builds Sources and the evidence file from the ledger. */
export function renderReport(markdown: string, facts: Map<string, Fact>): { report: string; evidence: string } {
	const lines = markdown.split("\n");
	const from = lines.findIndex((line) => /^#{1,6}\s*(?:\d+\.\s*)?(?:sources|references|bibliography)\b/i.test(line));
	if (from >= 0) {
		const next = lines.findIndex((line, index) => index > from && /^#{1,6}\s/.test(line));
		lines.splice(from, (next < 0 ? lines.length : next) - from);
	}
	const numbers = new Map<string, number>(), usedBy = new Map<string, Fact[]>();
	const body = lines.join("\n").replace(FACT_TAG, (_match, list: string) => {
		const cited = new Set<number>();
		for (const id of list.split(/\s*[,;]\s*/)) {
			const fact = facts.get(id);
			if (!fact) continue;
			const key = sourceKey(fact.source);
			if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
			usedBy.set(key, [...new Set([...(usedBy.get(key) ?? []), fact])]);
			cited.add(numbers.get(key)!);
		}
		return cited.size ? `[${[...cited].sort((a, b) => a - b).join(", ")}]` : "";
	}).replace(/(\[\d+(?:, \d+)*\])(?:\s*\1)+/g, "$1").trimEnd();
	const entries = [...usedBy].map(([key, list]) => {
		const named = list.find((fact) => fact.authors?.length) ?? list.find((fact) => fact.title) ?? list[0]!;
		const authors = named.authors?.length ? `${named.authors[0]}${named.authors.length > 1 ? " et al." : ""}` : "";
		const lead = [authors, named.published].filter(Boolean).join(", ");
		return { number: numbers.get(key)!, text: `${lead ? `${lead}. ` : ""}${named.title ?? "(untitled)"}. ${link(named.source)}`, list };
	});
	const cell = (text: string) => text.replace(/\s+/g, " ").replace(/\|/g, "\\|");
	const evidence = ["# Evidence", "", "Each quote below was matched by code against text fetched from the source. The match shows that the source contains these words, not that the claim interprets them correctly.",
		...entries.flatMap(({ number, text, list }) => ["", `## [${number}] ${text}`, "", "| Fact | Claim | Exact quote | Read as | Source type | Checked |", "|---|---|---|---|---|---|",
			...list.map((fact) => `| ${fact.id} | ${cell(fact.claim)} | "${cell(fact.quote)}" | ${fact.read_as} | ${cell(fact.kind ?? "")} | ${fact.checked_at.slice(0, 10)} |`)])].join("\n");
	return { report: `${body}\n\n## Sources\n\n${entries.map(({ number, text }) => `${number}. ${text}`).join("\n")}\n`, evidence: `${evidence}\n` };
}

/** A ledger that does not exist yet is empty. Any other read error must not look like an empty ledger. */
async function readLedger(path: string): Promise<string> {
	try { return await readFile(path, "utf8"); } catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
		throw error;
	}
}

export function registerFactLedgerTools(pi: ExtensionAPI): void {
	const texts = registerSourceCapture(pi);
	const at = (cwd: string | undefined, path: string) => resolve(cwd ?? process.cwd(), path.replace(/^@/, ""));
	const reply = (result: Record<string, unknown>) => ({ content: [{ type: "text" as const, text: formatText(result) }], details: result });

	pi.registerTool({
		name: "feynman_fact_save",
		label: "Save Facts",
		description: "Save findings to the fact ledger, each with the exact sentence that states it. Code accepts a finding only if the quote is in text read from that source in this session and contains the claim's figures. Returns a fact ID such as F1a2b3c to put after the claim in notes and drafts. If the quote is in another source you opened, the reply names it.",
		promptSnippet: "Save each finding with its exact quote and source; cite it by the returned fact ID.",
		parameters: Type.Object({
			ledger: Type.String({ description: "Ledger file, such as outputs/.drafts/<slug>-facts.jsonl. Facts are appended." }),
			facts: Type.Array(Type.Object({
				claim: Type.String({ description: "One finding in your own words, with the figures as the source gives them." }),
				quote: Type.String({ description: "The exact sentence from the source, copied from a tool result. Use … only for words you leave out." }),
				source: Type.String({ description: "The URL, DOI, arXiv ID, or data file you read it in." }),
				kind: Type.Optional(Type.String({ description: "Source type: peer-reviewed, preprint, official filing, official statistics, company statement, news, analysis, documentation, dataset." })),
				published: Type.Optional(Type.String({ description: "Publication date (YYYY-MM-DD, YYYY-MM or YYYY) if the page states one." })),
			}), { minItems: 1, maxItems: 40 }),
		}),
		async execute(_id, params, _signal, _onUpdate, ctx) {
			const path = at(ctx?.cwd, params.ledger);
			const existing = parseLedger(await readLedger(path)).facts;
			const saved: Record<string, unknown>[] = [], rejected: Record<string, unknown>[] = [];
			let lines = "";
			for (const input of params.facts) {
				const result = checkFact(texts, input);
				if ("problem" in result) { rejected.push({ claim: input.claim, source: input.source, problem: result.problem }); continue; }
				if (!existing.has(result.fact.id)) lines += `${JSON.stringify(result.fact)}\n`;
				existing.set(result.fact.id, result.fact);
				saved.push({ id: result.fact.id, claim: result.fact.claim, ...(result.note ? { note: result.note } : {}) });
			}
			if (lines) { await mkdir(dirname(path), { recursive: true }); await appendFile(path, lines); }
			return reply({ saved, rejected });
		},
	});

	pi.registerTool({
		name: "feynman_fact_check",
		label: "Check Draft Against Facts",
		description: "Check a Markdown draft that cites fact IDs such as [F1a2b3c]. Lists figures without a fact, figures that the cited fact's quote does not contain, and unknown IDs. With output, and once no problem is left, writes the finished report with numbered citations and Sources, plus an evidence file with every quote.",
		promptSnippet: "Check every figure in a draft against the saved facts, and build the finished report from it.",
		parameters: Type.Object({
			path: Type.String({ description: "Draft with fact IDs." }),
			ledger: Type.String({ description: "Ledger file, such as outputs/.drafts/<slug>-facts.jsonl." }),
			output: Type.Optional(Type.String({ description: "Finished report to write, such as outputs/<slug>.md. The evidence file is written next to it as <slug>.evidence.md." })),
		}),
		async execute(_id, params, _signal, _onUpdate, ctx) {
			const markdown = await readFile(at(ctx?.cwd, params.path), "utf8");
			const { facts, damaged } = parseLedger(await readLedger(at(ctx?.cwd, params.ledger)));
			const check = checkDraft(markdown, facts);
			const ok = check.blocking === 0;
			const written: string[] = [];
			if (params.output && at(ctx?.cwd, params.output) === at(ctx?.cwd, params.path)) throw new Error("output must differ from path: the draft with fact IDs is needed for later corrections.");
			if (ok && params.output) {
				const { report, evidence } = renderReport(markdown, facts);
				const reportPath = at(ctx?.cwd, params.output), evidencePath = reportPath.replace(/(?:\.md)?$/, ".evidence.md");
				await mkdir(dirname(reportPath), { recursive: true });
				await Promise.all([writeFile(reportPath, report), writeFile(evidencePath, evidence)]);
				written.push(reportPath, evidencePath);
			}
			return reply({
				ok, factsInLedger: facts.size, factsUsed: check.used.length, ...check.problems,
				labelledAsUnchecked: check.labelled, claimsWithoutFact: check.untagged.slice(0, 25), claimsWithoutFactTotal: check.untagged.length,
				...(damaged.length ? { damagedLedgerEntries: damaged } : {}),
				...(params.output ? { written: ok ? written : "Nothing was written. Fix the problems above first." } : {}),
				...(ok ? {} : { nextSteps: [
					"figuresNotInFact: the cited quote does not state this figure. Use the source's figure, or cite the fact that states it (savedAs lists facts with the same figure).",
					"figuresWithoutFact: open the source, save the fact with feynman_fact_save, and add its ID after the claim. If the cited source does not state it, search the other sources and the web for the figure before removing it.",
					"If a real source cannot be opened, keep the claim and add (not checked against the full text). For a number you worked out from cited facts, add (our calculation).",
				] }),
			});
		},
	});
}
