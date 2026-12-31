import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type CompanyFilings, filingsForQuestion, showFilings } from "./company-filings.js";
import { asksToCompare, placeComparison, savedComparison } from "./comparison.js";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

export const QUESTION_HEADING = "## The user's question, word for word";
const NUMBERS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const SEVERAL = /\b(two|three|four|five|six|seven|eight|nine|ten|[2-9]|10)\s+(?:(?:most|recent|latest|last|past|previous|full|complete|completed|consecutive|fiscal|financial|calendar)\s+){1,5}(years?|quarters?)\b|\b(?:last|past|previous|latest)\s+(two|three|four|five|six|seven|eight|nine|ten|[2-9]|10)\s+(?:(?:full|complete|completed|consecutive|fiscal|financial|calendar)\s+){0,3}(years?|quarters?)\b/i;
/** Only when the clause that ends in "if available" is about a period: "FY2025 figures if available", not "FY2025 sales, by region if available". */
const OPTIONAL = /\b(?:FY\s?\d{2,4}|(?:19|20)\d\d|Q[1-4]|(?:prior|previous|earlier)[- ](?:fiscal )?(?:years?|quarters?))\b[^.,;:()—]{0,60}\b(?:(?:if|where) (?:(?:(?:easily|readily|also|otherwise)\s+)?(?:available|reported|given|stated)|(?:it is |they are )?(?:easy|convenient))|where (?:the )?(?:\w+ )?(?:releases?|filings?|reports?|sources?) (?:gives?|reports?|states?) (?:it|them))\b/i;
/** One year where the question names several. */
const SINGLE = /\bin (?:its|their|the|each)(?: company's)? (?:most recent|latest|last)(?: (?:full|complete|completed|fiscal|financial))* year\b/i;
const GUESS = /\b(?:does|do) not (?:\w+ )?(?:have|charge|offer|sell|report|disclose)\b|\b(?:does|do)n't (?:have|charge|offer|sell|report|disclose)\b|\bha(?:s|ve) no\b/i;

/** "two most recent full fiscal years" gives 2 and the words themselves. */
export function periodsAsked(question: string): { count: number; words: string } | undefined {
	const match = SEVERAL.exec(question);
	if (!match) return undefined;
	const number = (match[1] ?? match[3])!.toLowerCase();
	return { count: NUMBERS[number] ?? Number(number), words: match[0] };
}

const yearsIn = (text: string) => new Set([...text.matchAll(/\b(?:FY\s?|fiscal (?:year )?)((?:20)?\d\d)\b/gi)].map((match) => match[1]!.slice(-2)));

/** What a plan or brief leaves out of the question, or states without having looked. */
export function planProblems(question: string, text: string): string[] {
	const own = text.split(QUESTION_HEADING)[0]!, asked = periodsAsked(question), problems: string[] = [];
	const lines = own.split("\n").map((line) => line.trim()).filter((line) => line && !line.includes(question));
	if (asked && /year/i.test(asked.words)) {
		const years = yearsIn(lines.join("\n"));
		if (years.size && years.size < asked.count) problems.push(`The question asks for the ${asked.words}, but this file names only ${[...years].map((year) => `FY20${year}`).join(", ")}. Ask for every item in each of the ${asked.count} periods.`);
	}
	if (asked && /year/i.test(asked.words)) {
		// "FY2026 comparable sales", "FY2026 online growth": the other year is in the introduction, and nobody looks for it.
		const single = lines.filter((line) => /^(?:\d+[.)]|[-*•])\s/.test(line) && yearsIn(line).size === 1 && !/https?:|\b(?:prior|previous|earlier|both|each|every|versus|vs|ended|10-K|release|filing)\b/i.test(line));
		if (single.length > 2 && new Set(single.flatMap((line) => [...yearsIn(line)])).size === 1) problems.push(`The question asks for the ${asked.words}, but these items ask for one: ${single.slice(0, 4).map((line) => `"${line.slice(0, 90)}"`).join(", ")}. Name each of the ${asked.count} periods in every item, also for growth rates and risks.`);
	}
	if (asked) for (const line of lines) {
		if (/year/i.test(asked.words) && SINGLE.test(line)) problems.push(`The question asks for the ${asked.words}, but this asks for one: "${line.slice(0, 200)}". Ask for each of the ${asked.count} periods.`);
		if (OPTIONAL.test(line)) problems.push(`A period that the question asks for is not optional: "${line.slice(0, 200)}". Ask for it, and for a statement of where it was searched when it is not found.`);
	}
	for (const line of lines) {
		if (GUESS.test(line)) problems.push(`This states that something does not exist before the research: "${line.slice(0, 200)}". Write it as a question.`);
	}
	return problems;
}

