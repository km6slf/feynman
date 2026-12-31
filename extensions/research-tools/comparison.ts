import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import { amount } from "./calculations.js";
import { checkDraft, type Fact, parseLedger, type Quantity, quantities, sentences } from "./fact-ledger.js";
import { measuresIn, projectQuestion, topicWords } from "./figure-search.js";
import { formatText } from "./science-database-utils.js";

type Value = { subject: string; period: string; figure: string; fact: string };
export type Measure = { name: string; values: Value[]; shareOf?: string; notSameMeasure?: string };
export type Comparison = { subjects: string[]; text: string; problems: string[] };
type Cell = { number: number; shown: string; ids: string[]; operand: string; worked?: boolean };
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

/** "$99.6 billion + $35.8 billion" from two facts: the segments of a subject that gives no total. */
function readAll(figure: string, ids: string, facts: Map<string, Fact>): { cell?: Cell; parts: { figure: string; id: string }[]; unknown: string[] } {
	const known = [...ids.matchAll(/\bF[0-9a-f]{6}\b/g)].map(([id]) => id), unknown = known.length ? known.filter((id) => !facts.has(id)) : [ids];
	const written = figure.split(/\s\+\s/).map((part) => part.trim()), own = known.flatMap((id) => facts.get(id) ?? []);
	const parts = written.map((part, index) => ({ figure: part, id: (own.find((fact) => quantities(part).every((item) => quantities(`${fact.quote} ${fact.claim}`).some((other) => other.value === item.value))) ?? own[index] ?? own[0])?.id ?? "" }));
	if (unknown.length) return { parts, unknown };
	const cells = parts.map((part) => read(part.figure, facts.get(part.id)!));
	if (cells.some((cell) => !cell)) return { parts, unknown };
	if (cells.length === 1) return { cell: cells[0]!, parts, unknown };
	const first = cells[0]!, operand = cells.map((cell) => cell!.operand).join(" + "), used = [...new Set(parts.map(({ id }) => id))];
	const units = parts.map((part) => part.figure.replace(/[\d.,]+/, "#")), sum = cells.reduce((total, cell) => total + cell!.number, 0), digits = Math.max(...cells.map((cell) => cell!.operand.split(".")[1]?.length ?? 0));
	if (new Set(units).size > 1 || /%/.test(figure)) return { parts, unknown };
	const total = (sum / (first.number / Number(first.operand.replace(/,/g, "")))).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
	return { cell: { number: sum, shown: `${units[0]!.replace("#", total)} (our calculation from [${used.join(", ")}]: ${operand})`, ids: used, operand: `(${operand})`, worked: true }, parts, unknown };
}

/**
 * Writes the comparison of two or more subjects from saved facts: a table, and one or two sentences for each measure.
 * Agents copied figures correctly and then compared them wrongly: growth of one year "over two years", margins on two
 * bases, a quarter beside a year, or a lead in one measure that left out the other. Code does this part without mistakes.
 */
