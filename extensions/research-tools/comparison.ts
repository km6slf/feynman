import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import { amount } from "./calculations.js";
import { checkDraft, type Fact, parseLedger, type Quantity, quantities, sentences } from "./fact-ledger.js";
import { formatText } from "./science-database-utils.js";

type Value = { subject: string; period: string; figure: string; fact: string };
export type Measure = { name: string; values: Value[]; shareOf?: string; notSameMeasure?: string };
export type Comparison = { subjects: string[]; text: string; problems: string[] };
type Cell = { number: number; shown: string; ids: string[]; operand: string };
type Row = { name: string; rate: boolean; cells: Map<string, Cell>; note?: string };

const key = (subject: string, period: string) => `${subject}\n${period}`;
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const signed = (value: number) => `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(1)}%`;
const same = (left: number, right: number) => Math.abs(left - right) < 1e-9;

/** "$297,247 million", or "297,247" from a table in millions. */
function read(figure: string, fact: Fact): Cell | undefined {
	const items = quantities(figure).filter((item) => !item.minor), item = items[0];
	if (!item || items.length > 1) return undefined;
	const full: Quantity = item.unit || !fact.scale ? item : { ...item, unit: fact.scale }, rate = item.unit === "%";
	const negative = /^\s*[(−–-]\s*[$€£¥]?\s*\d/.test(figure);
	const number = (rate ? Number(item.value) : amount(full)) * (negative ? -1 : 1);
	return Number.isFinite(number) ? { number, shown: figure.trim(), ids: [fact.id], operand: /\d+(?:,\d{3})*(?:\.\d+)?/.exec(item.text)?.[0] ?? item.value } : undefined;
}

/**
 * Writes the comparison of two or more subjects from saved facts: a table, and one or two sentences for each measure.
 * Agents copied figures correctly and then compared them wrongly: growth of one year "over two years", margins on two
 * bases, a quarter beside a year, or a lead in one measure that left out the other. Code does this part without mistakes.
 */
export function compare(measures: Measure[], facts: Map<string, Fact>): Comparison {
	const problems: string[] = [], rows: Row[] = [], inputs: string[] = [];
	const subjects = [...new Set(measures.flatMap(({ values }) => values.map(({ subject }) => subject)))];
	const periods = [...new Set(measures.flatMap(({ values }) => values.map(({ period }) => period)))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
	if (subjects.length < 2) problems.push("A comparison needs figures of at least two subjects.");
	for (const period of periods) if (!/^(?:FY\s?)?(?:19|20)\d\d$/.test(period)) problems.push(`"${period}" is not a year. Write periods as FY2026 or 2026, and compare full years only.`);
	for (const { name, values, notSameMeasure } of measures) {
		const cells = new Map<string, Cell>(), kinds = new Set<boolean>();
		for (const { subject, period, figure, fact: id } of values) {
			const fact = facts.get(id.replace(/[[\]\s]/g, "")), cell = fact && read(figure, fact);
			if (!fact) { problems.push(`${name}, ${subject} ${period}: no saved fact ${id}.`); continue; }
			if (!cell) { problems.push(`${name}, ${subject} ${period}: give one figure with its unit, such as "$297,247 million" or "8.4%", not "${figure}".`); continue; }
			if (cells.has(key(subject, period))) problems.push(`${name}, ${subject} ${period}: two figures. Give one, or make two measures with different names.`);
			cells.set(key(subject, period), cell);
			kinds.add(/%/.test(figure));
			inputs.push(`${subject}'s ${name.charAt(0).toLowerCase()}${name.slice(1)}: ${figure} in ${period} [${fact.id}].`);
		}
		if (kinds.size > 1) problems.push(`${name}: amounts and percentages are mixed. Make a measure of each.`);
		rows.push({ name, rate: kinds.has(true), cells, ...(notSameMeasure ? { note: notSameMeasure } : {}) });
	}
	// Every figure goes through the checks of a draft: is it in the fact, for this company, this year and this measure?
	const found = checkDraft(inputs.join("\n"), facts).problems;
	for (const item of [...found.figuresNotInFact, ...found.unknownFacts, ...found.swappedLabels, ...found.wrongSubjects, ...found.wrongMeanings]) {
		problems.push(`${item.text} ${item.conflicts?.join(". ") ?? (item.names ? `The fact is not about ${item.names.join(", ")}` : item.columns ? `The table's columns say: ${item.columns}` : `The fact does not state this figure${item.savedAs?.length ? `. These do: ${item.savedAs.join(", ")}` : ""}`)}`);
	}
	for (const { name, shareOf } of measures.filter((measure) => measure.shareOf)) {
		const top = rows.find((row) => row.name === name)!, base = rows.find((row) => row.name === shareOf);
		if (!base || base.rate || top.rate) { problems.push(`${name}: shareOf must name another measure in amounts, such as "Net sales".`); continue; }
		const cells = new Map([...top.cells].flatMap(([at, cell]) => {
			const under = base.cells.get(at);
			if (!under?.number) return [];
			const number = cell.number / under.number * 100, ids = [...new Set([...cell.ids, ...under.ids])];
			return [[at, { number, shown: `${number.toFixed(2)}% (our calculation from [${ids.join(", ")}]: ${cell.operand} ÷ ${under.operand})`, ids: [], operand: "" }] as [string, Cell]];
		}));
		rows.splice(rows.indexOf(top) + 1, 0, { name: `${name} as a share of ${lower(shareOf!)}`, rate: true, cells });
	}
	if (problems.length) return { subjects, text: "", problems };

	const growth = (row: Row, subject: string, period: string): { value: number; shown: string } | undefined => {
		const now = row.cells.get(key(subject, period)), before = row.cells.get(key(subject, periods[periods.indexOf(period) - 1] ?? ""));
		if (row.rate || !now || !before || before.number <= 0) return undefined;
		const value = (now.number / before.number - 1) * 100, ids = [...new Set([...before.ids, ...now.ids])];
		return { value, shown: `${signed(value)} (our calculation from [${ids.join(", ")}]: ${now.operand} ÷ ${before.operand} − 1)` };
	};
	const table = [`| Measure | Period | ${subjects.join(" | ")} |`, `|---|---|${subjects.map(() => "---|").join("")}`], text: string[] = [];
	for (const row of rows) {
		for (const period of periods) {
			const cells = subjects.map((subject) => row.cells.get(key(subject, period)));
			if (cells.some(Boolean)) table.push(`| ${row.name} | ${period} | ${cells.map((cell) => (cell ? `${cell.shown}${cell.ids.length ? ` [${cell.ids.join(", ")}]` : ""}` : "–")).join(" | ")} |`);
			const grown = subjects.map((subject) => growth(row, subject, period));
			if (grown.some(Boolean)) table.push(`| Growth of ${lower(row.name)} | ${period} | ${grown.map((item) => item?.shown ?? "–").join(" | ")} |`);
		}
		const lines = row.note ? [`The figures for ${lower(row.name)} do not measure the same thing (${row.note}), so they are not ranked.`] : [
			...rank(row.name, row.rate ? "was" : "amounts", periods, subjects, (subject, period) => row.cells.get(key(subject, period))?.number),
			...rank(row.name, "growth", periods, subjects, (subject, period) => growth(row, subject, period)?.value),
			...(row.rate ? moved(row.name, periods, subjects, (subject, period) => row.cells.get(key(subject, period))?.number) : []),
		];
		text.push(`- ${lines.length ? lines.join(" ") : `No year has a figure for ${lower(row.name)} for every subject, so there is no ranking.`}`);
	}
	return { subjects, problems, text: [...table, "", "What the table shows:", "", ...text, "", "Fiscal years with the same number can end in different months."].join("\n") };
}

/** "Net sales" inside a sentence, but "U.S. sales" and "EPS" as they are. */
const lower = (name: string) => (/^\p{Lu}\p{Ll}/u.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name);

type Get = (subject: string, period: string) => number | undefined;

/** Each sentence names its measure, so that a report can repeat it alone. */
function rank(name: string, what: "was" | "amounts" | "growth", periods: string[], subjects: string[], get: Get): string[] {
	const by = new Map<string, string[]>();
	// The size of an amount is compared in the newest year only.
	const full = periods.filter((period) => subjects.every((subject) => get(subject, period) !== undefined));
	for (const period of what === "amounts" ? full.slice(-1) : full) {
		const order = [...subjects].sort((a, b) => get(b, period)! - get(a, period)!), top = get(order[0]!, period)!;
		const digits = what === "growth" ? 1 : 2, shown = (subject: string) => get(subject, period)!.toFixed(digits);
		const first = what !== "amounts" && shown(order[0]!) === shown(order[1]!) || same(top, get(order[1]!, period)!) ? "" : order.join("\n");
		by.set(first, [...(by.get(first) ?? []), period]);
	}
	const unit = (value: number) => (what === "growth" ? signed(value) : `${Number(value.toFixed(2))}%`);
	const inYears = (at: string[], names: string[]) => list(at.map((period) => `${period} (${names.map((name) => unit(get(name, period)!)).join(" against ")})`));
	const about = `${what === "growth" ? "Growth of" : what === "amounts" ? "The amount of" : "The figure for"} ${lower(name)}`;
	return [...by].map(([order, at]) => {
		const names = order.split("\n"), rest = list(names.slice(1));
		if (!order) return `${about} was the same in ${list(at)}.`;
		if (names.length > 2) return `${about} in ${list(at)}, from highest to lowest: ${names.join(", ")}.`;
		return what === "amounts" ? `${about} was larger at ${names[0]} than at ${rest} in ${list(at)}.` : `${about} was higher at ${names[0]} than at ${rest} in ${inYears(at, names)}.`;
	});
}

/** "From FY2025 to FY2026, the operating margin rose at Acme and fell at Bolt." */
function moved(name: string, periods: string[], subjects: string[], get: Get): string[] {
	const ways = subjects.flatMap((subject) => {
		const own = periods.filter((period) => get(subject, period) !== undefined), [from, to] = [own[0], own.at(-1)];
		if (!from || !to || from === to) return [];
		const change = get(subject, to)! - get(subject, from)!;
		return [{ span: `From ${from} to ${to}`, words: `${same(change, 0) ? "did not change" : change > 0 ? "rose" : "fell"} at ${subject}` }];
	});
	return [...new Set(ways.map(({ span }) => span))].map((span) => `${span}, the figure for ${lower(name)} ${list(ways.filter((way) => way.span === span).map(({ words }) => words))}.`);
}

const RANKS = /\b(?:faster|slower|higher|lower|larger|smaller|bigger|greater|stronger|weaker|steadier|thinner|wider|richer|better|worse|outpac\w+|outgr\w+|exceed\w*|surpass\w*|lead(?:s|ing)?|lag\w*|ahead of|behind|clearest|stands? out|superior|more than|less than|twice|double)\b/i;

const bare = (text: string) => text.replace(/\[[^\]]*\]|\*+|^[-•\s]+/g, " ").replace(/\s+([.,;:])/g, "$1").replace(/\s+/g, " ").trim().toLowerCase();

/** Rankings that an agent added to the comparison that code wrote. A sentence of that comparison may be repeated word for word. */
export function ownRankings(markdown: string, { subjects, text }: Pick<Comparison, "subjects" | "text">): string[] {
	const lines = text.split("\n").map(bare).filter(Boolean);
	const short = subjects.map((subject) => subject.split(/\s/)[0]!.toLowerCase()), added: string[] = [];
	for (const line of ownText(markdown).split("\n").filter((entry) => !/^\s*(?:#|\|)/.test(entry))) for (const sentence of sentences(line)) {
		const plain = bare(sentence), named = short.filter((name) => plain.includes(name)).length;
		const lead = short.some((name) => bare(line).startsWith(name)) && /\b(?:faster|slower|larger|smaller|stronger|weaker|steadier)\b/i.test(plain) && !/\bthan (?:in|a year|the (?:year|prior))/.test(plain);
		if ((named > 1 && RANKS.test(plain) || lead) && !lines.some((entry) => entry.includes(plain))) added.push(sentence.trim());
	}
	return added;
}

const HEADING = "## Comparison by figures";
/** The section, from its heading to the next one. */
const section = (lines: string[]): [number, number] => {
	const from = lines.findIndex((line) => line.trim().toLowerCase() === HEADING.toLowerCase()), next = lines.findIndex((line, index) => index > from && /^#{1,2}\s/.test(line));
	return [from, from < 0 || next < 0 ? lines.length : next];
};

/** Code owns this section: it puts the text in, after the summary, and undoes changes. */
export function placeComparison(markdown: string, text: string): string {
	const lines = markdown.split("\n"), [from, to] = section(lines), block = [HEADING, "", ...text.split("\n"), ""];
	if (from >= 0) return [...lines.slice(0, from), ...block, ...lines.slice(to)].join("\n");
	const headings = lines.flatMap((line, index) => (/^##\s/.test(line) ? [index] : [])), at = headings[1] ?? lines.length;
	return [...lines.slice(0, at), ...(at === lines.length ? [""] : []), ...block, ...lines.slice(at)].join("\n");
}

/** The text with that section empty, for checks of what the agent wrote. Line numbers stay. */
export function ownText(markdown: string): string {
	const lines = markdown.split("\n"), [from, to] = section(lines);
	return from < 0 ? markdown : lines.map((line, index) => (index >= from && index < to ? "" : line)).join("\n");
}

/** A question such as "compare A and B as investments". */
export const asksToCompare = (question: string): boolean => /\b(?:compar\w+|versus|vs\.?)(?=\s)/i.test(question);

/** The files of a comparison stand beside the fact ledger. */
export const comparisonPath = (ledger: string): string => ledger.replace(/(?:-facts)?\.jsonl$/, "-comparison.json");

export async function savedComparison(ledger: string): Promise<Comparison | undefined> {
	try { return JSON.parse(await readFile(comparisonPath(ledger), "utf8")) as Comparison; } catch { return undefined; }
}

export function registerComparison(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "feynman_compare",
		label: "Compare Subjects From Facts",
		description: "Writes the comparison of two or more companies, products or groups from saved facts: a table with growth rates and shares worked out by code, and sentences that say who is higher and what rose or fell. Give each measure once, for every subject and full year.",
		promptSnippet: "Let code write the comparison of two or more subjects from saved facts, before you draft.",
		parameters: Type.Object({
			ledger: Type.String({ description: "Ledger file, such as outputs/.drafts/<slug>-facts.jsonl." }),
			measures: Type.Array(Type.Object({
				name: Type.String({ description: "What is measured, with its basis, such as \"Net sales\" or \"Comparable sales, with fuel\"." }),
				values: Type.Array(Type.Object({
					subject: Type.String({ description: "Short name, the same in every measure." }),
					period: Type.String({ description: "Full year, such as FY2026." }),
					figure: Type.String({ description: "One figure with its unit, as in the fact: \"$297,247 million\" or \"8.4%\"." }),
					fact: Type.String({ description: "ID of the fact that states it, such as F1a2b3c." }),
				})),
				shareOf: Type.Optional(Type.String({ description: "Name of another measure, to add the share of it. For operating income, \"Net sales\" gives the operating margin on the same basis for each subject." })),
				notSameMeasure: Type.Optional(Type.String({ description: "Only when the subjects define the measure differently: how the definitions differ. The figures are then shown but not ranked." })),
			})),
		}),
		async execute(_id, params, _signal, _onUpdate, ctx) {
			const ledger = resolve(ctx?.cwd ?? process.cwd(), params.ledger);
			const { facts } = parseLedger(await readFile(ledger, "utf8"));
			const result = compare(params.measures, facts), path = comparisonPath(ledger);
			if (!result.problems.length) {
				await mkdir(dirname(path), { recursive: true });
				await writeFile(path, JSON.stringify(result));
			}
			const reply = result.problems.length
				? { ok: false, problems: result.problems, action: "Nothing was written. Correct these values, or save the missing figure with feynman_fact_save, and call this tool again with all measures." }
				: { ok: true, comparison: result.text, action: "Code puts this text into the draft, as the section \"Comparison by figures\", and keeps it there. Do not write that section or these tables yourself. Elsewhere, describe each subject by itself, or repeat a sentence of this text word for word. Do not say in your own words who is higher, faster or larger." };
			return { content: [{ type: "text" as const, text: formatText(reply) }], details: reply };
		},
	});
}