/** Puts the exact question at the end of each plan and researcher brief, because other words can lose part of it. */
export function withQuestion(question: string, brief: string, whole = false, companies: CompanyFilings[] = []): string {
	const own = brief.split(QUESTION_HEADING)[0]!.trimEnd(), asked = periodsAsked(question);
	// A brief for one company gets its filings, and a plan gets all.
	const first = (name: string) => name.split(/\s/)[0]!.toLowerCase(), about = (text: string) => companies.filter(({ company }) => text.toLowerCase().includes(first(company.name)));
	// File names in a brief contain the slug, which names every company. The title names its own.
	const title = about(/^#\s.*/m.exec(own)?.[0] ?? ""), named = title.length ? title : about(own.replace(/\S*[/_]\S*|\S*-\S*-\S*/g, " "));
	const filings = companies.length ? `\n\nThese are the official documents, from the filing list of the U.S. Securities and Exchange Commission. They exist. Open them by address with fetch_content instead of searching for them. Leave out a company that the question does not mean. For other companies or years, use feynman_company_filings.\n\n${(whole || !named.length ? companies : named).map(showFilings).join("\n\n")}` : "";
	const periods = asked && !whole ? `\n\nThe question names ${asked.count} periods: the ${asked.words}. Every item needs its own figure for each of them, side by side: amounts, growth rates and margins. A growth rate for the earlier period is in that period's own release or annual report, so open that too. List the risks of each period's annual report.` : "";
	return `${own}\n\n${QUESTION_HEADING}\n\n${question}\n\n${whole ? "The report must cover every item in this question, for every subject and period it names." : "Answer your part of this question in full: every item, for every period it names. Where the brief above asks for less, or says that something does not exist, follow the question and the sources instead."}${periods}${filings}\n`;
}

const UNFINISHED = /\bnot (?:yet )?(?:extracted|captured|collected|gathered|retrieved|looked up|fetched)\b/i;

/** Lines of a draft that admit a missing search, such as "FY2025 growth: not extracted". */
export const unfinished = (draft: string): string[] => draft.split("\n").map((line) => line.trim()).filter((line) => !line.startsWith("#") && UNFINISHED.test(line) && !/\bsearched\b/i.test(line));

/** Researchers of a workflow that get their whole task in one line. The question, the periods and the filings are added to brief files only. */
export function withoutBrief(workflow: string): string[] {
	const items = [...workflow.matchAll(/\{[^{}]*\bagent:\s*["'`]researcher["'`][^{}]*\}/g)].map((match) => match[0]);
	return items.filter((item) => !/-T\d+\.md\b/.test(item)).map((item, index) => /\bkey:\s*["'`]([^"'`]+)/.exec(item)?.[1] ?? `item ${index + 1}`);
}

export function registerPlanCheck(pi: ExtensionAPI, env: NodeJS.ProcessEnv = process.env, findFilings: (question: string, years: number) => Promise<CompanyFilings[]> = filingsForQuestion): void {
	if (env.PI_SUBAGENT_CHILD === "1") return;
	let question = "", since = 0, filings: Promise<CompanyFilings[]> = Promise.resolve([]);
	const seen = new Map<string, string>();
	let shown = false;
	// The web search failed, and the agent spent nine minutes in raw files of the SEC and planned for the wrong years.
	pi.on("tool_result", async (event) => {
		if (!question || shown || event.toolName !== "web_search") return undefined;
		const known = await filings;
		if (!known.length || shown) return undefined;
		shown = true;
		return { content: [...event.content, { type: "text" as const, text: `[Feynman] These official documents are known already, from the filing list of the U.S. Securities and Exchange Commission. The newest annual report shows which fiscal years are the latest. Write the plan with these years now. The researchers open the documents with fetch_content; you do not need to read them for the plan.\n\n${known.map(showFilings).join("\n\n")}` }] };
	});
	pi.on("input", (event) => {
		// Later replies such as "yes" or "continue" keep the question.
		const asked = /^\/(?:deepresearch|lit)\s+(\S[\s\S]*)$/.exec(event.text.trim())?.[1];
		if (asked) { question = asked.trim(); since = Date.now(); seen.clear(); shown = false; filings = findFilings(question, Math.min(6, periodsAsked(question)?.count ?? 2)).catch(() => []); }
	});
	pi.on("tool_result", async (event, ctx) => {
		if (!question || !/^(?:bash|write|edit)$/.test(event.toolName)) return undefined;
		const dir = resolve(ctx.cwd, "outputs", ".plans"), notes: string[] = [];
		for (const name of (await readdir(dir).catch(() => [])).filter((entry) => entry.endsWith(".md"))) {
			const path = resolve(dir, name);
			// Plans of earlier runs belong to other questions.
			if (((await stat(path).catch(() => undefined))?.mtimeMs ?? 0) < since - 2000) continue;
			let text = await readFile(path, "utf8").catch(() => "");
			if (!text || seen.get(path) === text) continue;
			const whole = !/-T\d+\.md$/.test(name);
			const complete = withQuestion(question, text, whole, await filings);
			if (text !== complete) {
				text = complete;
				await writeFile(path, text);
			}
			seen.set(path, text);
			const problems = planProblems(question, text);
			if (problems.length) notes.push(`[Feynman] Correct outputs/.plans/${name} before you start the researchers:\n- ${problems.join("\n- ")}`);
		}
		for (const name of (await readdir(dir).catch(() => [])).filter((entry) => entry.endsWith("-workflow.js"))) {
			const path = resolve(dir, name);
			if (((await stat(path).catch(() => undefined))?.mtimeMs ?? 0) < since - 2000) continue;
			const text = await readFile(path, "utf8").catch(() => "");
			if (!text || seen.get(path) === text) continue;
			seen.set(path, text);
			const missing = withoutBrief(text);
			if (missing.length) notes.push(`[Feynman] Do not start outputs/.plans/${name} yet. These researchers have no brief: ${missing.join(", ")}. Write one file for each, ${name.replace(/-workflow\.js$/, "-T1.md")} and so on in outputs/.plans/, with its questions, its documents and the paths of its notes and fact ledger. Then name that file in the researcher's task in the workflow.`);
		}
		const drafts = resolve(ctx.cwd, "outputs", ".drafts");
		for (const name of (await readdir(drafts).catch(() => [])).filter((entry) => entry.endsWith("-draft.md"))) {
			const path = resolve(drafts, name);
			if (((await stat(path).catch(() => undefined))?.mtimeMs ?? 0) < since - 2000) continue;
			let text = await readFile(path, "utf8").catch(() => "");
			if (seen.get(path) === text) continue;
			const compared = await savedComparison(path.replace(/-draft\.md$/, "-facts.jsonl"));
			if (compared && text !== placeComparison(text, compared.text)) await writeFile(path, text = placeComparison(text, compared.text));
			seen.set(path, text);
			if (!compared && asksToCompare(question)) notes.push(`[Feynman] The question asks for a comparison, and ${name} has none from code. Run feynman_compare now with each measure for every subject and full year, before you start the verifier. Then take your own rankings of the subjects out of the text.`);
			const open = unfinished(text);
			if (open.length) notes.push(`[Feynman] outputs/.drafts/${name} lists things that were not looked up:\n- ${open.map((line) => line.slice(0, 240)).join("\n- ")}\nThe question was: ${question}\nFind each one that the question asks for before you start the verifier: open the filing or paper that covers that period, save the fact, and correct the draft. An annual report also gives the earlier years.`);
		}
		return notes.length ? { content: [...event.content, { type: "text" as const, text: notes.join("\n") }] } : undefined;
	});
}