export function compare(given: Measure[], facts: Map<string, Fact>): Comparison {
	const all = [...new Set(given.flatMap(({ values }) => values.map(({ subject }) => subject)))];
	const measures = given.map((measure) => ({ ...measure, name: withoutSubject(measure.name, all), ...(measure.shareOf ? { shareOf: withoutSubject(measure.shareOf, all) } : {}) }));
	const problems: string[] = [], rows: Row[] = [], inputs: string[] = [];
	const subjects = [...new Set(measures.flatMap(({ values }) => values.map(({ subject }) => subject)))];
	const periods = [...new Set(measures.flatMap(({ values }) => values.map(({ period }) => period)))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
	if (subjects.length < 2) problems.push("A comparison needs figures of at least two subjects.");
	for (const period of periods) if (!/^(?:FY\s?)?(?:19|20)\d\d$/.test(period)) problems.push(`"${period}" is not a year. Write periods as FY2026 or 2026, and compare full years only.`);
	for (const { name, values, notSameMeasure } of measures) {
		const cells = new Map<string, Cell>(), kinds = new Set<boolean>();
		for (const { subject, period, figure, fact: id } of values) {
			const { cell, parts, unknown } = readAll(figure, id, facts);
			if (unknown.length) { problems.push(`${name}, ${subject} ${period}: no saved fact ${id}.`); continue; }
			if (!cell) { problems.push(`${name}, ${subject} ${period}: give one figure with its unit, such as "$297,247 million" or "8.4%", or segments of one unit as "$99.6 billion + $35.8 billion", not "${figure}".`); continue; }
			if (cells.has(key(subject, period))) problems.push(`${name}, ${subject} ${period}: two figures. Give one, or make two measures with different names.`);
			cells.set(key(subject, period), cell);
			kinds.add(/%/.test(figure));
			for (const part of parts) inputs.push(`${subject}'s ${lower(name)}: ${part.figure} in ${period} [${part.id}].`);
		}
		if (/\s[—–]\s|[(=]/.test(name) && (/\s[—–]\s|=|\bshare of\b|\bcomputed\b/i.test(name) || all.some((subject) => name.toLowerCase().includes(subject.toLowerCase())))) problems.push(`"${name}": give the measure a short name without the company or the calculation, such as "Operating income", and put all subjects that report it into that one measure.`);
		// "Digitally-enabled / e-commerce sales": 7% in one year and 11% in the next were two measures, and seemed to rise.
		if (/\s\/\s|\w\/\w{3,}|\bor\b/i.test(name)) problems.push(`"${name}" names two measures. Make a measure of each, with its own figures.`);
		// A table of total sales also has a row for online sales, so only the name tells what the measure is.
		if (/\b(?:digital\w*|e-?commerce|online)\b/i.test(name)) for (const subject of new Set(values.map((value) => value.subject))) {
			const own = values.filter((value) => value.subject === subject), about = own.map((value) => ({ value, text: [...value.fact.matchAll(/\bF[0-9a-f]{6}\b/g)].map(([id]) => `${facts.get(id)?.quote ?? ""} ${facts.get(id)?.claim ?? ""}`).join(" ") }));
			const digital = about.filter(({ text }) => /\bdigitally[- ]enabled\b/i.test(text)), online = about.filter(({ text }) => /\be-?commerce\b/i.test(text) && !/\bdigitally[- ]enabled\b/i.test(text));
			if (digital.length && online.length) problems.push(`${name}, ${subject}: ${list(digital.map(({ value }) => value.period))} is about digitally-enabled sales and ${list(online.map(({ value }) => value.period))} about e-commerce, which is a narrower measure. Look up the same measure for each year.`);
		}
		if (kinds.size > 1) problems.push(`${name}: amounts and percentages are mixed. Make a measure of each.`);
		rows.push({ name, rate: kinds.has(true), cells, ...(notSameMeasure ? { note: notSameMeasure } : {}) });
	}
	// Every figure goes through the checks of a draft: is it in the fact, for this company, this year and this measure?
	const found = checkDraft(inputs.join("\n"), facts).problems;
	for (const item of [...found.figuresNotInFact, ...found.unknownFacts, ...found.swappedLabels, ...found.wrongSubjects, ...found.wrongMeanings]) {
		problems.push(`${item.text} ${item.conflicts?.join(". ") ?? (item.names ? `The fact is not about ${item.names.join(", ")}` : item.columns ? `The table's columns say: ${item.columns}` : `The fact does not state this figure${item.savedAs?.length ? `. These do: ${item.savedAs.join(", ")}` : ""}`)}`);
	}
	for (const { name, shareOf } of measures.filter((measure) => measure.shareOf && measure.shareOf !== measure.name)) {
		const top = rows.find((row) => row.name === name)!, base = rows.find((row) => row.name === shareOf);
		if (!base || base.rate || top.rate) { problems.push(`${name}: shareOf must name another measure in amounts, such as "Net sales".`); continue; }
		const cells = new Map([...top.cells].flatMap(([at, cell]) => {
			const under = base.cells.get(at);
			if (!under?.number) return [];
			const number = cell.number / under.number * 100, ids = [...new Set([...cell.ids, ...under.ids])];
			return [[at, { number, shown: `${number.toFixed(2)}% (our calculation from [${ids.join(", ")}]: ${cell.operand} ÷ ${under.operand})`, ids: [], operand: "" }] as [string, Cell]];
		}));
		rows.splice(rows.indexOf(top) + 1, 0, { name: shareName(name, shareOf!), rate: true, cells });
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
			if (cells.some(Boolean)) table.push(`| ${row.name} | ${period} | ${cells.map((cell) => (cell ? `${cell.shown}${cell.ids.length && !cell.worked ? ` [${cell.ids.join(", ")}]` : ""}` : "–")).join(" | ")} |`);
			const grown = subjects.map((subject) => growth(row, subject, period));
			if (grown.some(Boolean)) table.push(`| ${row.name} growth | ${period} | ${grown.map((item) => item?.shown ?? "–").join(" | ")} |`);
		}
		const having = subjects.filter((subject) => periods.some((period) => row.cells.has(key(subject, period))));
		// "Walmart (Sam's Club U.S.)" is a part of "Walmart": beside its company it is shown and not ranked.
		const holders = having.filter((subject) => !isPart(subject, having));
		if (holders.length === 1) {
			const only = holders[0]!, grew = periods.flatMap((period) => { const item = growth(row, only, period); return item ? [`${signed(item.value)} in ${period}`] : []; });
			text.push(`- Only ${only} has figures for ${lower(row.name)} here, so there is no ranking.${grew.length ? ` The growth was ${list(grew)}.` : ""}`);
			continue;
		}
		const lines = row.note ? [`The figures for ${lower(row.name)} do not measure the same thing (${row.note}), so they are not ranked.`] : [
			...rank(row.name, row.rate ? "was" : "amounts", periods, holders, (subject, period) => row.cells.get(key(subject, period))?.number),
			...rank(row.name, "growth", periods, holders, (subject, period) => growth(row, subject, period)?.value),
			...(row.rate ? moved(row.name, periods, holders, (subject, period) => row.cells.get(key(subject, period))?.number) : []),
		];
		text.push(`- ${lines.length ? lines.join(" ") : `No year has a figure for ${lower(row.name)} for ${list(holders)} together, so there is no ranking.`}`);
	}
	return { subjects, problems, text: [...table, "", "What the table shows:", "", ...text, "", "Fiscal years with the same number can end in different months."].join("\n") };
}

/** "Walmart e-commerce net sales" in a table with a column for Walmart. */
const isPart = (subject: string, subjects: string[]) => subjects.some((item) => item !== subject && subject.startsWith(`${item} (`));

function withoutSubject(name: string, subjects: string[]): string {
	const subject = subjects.find((item) => new RegExp(`^${item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:['’]s)?\\s+\\S`, "i").test(name));
	const rest = subject ? name.slice(subject.length).replace(/^['’]s/, "").trim() : name;
	return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** "Operating income" and "Net sales" give "Operating margin on net sales". */
const shareName = (name: string, base: string) => { const kind = /^(operating|net|gross)\s+(?:income|profit)$/i.exec(name.trim())?.[1]; return kind ? `${kind} margin on ${lower(base)}` : `${name} as a share of ${lower(base)}`; };

/** "Net sales" inside a sentence, but "U.S. sales" and "EPS" as they are. */
const lower = (name: string) => (/^\p{Lu}[\p{Ll}-]/u.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name);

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
	const about = what === "growth" ? `${name} growth` : name;
	return [...by].map(([order, at]) => {
		const names = order.split("\n"), rest = list(names.slice(1));
		if (!order) return `${about}: the same for each in ${list(at)}.`;
		if (names.length > 2) return `${about} in ${list(at)}, from highest to lowest: ${names.join(", ")}.`;
		return what === "amounts" ? `${names[0]} had the larger ${lower(name)} in ${list(at)}, compared with ${rest}.` : `${about} was higher at ${names[0]} than at ${rest} in ${inYears(at, names)}.`;
	});
}

/** "From FY2025 to FY2026, the operating margin rose at Acme and fell at Bolt." */
function moved(name: string, periods: string[], subjects: string[], get: Get): string[] {
	const ways = subjects.flatMap((subject) => {
		const common = periods.filter((period) => subjects.every((item) => get(item, period) !== undefined)), own = common.length > 1 ? common : periods.filter((period) => get(subject, period) !== undefined), [from, to] = [own[0], own.at(-1)];
		if (!from || !to || from === to) return [];
		const change = get(subject, to)! - get(subject, from)!;
		return [{ span: `From ${from} to ${to}`, words: `${same(change, 0) ? "did not change" : change > 0 ? "rose" : "fell"} at ${subject}` }];
	});
	return [...new Set(ways.map(({ span }) => span))].map((span) => `${span}, ${lower(name)} ${list(ways.filter((way) => way.span === span).map(({ words }) => words))}.`);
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

const telling = (text: string) => topicWords(text.replace(/\b(?:e-?commerce|digital\w*|online)\b/gi, "online")).filter((word) => !/^(?:sales?|growth|income|revenues?|rates?|margins?|total|net)$/i.test(word));

/** What a reader would miss: measures of the question that were not given, and growth that one subject lacks. */
export function gaps(measures: Measure[], question: string): string[] {
	const names = measures.map(({ name }) => telling(name)), periods = [...new Set(measures.flatMap(({ values }) => values.map(({ period }) => period)))].sort();
	const missing = measuresIn(question).filter((measure) => telling(measure).length && !names.some((words) => telling(measure).some((word) => words.includes(word)))).map((measure) => `The question asks for "${measure}", and no measure covers it.`);
	const subjects = [...new Set(measures.flatMap(({ values }) => values.map(({ subject }) => subject)))];
	// "Walmart e-commerce net sales" is meant for one subject.
	const shared = measures.filter(({ name, values }) => !(new Set(values.map(({ subject }) => subject)).size === 1 && withoutSubject(name, subjects) !== name));
	const uneven = shared.flatMap(({ name, values }) => periods.flatMap((period) => {
		const has = subjects.filter((subject) => values.some((value) => value.subject === subject && value.period === period)), lacks = subjects.filter((subject) => !has.includes(subject) && !isPart(subject, subjects));
		return has.length && lacks.length ? [`${name}: ${period} has a figure for ${list(has)} and none for ${list(lacks)}.`] : [];
	}));
	return [...missing, ...uneven];
}

/** The figures that code worked out, with the facts behind them. A text may repeat them beside the same facts, also rounded. */
export function workedOut(text: string): { quantity: Quantity; ids: string[] }[] {
	return [...text.matchAll(/([$€£¥]?\d[\d.,]*(?:\s?%|\s?[A-Za-z]+)?) \(our calculation from \[([^\]]+)\]/g)].flatMap((match) => quantities(match[1]!).slice(0, 1).map((quantity) => ({ quantity, ids: match[2]!.split(", ") })));
}

/** The files of a comparison stand beside the fact ledger. */
export const comparisonPath = (ledger: string): string => ledger.replace(/(?:-facts)?\.jsonl$/, "-comparison.json");

export async function savedComparison(ledger: string): Promise<Comparison | undefined> {
	try { return JSON.parse(await readFile(comparisonPath(ledger), "utf8")) as Comparison; } catch { return undefined; }
}

export function registerComparison(pi: ExtensionAPI): void {
	const told = new Set<string>();
	pi.registerTool({
		name: "feynman_compare",
		label: "Compare Subjects From Facts",
		description: "Writes the comparison of two or more companies, products or groups from saved facts: a table with growth rates and shares worked out by code, and sentences that say who is higher and what rose or fell. Give each measure once, for every subject and full year.",
		promptSnippet: "Let code write the comparison of two or more subjects from saved facts, before you draft.",
		parameters: Type.Object({
			ledger: Type.String({ description: "Ledger file, such as outputs/.drafts/<slug>-facts.jsonl." }),
			measures: Type.Array(Type.Object({
				name: Type.String({ description: "What is measured, with its basis, such as \"Net sales\" or \"Comparable sales, with fuel\". Make two measures when one subject gives amounts and the other only rates." }),
				values: Type.Array(Type.Object({
					subject: Type.String({ description: "Short name, the same in every measure." }),
					period: Type.String({ description: "Full year, such as FY2026." }),
					figure: Type.String({ description: "One figure with its unit, as in the fact: \"$297,247 million\" or \"8.4%\". Segments without a total: \"$99.6 billion + $35.8 billion\"." }),
					fact: Type.String({ description: "ID of the fact that states it, such as F1a2b3c. For segments, the IDs with commas." }),
				})),
				shareOf: Type.Optional(Type.String({ description: "Name of another measure, to add the share of it. For operating income, \"Net sales\" gives the operating margin on the same basis for each subject." })),
				notSameMeasure: Type.Optional(Type.String({ description: "Only when the subjects define the measure differently: how the definitions differ. The figures are then shown but not ranked." })),
			})),
		}),
		async execute(_id, params, _signal, _onUpdate, ctx) {
			const ledger = resolve(ctx?.cwd ?? process.cwd(), params.ledger);
			const { facts } = parseLedger(await readFile(ledger, "utf8"));
			const result = compare(params.measures, facts), path = comparisonPath(ledger);
			// Told once for each comparison: a subject may not publish the figure.
			const missing = result.problems.length || told.has(path) ? [] : gaps(params.measures, projectQuestion(ctx?.cwd ?? process.cwd()));
			if (missing.length) told.add(path);
			if (!result.problems.length) {
				await mkdir(dirname(path), { recursive: true });
				await writeFile(path, JSON.stringify(result));
			}
			const reply = result.problems.length
				? { ok: false, problems: result.problems, action: "Nothing was written. Correct these values, or save the missing figure with feynman_fact_save, and call this tool again with all measures." }
				: { ok: true, ...(missing.length ? { incomplete: { missing, action: "Look in the ledger for these figures, also as segments that add up to a total. Save what the sources state with feynman_fact_save, and call this tool once more with all measures. If a source does not state a figure, leave it out." } } : {}), comparison: result.text, action: "Code puts this text into the draft, as the section \"Comparison by figures\", and keeps it there. Do not write that section or these tables yourself. Elsewhere, describe each subject by itself, or repeat a sentence of this text word for word. Do not say in your own words who is higher, faster or larger." };
			return { content: [{ type: "text" as const, text: formatText(reply) }], details: reply };
		},
	});
}
