import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import { withoutCited } from "./also-mentioned.js";
import { takeRecommended } from "./recommended.js";
import { formatText } from "./science-database-utils.js";
import { amount, type Calculation, confirmLabels, recalculate, restates, wrongDivisions } from "./calculations.js";
import { readingRecord, searchedTerms, storedPages, storedPageIds } from "./page-search.js";
import { comparable, findJoinedRows, findQuote, nearestPassage, passageWithFigures, registerSourceCapture, sourceKey, type SourceText, type SourceTexts, withoutTags, onlyAddress } from "./source-text.js";
import { checkPeriod, leftOutExclusion, otherYear, statesDate, wrongYears } from "./periods.js";
import { quarterNotSaid } from "./quarter-rates.js";
import { adjustedAsYear } from "./adjusted-years.js";
import { asksToCompare, ownRankings, ownText, placeComparison, savedComparison, workedOut } from "./comparison.js";
import { rateOfAPart } from "./part-rows.js";
import { describeOther, otherCompany } from "./other-company.js";
import { comparedWithoutBoth, oneSidedLead, ratesWithoutYears, steadierWithoutRates } from "./both-sides.js";
import { cutOffName, onlineAgainstAll, partAsWhole, sourceOfGrowth } from "./whole-or-part.js";
import { fuelLeftOut, fasterWithoutRates, growthOfAPart, claimAgainstItsFigures, decliningButPositive, mixedShareFacts, risksNotNamed, serviceNotInFact, scopeWithoutFact, addedRank, bareFractions, mixedAmounts, quarterOfAYear, filingsNotRead, foreignSources, foreignSubjects, measuresOf, mixedBases, mixedMeasures, isExclusive, rankedRisks, weakReasons, leftOutScope, editingNotes, leadWithoutRates, wrongMultiples, marginWithoutFigures, omittedFigures, bothMoveAlike, salesOrRevenue, signedShares, unsavedFigures, quarterLabelOnYears, mixedOnlineShares, flatSales, onlyPartsRead, reportNotOpened, flatWithGrowth, differentProfits, subjectBefore, subjectLeftOut, speedWithoutRates, textOfLedger, wrongDirections } from "./meaning.js";
import { projectQuestion } from "./figure-search.js";
import { namedAnyway } from "./named-anyway.js";
import { foreignInList } from "./list-subjects.js";
import { shortLedger } from "./ledger-view.js";
import { riskNotes, riskSentences, type RiskFact } from "./risk-sentences.js";
import { risksLeftOut, thinRiskLists } from "./risk-lists.js";
import { wrongTotals } from "./table-totals.js";
import { ledgerOfBriefs, notesIn, unsavedMeasures } from "./unsaved-measures.js";
import { judgmentsIn, missingReview } from "./review-gate.js";
import { droppedRealSources, parseSourceEntries } from "./citation-check.js";
import { statedPart } from "./stated-part.js";
import { annualReportsNotOpened, contradictionsOf, factsAgainst, figuresLeftOut, growthToWorkOut, statedAfterTerm } from "./unsaved-figures.js";
import { type Column, columnsOf, guessedYear, lostColumnsNote, pairedColumns, showColumns, swappedLabels, unconfirmedColumns } from "./table-columns.js";

export type Fact = {
	id: string; claim: string; quote: string; source: string; title?: string; authors?: string[]; published?: string;
	kind?: string; read_as: string; scale?: string; columns?: Column[]; context: string; text_sha256: string; checked_at: string;
};
type NewFact = { claim: string; quote: string; source: string; title?: string; kind?: string; published?: string };

const FACT_TAG = /\[(F[0-9a-f]{6}(?:\s*[,;]\s*F[0-9a-f]{6})*)\]/g;
/** A sentence with one of these labels may state a figure without a saved fact. Readers see the label. */
const CALCULATION = /\bour calculation\b/i;
/** Lets a report keep a longer calculation that code cannot repeat. Readers see the label. */
const UNREPEATED = /our calculation, not repeated by code/i;
const OPEN_LABEL = /\((?:not checked against the full text|our calculation|our inference|unverified)[^)]*\)/i;
const MIN_QUOTE = 15;
const MAX_QUOTE = 1500;
const CONTEXT = 250;

const factId = (fact: Pick<Fact, "claim" | "quote" | "source">): string =>
	`F${createHash("sha256").update(JSON.stringify([sourceKey(fact.source), fact.claim, fact.quote])).digest("hex").slice(0, 6)}`;

export type Quantity = { value: string; unit: string; currency: string; text: string; minor: boolean };
const UNITS: [RegExp, string][] = [
	[/^(?:%|percent\b|per cent\b)/i, "%"], [/^(?:basis points?|bps?)\b/i, "bp"], [/^(?:×|x(?![\p{L}\p{N}])|times\b|-?fold\b)/iu, "x"],
	[/^(?:trillion|tn)\b/i, "t"], [/^(?:billion|bn)\b/i, "b"], [/^(?:million|mn)\b/i, "m"], [/^thousand\b/i, "k"], [/^[BMKTbmkt](?![\p{L}\p{N}])/u, ""],
];

/** The scale that a table states once in its heading, such as "(amounts in millions)", at a place in the text. */
function tableScale(text: string, at: number): string {
	const stated = [...withoutTags(text).matchAll(/\bin\s+(thousands|millions|billions)\b/gi)].map((match) => ({ index: match.index, unit: match[1]![0]!.toLowerCase().replace("t", "k") }));
	const before = stated.filter(({ index }) => index < at).at(-1);
	return before?.unit ?? (new Set(stated.map(({ unit }) => unit)).size === 1 ? stated[0]!.unit : "");
}

/** "10,383" from a table headed "in millions" is also $10.383 billion. */
const withScale = (items: Quantity[], scale = ""): Quantity[] => (scale ? items.filter((item) => !item.unit && !item.minor).map((item) => ({ ...item, unit: scale })) : []);

/** Numbers with their scale and currency, so that $4.2 million is not taken for $4.2 billion. */
export function quantities(text: string): Quantity[] {
	const clean = withoutTags(text).replace(/https?:\/\/\S+|(?<![\w@.])(?:[a-z\d-]+\.)+[a-z]{2,}\/[^\s\])|]*/gi, " ").replace(/\b(?:10|8|6|20|40)-[KQF]\b/g, " ").replace(FACT_TAG, " ").replace(/\barxiv[:\s]*\d{4}\.\d{4,5}(?:v\d+)?|(?<![\d.,$€£])\d{2}(?:0[1-9]|1[0-2])\.\d{5}(?:v\d+)?(?![\d%])/gi, " ")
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

/** "410k" is 410,000 and "$1.2 billion" is "$1,200 million". Percentages and multiples have no such scale. */
const sameAmount = (a: Quantity, b: Quantity): boolean => {
	const [x, y] = [amount(a), amount(b)];
	return Math.abs(x - y) <= 1e-9 * Math.max(x, y);
};
const sameQuantity = (a: Quantity, b: Quantity): boolean =>
	(a.currency === b.currency || !a.currency || !b.currency) && (a.value === b.value && (a.unit === b.unit || !a.unit || !b.unit) || sameAmount(a, b));
const missingFrom = (stated: Quantity[], known: Quantity[]): string[] => [...new Set(stated.filter((item) => !known.some((other) => sameQuantity(item, other))).map((item) => item.text))];

/** Filings and PDFs often have "Document" or a file name such as "cost-20260830" where the title should be. */
const isFileName = (title: string | undefined): boolean =>
	!title || /^(?:document|untitled|index)$/i.test(title.trim()) || /\d/.test(title) && (title.match(/(?<![\p{L}\p{N}])\p{L}{3,}(?![\p{L}\p{N}])/gu) ?? []).length < 3;

/** The source type that the address proves, in place of the agent's guess: a 10-K saved as "peer-reviewed" misleads a reader. */
export function sourceKind(source: string, given?: string): string | undefined {
	if (/^https?:\/\/(?:[\w-]+\.)*sec\.gov\//i.test(source)) return "official filing";
	if (/^https?:\/\/(?:[\w-]+\.)*arxiv\.org\//i.test(source) && (!given || /peer/i.test(given))) return "arXiv copy, peer review not checked";
	if (/annual[-_+ ]?report[^/]*$/i.test(source) && /statistic|peer|preprint|news/i.test(given ?? "")) return "annual report";
	return given;
}

/** Whether a title describes the document: most of its words stand at the start of the text. "(Exhibit 99.1)" or "Form 10-K for" may be added. */
function namesDocument(title: string, text: string): boolean {
	const words = (part: string) => comparable(part.replace(/[^\p{L}\p{N}]+/gu, " ")).value;
	const start = words(text.slice(0, 12_000)), parts = [...new Set(title.replace(/\b(?:FY\s?|fiscal (?:year )?)(?=20\d\d\b)/gi, "").split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2).map(words))];
	return parts.length > 2 && parts.filter((word) => start.includes(word)).length >= 0.8 * parts.length;
}

/** The title of a filing whose page is named after its file, such as wmt-20260131, from its cover: company, form and period. */
export function filingTitle(text: string): string | undefined {
	const cover = withoutTags(text.slice(0, 60_000)).replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").slice(0, 25_000);
	const name = /file number:?\s*[\d-]+\s*\.?[\s_\\*]*(?:!\[[^\]]*\]\([^)]*\)\s*)?([\p{L}\d][^()_\\]{1,80}?)[\s_\\*]*\(Exact name of registrant/iu.exec(cover)?.[1];
	const report = /\b(annual|quarterly) report pursuant to[^☐]{0,140}?\bfor the (fiscal year|quarterly period) ended (\p{Lu}\p{Ll}+ \d{1,2}) ?, (20\d\d)/iu.exec(cover);
	return name && report ? `${name.trim()} ${report[1]!.toLowerCase() === "annual" ? "Annual" : "Quarterly"} Report for the ${report[2]!.toLowerCase()} ended ${report[3]}, ${report[4]}` : undefined;
}

/** Accepts a fact only when the quote is in text that a tool returned for that source in this session. */
export function checkFact(texts: SourceTexts, input: NewFact): { fact: Fact; note?: string } | { problem: string; isStated?: (text: string) => boolean } {
	const claim = input.claim.trim(), source = onlyAddress(input.source);
	let quote = input.quote.trim();
	if (!claim) return { problem: "The claim is empty." };
	const length = comparable(quote).value.length;
	if (length < MIN_QUOTE) return { problem: "The quote is too short to show what the source says. Copy the whole sentence." };
	if (quote.length > MAX_QUOTE) return { problem: `The quote is longer than ${MAX_QUOTE} characters. Copy only the sentence that states the claim.` };
	const opened = texts.get(source);
	const elsewhere = () => texts.containing(quote).filter((entry) => sourceKey(entry.source) !== sourceKey(source)).map((entry) => entry.title ? `${entry.title} (${entry.source})` : entry.source);
	const hits = opened.flatMap((entry) => { const at = findQuote(entry.text, quote); return at ? [{ entry, at }] : []; });
	let hit: { entry: SourceText; at: { start: number; end: number } } | undefined = hits.find(({ entry }) => entry.readAs !== "index record") ?? hits[0];
	if (!hit) {
		// The ledger keeps the complete row, so that the columns left out are there to read.
		const row = opened.flatMap((entry) => { const at = findJoinedRows(entry.text, quote); return at && (at.rows.length > 1 || at.end - at.start <= MAX_QUOTE * 20) ? [{ entry, at }] : []; })[0];
		const whole = row?.at.rows.join(" … ");
		if (row && whole!.length <= MAX_QUOTE) { hit = row; quote = whole!; }
	}
	if (!hit) {
		const others = elsewhere();
		if (others.length) return { problem: `This quote is not in ${source}. It is in: ${others.join("; ")}. If that is the source you mean, save the fact again with it.` };
		const near = opened.map((entry) => nearestPassage(entry.text, quote)).find(Boolean);
		return { problem: opened.length
			? near ? `The quote is not in the text read from this source. The nearest passage reads: "${near}". Copy the words you need from it exactly; do not add marks for empty cells. If it does not say what you claim, do not save it.`
			: "The quote is not in the text read from this source so far. Copy the sentence exactly, or find it with get_search_content and findText. If the source does not say it, do not save it."
			: "No text from this source has been read in this session. Open it with fetch_content (then get_search_content if you fetched several urls), or look up its record, and save the fact again. Search result pages, summaries and research notes do not count." };
	}
	const scale = tableScale(hit.entry.text, hit.at.start), inQuote = quantities(quote);
	const known = [...inQuote, ...withScale(inQuote, scale)], stated = quantities(claim);
	const missing = missingFrom(stated.filter((item) => !item.minor), known);
	if (missing.length) {
		const passage = opened.map((entry) => passageWithFigures(entry.text, missing)).find(Boolean);
		return { problem: `The quote does not state ${missing.join(", ")}. Use the figures, scale and currency as the source gives them, or quote the sentence that states them.${passage ? ` This source has them here: "${passage}". Quote that, or join both quotes with "…" in the order of the page.` : " Save each quote as its own fact, with only the figures it states."}`, isStated: (text) => !missingFrom(quantities(text).filter((item) => !item.minor), known).length };
	}
	const { entry, at } = hit;
	const table = columnsOf(entry.text, at.start, at.end), columns = table.length ? table : pairedColumns(entry.text, at.start, at.end), swapped = swappedLabels(claim, columns);
	if (swapped.length) return { problem: `The table's column headings contradict "${swapped.join('", "')}". The columns are: ${showColumns(columns)}. A column without the word "adjusted" holds the reported figures. Correct the claim, and the same figures in your notes.` };
	const mixedYears = adjustedAsYear(claim, columns);
	if (mixedYears.length) return { problem: `${mixedYears.join(". ")}. Correct the claim, and the same figures in your notes.` };
	const part = rateOfAPart(claim, quote, withoutTags(entry.text));
	if (part) return { problem: `${part}.` };
	const guessed = guessedYear(claim, quote, columns);
	if (guessed) return { problem: `The claim gives figures to the "${guessed}", but the quote does not mention it. This copy of the table lost its columns: the headings in the quote, in their order, say what the figures of each row are. Correct the claim, or open the company's own filing or release, where the columns are kept.` };
	const rank = addedRank(claim, quote);
	if (rank) return { problem: `The claim says "${rank}", but the quote does not rank anything. Filings list risks without ranking them. Leave the ranking out, and state only the risk.` };
	const period = checkPeriod(claim, `${quote} ${columns.map(({ heading }) => heading).join(" ")}`, entry.text, at.start);
	if (period.problem) return { problem: period.problem };
	const exclusion = leftOutExclusion(claim, quote, entry.text, at.start);
	if (exclusion) return { problem: `These figures stand under the subheading "${exclusion}". Say so in the claim, or save the row of the same name that gives the full amount.` };
	const leftOut = subjectLeftOut(claim, quote, withoutTags(entry.text), opened.map((item) => item.title ?? "").join(" "));
	if (leftOut.length) return { problem: `The claim is about "${leftOut.join('", "')}", but the quote joins separate passages and leaves out the heading or words that say so. Save each passage as its own fact. Begin the quote with the heading that names "${leftOut[0]}", then "…", then the sentence.` };
	const cut = cutOffName(withoutTags(entry.text.slice(Math.max(0, at.start - 400), at.start)), withoutTags(entry.text.slice(at.start, at.start + 60)));
	// The words that were cut off say whose figures these are, so the quote gets them back.
	const text = `${cut ? `${cut} ` : ""}${withoutTags(quote).trim().replace(/^\p{Lu}(?=\p{Ll})/u, (letter) => (cut ? letter.toLowerCase() : letter))}`.replace(/\s+/g, " ").trim();
	// A file in a cloned repository is cited by its public address, whichever path the agent gave.
	const cited = sourceKey(source).startsWith("file:") ? entry.source : source;
	const official = opened.find((text) => text.titleIsOfficial) ?? opened.find((text) => text.title);
	const cover = isFileName(official?.title) ? opened.map((item) => filingTitle(item.text)).find(Boolean) : undefined, given = input.title?.trim() || cover;
	if (official?.title && isFileName(official.title) && entry.readAs === "page" && !given) return { problem: `This page calls itself "${official.title}", which tells a reader nothing. Save the fact again with title: the title as printed in the document, such as the company and the name of the report.` };
	// The agent's title counts only when the source itself contains it.
	const title = cover ?? (isFileName(official?.title) && given && opened.some((text) => findQuote(text.text, given) || namesDocument(given, text.text)) ? given : official?.title);
	const published = official?.published ?? (input.published && (opened.some((text) => statesDate(text.text, input.published!)) || sourceKey(source).startsWith(`arxiv:${input.published.slice(2, 4)}`)) ? input.published : undefined);
	const kind = sourceKind(cited, input.kind);
	const fact: Fact = {
		id: factId({ claim, quote: text, source: cited }), claim, quote: text, source: cited,
		...(title ? { title } : {}), ...(official?.authors?.length ? { authors: official.authors.slice(0, 3) } : {}),
		...(published ? { published } : {}), ...(kind ? { kind } : {}),
		...(scale ? { scale } : {}), ...(columns.length ? { columns } : {}),
		read_as: /arxiv\.org\/abs\//i.test(entry.source) && entry.readAs === "page" ? "abstract page" : entry.readAs,
		context: withoutTags(entry.text.slice(Math.max(0, at.start - CONTEXT), at.end + CONTEXT)).replace(/\s+/g, " ").trim(),
		text_sha256: createHash("sha256").update(entry.text).digest("hex"), checked_at: new Date().toISOString(),
	};
	const minor = missingFrom(stated.filter((item) => item.minor), known);
	const measures = measuresOf(quote);
	const lostColumns = lostColumnsNote(claim, quote, columns);
	const subject = subjectBefore(text, withoutTags(entry.text.slice(Math.max(0, at.start - 3000), at.start)), withoutTags(entry.text.slice(at.end, at.end + 600)));
	const notes = [
		...(lostColumns ? [lostColumns] : []),
		...(period.note ? [period.note] : []),
		...(subject ? [subject] : []),
		...(cut ? [`On the page the sentence begins with "${cut}", so the quote now does too. The figures are only about that: name it in the claim, the notes and the text.`] : []),
		...(measures ? [`${measures.first}% is of ${measures.of} and ${measures.second}% is of ${measures.and}. Keep the two apart in the text.`] : []),
		...(columns.length ? [`Columns in this table: ${showColumns(columns)}. Check that the claim gives each figure its own period and label.`] : []),
		...(minor.length ? [`The quote does not contain ${minor.join(", ")} from the claim. Check that the source supports it.`] : []),
	];
	return { fact, ...(notes.length ? { note: notes.join(" ") } : {}) };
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

/** Turns fact IDs written as "our calculation from F1a2b3c" or "[F1a2b3c, F4d5e6f context]" into normal tags. */
const withTags = (markdown: string, facts: Map<string, Fact>): string =>
	markdown.replace(/\bour calcs?\b\.?(?=[\s:;,)\]])/gi, "our calculation").replace(/\[F[0-9a-f]{6}(?: (?:context|quote))?(?:\s*[,;/]\s*F[0-9a-f]{6}(?: (?:context|quote))?)*\]/g, (tag) => tag.replace(/ (?:context|quote)/g, "").replace(/\s*\/\s*/g, ", ")).replace(new RegExp(`${FACT_TAG.source}|(?<![\\w-])F[0-9a-f]{6}(?!\\w)`, "g"), (match) => (facts.has(match) ? `[${match}]` : match));

const tagsIn = (text: string): string[] => [...text.matchAll(FACT_TAG)].flatMap((match) => match[1]!.split(/\s*[,;]\s*/));

/** Splits prose into sentences and keeps a tag that follows the full stop with its sentence. */
export function sentences(line: string): string[] {
	if (/^\s*\|/.test(line)) return [line];
	const parts = line.split(/(?<!\b(?:adj|approx|avg|cf|corp|e\.g|est|excl|i\.e|inc|incl|vs)\.)(?<=[.!?][)"”*_]*(?:\s?\[F[^\]]*\])*)\s+(?=[\p{Lu}"“(*_[]|10-[KQ]\b)|(?<=\[F[0-9a-f]{6}[^\]]*\]\)?\.)\s+/u);
	return parts.reduce<string[]>((all, part) => {
		const lead = /^(?:\[F[^\]]*\]\s*|\((?:not checked|our |unverified)[^)]*\)[.\s]*)+/i.exec(part)?.[0] ?? "";
		if (lead && all.length) all[all.length - 1] += ` ${lead.trim()}`;
		const rest = all.length ? part.slice(lead.length) : part;
		if (rest.trim()) all.push(rest);
		return all;
	}, []);
}

/** "X is not disclosed" is a finding that needs a search, although it has no figure to check. */
const ABSENCE = /\b(?:not|only|never)\s+(?:reliably|adequately|sufficiently|fully)\s+(?:supported|verified|sourced|documented)\b|\bnot (?:included|shown|given) to avoid\b|\bneither\s+(?:(?:of|the|its|their|two)\s+)*(?:compan(?:y|ies)|filings?|reports?|releases?|10-K)\s+(?:nor\s+(?:the\s+)?(?:[\w-]+\s+){1,3})?(?:names?|lists?|mentions?|identif(?:y|ies)|reports?|discloses?|prints?|publish(?:es)?|states?|gives?|provides?|breaks? out)\b|\bno\s+(?:standalone|stand-alone|separate|dedicated)\s+(?:[\w"“”'’-]+\s+){0,6}(?:lines?|figures?|amounts?|numbers?|totals?|breakdowns?|disclosures?)\b|\b(?:reports?|discloses?|publish(?:es)?|provides?|gives?|breaks? out)\s+no\s+(?!(?:impact|effect|change|difference|benefit|gain|improvement)s?\b)[a-z]|\b(?<!\b(?:computed|calculated|derived), )(?:not|never)(?:\s+[\w-]+){0,2}\s+(?:disclosed|reported|published|stated|broken out|itemi[sz]ed)\b|\b(?:does|do|did)(?: not|n't)(?:\s+[\w-]+){0,1}\s+(?:disclose|report|publish|state|break out|isolate|separate|split out|single out)\b|\bno\s+(?:[\w"“”-]+\s+){1,8}(?:is|are|was|were)\s+(?:[\w-]+\s+)?(?:disclosed|reported|published|stated)\b|\bundisclosed\b|\b(?:releases?|reports?|filings?|company|figures?)\s+(?:shows?|gives?|discloses?|provides?|states?|includes?|contains?)\s+only\b|\bonly\s+(?:the\s+)?(?:Q[1-4]|quarterly|segment)\b[^.;]{0,60}\b(?:available|disclosed|reported|given|shown|found)\b|\bnot applicable\b|\bnot (?:yet )?(?:extracted|captured|collected|gathered|retrieved|looked up|fetched)\b|\bnot (?:found|located|seen) in (?:the |its |their |any )?(?:[\w-]+ )?(?:parts?|sections?|pages?|passages?|excerpts?|text|filings?|releases?|reports?|sources?|10-[KQ])\b/i;
/** Next to a calculation, "not stated" is about the calculated figure. "Does not publish" is about the source. */
const SOURCE_LACKS = /\b(?:does|do|did)(?: not|n't)(?:\s+[\w-]+){0,1}\s+(?:disclose|report|publish|state|break out)\b/i;
const SEARCHED = /\bsearched (?:[^()"“]{0,80} )?for:?\s*((?:["“][^"”]+["”](?:\s*(?:,|and|or)\s*)*)+)/i;

type Problem = { names?: string[]; conflicts?: string[]; columns?: string; line: number; text: string; figures?: string[]; ids?: string[]; savedAs?: string[]; notSearched?: string[]; calculations?: Calculation[] };
const STATED_NOTE = "Your own sources state these amounts about what the draft calls not disclosed. Where a passage answers it, save it as a fact from that source and replace the claim everywhere, also in the summary, the tables and the open questions. Passages about something else need no action.";
export type DraftCheck = { problems: { unknownFacts: Problem[]; figuresWithoutFact: Problem[]; figuresNotInFact: Problem[]; wrongCalculations: Problem[]; calculationsNotReproduced: Problem[]; claimsOfAbsence: Problem[]; exclusiveClaims: Problem[]; swappedLabels: Problem[]; wrongSubjects: Problem[]; wrongMeanings: Problem[] }; /** Every claim that something is missing, also those whose searches were run. */ absences: string[]; labelled: Problem[]; recalculated: Problem[]; untagged: Problem[]; used: string[]; blocking: number };

/** "−3 bps" beside a fact that states 11.09% and 11.12%. */
function pointsApart(figure: string, known: Quantity[]): boolean {
	const [stated] = quantities(figure), rates = known.filter((item) => item.unit === "%").map((item) => Number(item.value));
	return stated?.unit === "bp" && rates.some((a) => rates.some((b) => Math.abs((a - b) * 100 - Number(stated.value)) < 0.5 * 10 ** -(stated.value.split(".")[1]?.length ?? 0)));
}

const SCALE_WORD: Record<string, string> = { k: "thousand", m: "million", b: "billion" };

/**
 * "Paid members rose to 84,100" from a table in thousands: the reader sees a number that is a thousand times too small.
 * Counts are checked only against tables in thousands: a table of amounts in millions also lists plain counts, such as stores.
 */
export function lostScale(sentence: string, facts: Map<string, Fact>, header = ""): string[] {
	// "84,100k members; Executive members 42,300": the unit of one part does not cover the next. A table row keeps the unit of its first cell.
	const parts = /^\s*\|/.test(sentence) ? [sentence] : sentence.split(/;\s/);
	return parts.flatMap((part) => [...new Set(tagsIn(sentence))].flatMap((id) => {
		const items = quantities(part), text = `${header} ${part}`.replace(/\[[^\]]*\]/g, " ");
		const fact = facts.get(id), word = SCALE_WORD[fact?.scale ?? ""];
		if (!fact || !word || items.some((item) => item.unit === fact.scale) || new RegExp(`\\b${word}s?\\b|\\$\\s?${fact.scale}\\b|\\(000`, "i").test(text)) return [];
		const bare = quantities(fact.quote).filter((item) => !item.unit);
		return items.filter((item) => !item.unit && /\d,\d{3}/.test(item.text) && (item.currency || fact.scale === "k") && bare.some((other) => other.value === item.value)
			&& !new RegExp(`[÷×*/]\\s*\\(?${item.text.replace(/[$]/g, "\\$&")}|${item.text.replace(/[$]/g, "\\$&")}\\)?\\s*[÷×*/]`).test(sentence))
			.map((item) => `the source gives ${item.text} in ${word}s. Write "${item.text} ${word}", or the full amount`);
	})).filter((message, index, all) => all.indexOf(message) === index);
}

export function checkDraft(markdown: string, facts: Map<string, Fact>, searched: Set<string> = searchedTerms(), results: ReturnType<typeof workedOut> = []): DraftCheck {
	/** The terms after "searched for", and those that no search was run for. A search for "eCommerce" also covers "eCommerce sales". */
	const searchesNamed = (sentence: string) => {
		const terms = [...(SEARCHED.exec(sentence)?.[1] ?? "").matchAll(/["“]([^"”]+)["”]/g)].map((match) => match[1]!.trim());
		return { terms, notSearched: terms.filter((term) => ![...searched].some((done) => done === term.toLowerCase() || done.length > 3 && term.toLowerCase().includes(done))) };
	};
	const absences: string[] = [], absent: Problem[] = [], claimsOfAbsence: Problem[] = [], exclusiveClaims: Problem[] = [], swapped: Problem[] = [], wrongSubjects: Problem[] = [], wrongMeanings: Problem[] = [], ledgerText = textOfLedger(facts);
	const unknownFacts: Problem[] = [], figuresWithoutFact: Problem[] = [], figuresNotInFact: Problem[] = [], recalculated: Problem[] = [], labelled: Problem[] = [], untagged: Problem[] = [];
	const used = new Set<string>(), unrepeated = new Set<number>();
	// The claim's figures were matched to the quote when it was saved, and carry the scale that a table states only in its heading.
	const claimed = new Map([...facts].map(([id, fact]) => [id, quantities(fact.claim).filter((item) => !item.minor)] as const));
	const quoted = new Map([...facts].map(([id, fact]) => [id, [...quantities(fact.quote), ...claimed.get(id)!].flatMap((item) => [item, ...withScale([item], fact.scale)])] as const));
	const listed = parseSourceEntries(markdown).map(({ text }) => text);
	const quotesOf = (sentence: string) => tagsIn(sentence).flatMap((id) => { const fact = facts.get(id); return fact ? [`${fact.quote} ${fact.context ?? ""}`] : []; });
	let fenced = false, section = "", header = "";
	for (const [index, line] of withTags(markdown, facts).split("\n").entries()) {
		if (/^\s*(?:```|~~~)/.test(line)) { fenced = !fenced; continue; }
		header = /^\s*\|/.test(line) ? header || line : "";
		const heading = /^#{1,6}\s+(.*)/.exec(line);
		if (heading) { section = heading[1]!; continue; }
		if (fenced || !line.trim() || /^(?:\d+\.\s*)?(?:sources|references|bibliography|also mentioned|removed unsupported)/i.test(section)) continue;
		for (const sentence of sentences(line)) {
			const row = { line: index + 1, text: sentence.trim().slice(0, 300) };
			const spoken = sentence.replace(/\*+/g, "");
			if (ABSENCE.test(spoken) && (!CALCULATION.test(sentence) || SOURCE_LACKS.test(spoken)) && !/\bderived\b/i.test(sentence)) {
				absences.push(sentence.trim());
				absent.push({ ...row, text: sentence.trim() });
				const { terms, notSearched } = searchesNamed(sentence);
				if (new Set(terms.map((term) => term.toLowerCase())).size - notSearched.length < 2) claimsOfAbsence.push({ ...row, ...(notSearched.length ? { notSearched } : {}) });
			}
			else if (isExclusive(sentence)) {
				const { terms, notSearched } = searchesNamed(sentence);
				if (!terms.length || notSearched.length) exclusiveClaims.push({ ...row, ...(notSearched.length ? { notSearched } : {}) });
			}
			for (const { names, ids } of [...foreignSubjects(sentence, facts, ledgerText), ...foreignSources(sentence, facts, listed)]) wrongSubjects.push({ ...row, ids, names });
			const meanings = [...tagsIn(sentence).flatMap((id) => adjustedAsYear(sentence, facts.get(id)?.columns ?? [])), ...comparedWithoutBoth(sentence), ...oneSidedLead(sentence), ...ratesWithoutYears(sentence), ...steadierWithoutRates(sentence), ...onlineAgainstAll(sentence), ...partAsWhole(sentence, tagsIn(sentence), facts), ...sourceOfGrowth(sentence), ...quarterNotSaid(sentence, tagsIn(sentence), facts), ...growthOfAPart(sentence, facts), ...fuelLeftOut(sentence, facts), ...fasterWithoutRates(sentence), ...wrongDirections(sentence), ...speedWithoutRates(sentence), ...leadWithoutRates(sentence), ...wrongMultiples(sentence), ...marginWithoutFigures(sentence), ...omittedFigures(sentence), ...bothMoveAlike(sentence), ...salesOrRevenue(sentence, facts), ...signedShares(sentence), ...unsavedFigures(sentence), ...quarterLabelOnYears(sentence), ...mixedOnlineShares(sentence), ...flatSales(sentence), ...scopeWithoutFact(sentence), ...claimAgainstItsFigures(sentence), ...decliningButPositive(sentence), ...risksNotNamed(sentence), ...mixedShareFacts(sentence, tagsIn(sentence).flatMap((id) => facts.get(id)?.quote ?? [])), ...serviceNotInFact(sentence, quotesOf(sentence)), ...wrongDivisions(sentence), ...onlyPartsRead(sentence), ...reportNotOpened(sentence), ...flatWithGrowth(sentence), ...differentProfits(sentence), ...mixedMeasures(sentence, facts.values()), ...mixedBases(sentence, facts), ...mixedAmounts(sentence, facts), ...bareFractions(sentence), ...quarterOfAYear(sentence), ...rankedRisks(sentence, facts), ...weakReasons(sentence), ...leftOutScope(sentence, facts), ...lostScale(sentence, facts, header), ...unconfirmedColumns(sentence, [...new Set(tagsIn(sentence))].flatMap((id) => facts.get(id) ?? [])), ...editingNotes(sentence), ...wrongYears(sentence, tagsIn(sentence).flatMap((id) => facts.get(id)?.claim ?? []), header)];
			if (meanings.length) wrongMeanings.push({ ...row, conflicts: meanings });
			const ids = tagsIn(sentence);
			for (const id of ids) used.add(id);
			const columns = ids.flatMap((id) => facts.get(id)?.columns ?? []), labels = swappedLabels(sentence, columns);
			if (labels.length) swapped.push({ ...row, ids, figures: labels, columns: showColumns(columns.filter(({ heading }) => heading)) });
			const unknown = ids.filter((id) => !facts.has(id));
			if (unknown.length) unknownFacts.push({ ...row, ids: unknown });
			const stated = quantities(sentence).filter((item) => !item.minor);
			const missing = missingFrom(stated, ids.flatMap((id) => quoted.get(id) ?? []));
			if (CALCULATION.test(sentence)) {
				if (UNREPEATED.test(sentence)) unrepeated.add(row.line);
				// In calculations a scaled amount replaces the bare one; per-share amounts keep both readings.
				const inputs = ids.flatMap((id) => { const own = claimed.get(id)?.length ? claimed.get(id)! : quantities(facts.get(id)?.quote ?? ""); return own.flatMap((item) => { const scaled = withScale([item], facts.get(id)?.scale); return scaled.length && !item.value.includes(".") ? scaled : [item, ...scaled]; }); });
				const open = stated.filter((item) => missing.includes(item.text) && !restates(item, sentence, inputs));
				if (open.length) recalculated.push({ ...row, ids, calculations: open.map((item) => recalculate(item, inputs, sentence, stated, ids.flatMap((id) => { const quote = quantities(facts.get(id)?.quote ?? ""); const scale = facts.get(id)?.scale; return scale ? [...quote.filter((item) => item.unit), ...withScale(quote, scale)] : quote; }))) });
				continue;
			}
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
	for (const item of otherCompany(withTags(markdown, facts), facts)) wrongMeanings.push({ line: item.line, text: item.text, ids: item.ids, conflicts: [describeOther(item)] });
	// An agent can save the figure and still leave "not disclosed" in the text, also with a list of searches.
	for (const row of absent) {
		const savedAs = factsAgainst(row.text, [...facts.values()].filter(({ id }) => !used.has(id)), quantities).map(({ id }) => id);
		if (!savedAs.length) continue;
		const known = claimsOfAbsence.find((item) => item.line === row.line && row.text.startsWith(item.text));
		if (known) known.savedAs = savedAs; else claimsOfAbsence.push({ ...row, text: row.text.slice(0, 300), savedAs });
	}
	// A number that is wrong where its inputs are cited is also wrong where it is only repeated.
	const wrong = new Map(recalculated.flatMap(({ calculations }) => calculations!.filter(({ status }) => status === "wrong").map((item) => [item.figure, item] as const)));
	const wrongCalculations = recalculated.flatMap(({ calculations, ...row }) => {
		const found = calculations!.flatMap((item) => (item.status === "wrong" ? [item] : item.status === "not reproduced" && wrong.has(item.figure) ? [wrong.get(item.figure)!] : []));
		return found.length ? [{ ...row, calculations: found }] : [];
	});
	for (const item of foreignInList(markdown, facts)) wrongSubjects.push(item);
	for (const { line, text, conflict } of thinRiskLists(markdown)) wrongMeanings.push({ line, text: text.slice(0, 300), conflicts: [conflict] });
	for (const { line, text, figure, working } of wrongTotals(markdown)) wrongCalculations.push({ line, text: text.slice(0, 300), calculations: [{ figure, status: "wrong", working }] });
	// A result that code repeated from a formula may be used again beside one of the facts it came from.
	const right = recalculated.flatMap(({ calculations, ids }) => calculations!.filter(({ status, working }) => status === "matches" && working).map(({ figure }) => ({ figure, ids })));
	const repeats = (figure: string, ids: string[] = []) => right.some((item) => item.figure === figure && !wrong.has(figure) && item.ids?.some((id) => ids.includes(id)));
	const fromComparison = (figure: string, ids: string[] = []) => {
		const [stated] = quantities(figure), digits = stated?.value.split(".")[1]?.length ?? 0;
		return stated !== undefined && results.some(({ quantity, ids: own }) => quantity.unit === stated.unit && own.every((id) => ids.includes(id)) && Math.abs(Number(quantity.value) - Number(stated.value)) <= 0.5001 * 10 ** -digits);
	};
	// "$706.4B" beside a fact that states $706,413 million. Two digits, such as "$4.4B", would fit too many amounts.
	const rounded = (figure: string, ids: string[] = []) => {
		const [stated] = quantities(figure), digits = stated?.value.split(".")[1]?.length ?? 0;
		if (!stated || !/^[kmbt]$/.test(stated.unit) || stated.value.replace(/\D/g, "").length < 3) return false;
		const step = amount({ ...stated, value: "1" }) * 10 ** -digits;
		return ids.flatMap((id) => quoted.get(id) ?? []).some((item) => item.currency === stated.currency && Math.abs(amount(item) - amount(stated)) <= 0.5001 * step);
	};
	for (const row of figuresNotInFact.splice(0)) {
		const figures = row.figures?.filter((figure) => !repeats(figure, row.ids) && !rounded(figure, row.ids) && !fromComparison(figure, row.ids) && !pointsApart(figure, row.ids?.flatMap((id) => quoted.get(id) ?? []) ?? []));
		if (figures?.length) figuresNotInFact.push({ ...row, figures });
	}
	const calculationsNotReproduced = recalculated.flatMap(({ calculations, ...row }) => {
		const open = calculations!.filter(({ figure, status }) => status === "not reproduced" && !wrong.has(figure) && !repeats(figure, row.ids)).map(({ figure, closest }) => (closest ? `${figure} (closest: ${closest})` : figure));
		return open.length && !unrepeated.has(row.line) ? [{ ...row, figures: open }] : [];
	});
	return { absences, problems: { unknownFacts, figuresWithoutFact, figuresNotInFact, wrongCalculations, calculationsNotReproduced, claimsOfAbsence, exclusiveClaims, swappedLabels: swapped, wrongSubjects, wrongMeanings }, recalculated, labelled, untagged, used: [...used].filter((id) => facts.has(id)), blocking: unknownFacts.length + figuresWithoutFact.length + figuresNotInFact.length + wrongCalculations.length + calculationsNotReproduced.length + claimsOfAbsence.length + exclusiveClaims.length + swapped.length + wrongSubjects.length + wrongMeanings.length };
}

function link(source: string): string {
	const key = sourceKey(source);
	return key.startsWith("arxiv:") ? `https://arxiv.org/abs/${key.slice(6)}` : key.startsWith("doi:") ? `https://doi.org/${key.slice(4)}` : source;
}

export const savedQuantities = (facts: Map<string, Fact>): Quantity[] => [...facts.values()].flatMap((fact) => [...quantities(fact.claim), ...quantities(fact.quote)].filter((item) => !item.minor).flatMap((item) => [item, ...withScale([item], fact.scale)]));

/** Whether one saved fact has all figures of a sentence. Spread over several facts they can be about something else, such as $4.4 billion of advertising. */
export const hasFigures = (facts: Map<string, Fact>, sentence: string): boolean => {
	const wanted = quantities(sentence).filter((item) => !item.minor);
	return [...facts].some((entry) => !missingFrom(wanted, savedQuantities(new Map([entry]))).length);
};

/** Replaces fact IDs with numbered citations and builds Sources and the evidence file from the ledger. */
export function renderReport(markdown: string, facts: Map<string, Fact>): { report: string; evidence: string } {
	const saved = savedQuantities(facts);
	const confirmed = confirmLabels(withTags(markdown, facts), saved, quantities), lines = confirmed.text.split("\n");
	const from = lines.findIndex((line) => /^#{1,6}\s*(?:\d+\.\s*)?(?:sources|references|bibliography)\b/i.test(line));
	if (from >= 0) {
		const next = lines.findIndex((line, index) => index > from && /^#{1,6}\s/.test(line));
		lines.splice(from, (next < 0 ? lines.length : next) - from);
	}
	// A list of quotes that an agent typed itself is replaced by the evidence file, whose quotes code has matched.
	for (let start = lines.length - 1; start >= 0; start--) {
		if (!/^#{1,6}\s*(?:\d+\.\s*)?evidence\b/i.test(lines[start]!)) continue;
		const next = lines.findIndex((line, index) => index > start && /^#{1,6}\s/.test(line)), end = next < 0 ? lines.length : next;
		const own = lines.slice(start + 1, end).filter((line) => /\S/.test(line) && !/^\s*-{3,}\s*$/.test(line));
		if (own.length && own.filter((line) => /^\s*(?:[-*|]\s*)?\**\[?F[0-9a-f]{6}\b/.test(line)).length * 2 > own.length) lines.splice(start, end - start);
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
	}).replace(/(\[\d+(?:, \d+)*\])(?:[,\s]*\1)+/g, "$1").trimEnd();
	const entries = [...usedBy].map(([key, list]) => {
		const named = list.find((fact) => fact.authors?.length) ?? list.find((fact) => !isFileName(fact.title)) ?? list.find((fact) => fact.title) ?? list[0]!;
		const authors = named.authors?.length ? `${named.authors[0]}${named.authors.length > 1 ? " et al." : ""}` : "";
		const lead = [authors, named.published].filter(Boolean).join(", ");
		return { number: numbers.get(key)!, text: `${lead ? `${lead}. ` : ""}${named.title ?? "(untitled)"}. ${link(named.source)}`, list };
	});
	const cell = (text: string) => text.replace(/\s+/g, " ").replace(/\|/g, "\\|");
	const worked = checkDraft(markdown, facts).recalculated.flatMap(({ line, calculations }) => [...new Map(calculations!.map((item) => [item.figure, item])).values()].filter((item) => item.status === "matches" || confirmed.worked.has(item.figure) || !saved.some((known) => known.text.replace(/\s+/g, " ").replace(/^\D+/, "") === item.figure.replace(/^\D+/, ""))).map((item) => `| ${item.figure} | ${item.status === "matches" ? cell(item.working!) : confirmed.worked.has(item.figure) ? cell(confirmed.worked.get(item.figure)!) : "not reproduced from the cited facts"} | ${line} |`));
	const evidence = ["# Evidence", "", "Each quote below was matched by code against text fetched from the source. The match shows that the source contains these words, not that the claim interprets them correctly.",
		...entries.flatMap(({ number, text, list }) => ["", `## [${number}] ${text}`, "", "| Fact | Claim | Exact quote | Read as | Source type | Checked |", "|---|---|---|---|---|---|",
			...list.map((fact) => `| ${fact.id} | ${cell(fact.claim)} | "${cell(fact.quote)}"${fact.columns?.length ? ` (columns: ${cell(showColumns(fact.columns))})` : ""} | ${fact.read_as} | ${cell(sourceKind(fact.source, fact.kind) ?? "")} | ${fact.checked_at.slice(0, 10)} |`)]),
		...(worked.length ? ["", "## Our calculations", "", "Code repeated each calculation from the figures of saved facts.", "", "| Result in the report | Worked out as | Draft line |", "|---|---|---|", ...worked] : [])].join("\n");
	const cited = [...usedBy].map(([key, list]) => ({ key, title: list.find((fact) => !isFileName(fact.title))?.title ?? "" })), also = withoutCited(body, cited, sourceKey);
	const keyOfNumber = new Map([...numbers].map(([key, number]) => [number, key])), others = (number: number) => also.otherAddresses.get(keyOfNumber.get(number)!);
	return { report: `${also.body}\n\n## Sources\n\n${entries.map(({ number, text }) => `${number}. ${text}${others(number) ? ` (also at ${others(number)!.join(" , ")})` : ""}`).join("\n")}\n`, evidence: `${evidence}\n` };
}

/** A ledger that does not exist yet is empty. Any other read error must not look like an empty ledger. */
async function readLedger(path: string): Promise<string> {
	try { return await readFile(path, "utf8"); } catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
		throw error;
	}
}

/**
 * Puts back a finished file that was edited after the check, and keeps the edited text in the drafts.
 * Only files built in this session count, so a person can edit a report afterwards.
 */
export async function restoreBuiltFiles(cwd: string, built: Map<string, string>): Promise<string[]> {
	const restored: string[] = [];
	for (const [path, text] of built) {
		const current = await readFile(path, "utf8").catch(() => undefined);
		if (current === undefined || current === text) continue;
		const drafts = resolve(cwd, "outputs", ".drafts");
		await mkdir(drafts, { recursive: true });
		await writeFile(resolve(drafts, basename(path).replace(/\.md$/, "-edited.md")), current);
		await writeFile(path, text);
		restored.push(path);
	}
	return restored;
}

/**
 * Moves reports that were copied or written past the check back to the drafts. Only `outputs/<slug>.md`
 * next to a ledger of the same name counts, and only while it holds fact IDs or has no evidence file.
 */
export async function returnUncheckedReports(cwd: string): Promise<string[]> {
	const outputs = resolve(cwd, "outputs"), moved: string[] = [];
	for (const name of await readdir(resolve(outputs, ".drafts")).catch(() => [])) {
		const slug = /^(.+)-facts\.jsonl$/.exec(name)?.[1];
		if (!slug) continue;
		const path = resolve(outputs, `${slug}.md`);
		const [report, evidence] = await Promise.all([readFile(path, "utf8").catch(() => ""), readFile(resolve(outputs, `${slug}.evidence.md`), "utf8").catch(() => "")]);
		if (!report || (evidence && report.search(FACT_TAG) < 0)) continue;
		const to = resolve(outputs, ".drafts", `${slug}-unchecked.md`);
		await rename(path, to);
		moved.push(to);
	}
	return moved;
}

/**
 * Puts back a working text whose fact IDs all vanished, for example because the numbered report was copied over it:
 * without the IDs, no later correction can be checked. `known` holds the last version with IDs seen in this session.
 */
export async function restoreFactIds(cwd: string, known: Map<string, string>): Promise<{ path: string; other: string }[]> {
	const drafts = resolve(cwd, "outputs", ".drafts"), restored: { path: string; other: string }[] = [];
	const names = await readdir(drafts).catch(() => [] as string[]);
	if (!names.some((name) => name.endsWith("-facts.jsonl"))) return restored;
	for (const name of names.filter((entry) => /-(?:draft|cited|revised)\.md$/.test(entry))) {
		const path = resolve(drafts, name), text = await readFile(path, "utf8").catch(() => ""), before = known.get(path);
		if (text.search(FACT_TAG) >= 0) { known.set(path, text); continue; }
		// An empty file is a rewrite that has just begun.
		if (!before || !text.trim()) continue;
		const other = path.replace(/\.md$/, "-without-ids.md");
		await writeFile(other, text);
		await writeFile(path, before);
		restored.push({ path, other });
	}
	return restored;
}

/** Wrong divisions in the notes and drafts that a command has just written or named. */
export async function wrongResults(cwd: string, command: string): Promise<{ name: string; wrong: string[] }[]> {
	const drafts = resolve(cwd, "outputs", ".drafts"), names = await readdir(drafts).catch(() => [] as string[]);
	const texts = await Promise.all(names.filter((name) => /(?:-research-[\w-]+|-draft|-cited)\.md$/.test(name) && command.includes(name)).map(async (name) => ({ name, wrong: wrongDivisions(await readFile(resolve(drafts, name), "utf8").catch(() => "")) })));
	return texts.filter(({ wrong }) => wrong.length);
}

/** Lookups in a row after which an agent is asked to write down its corrections. */
const LOOKUPS = 6;
/** Research notes were written after 11 to 26 lookups in a dozen runs. Beyond that, an agent drifts to side topics while others wait. */
const LOOKUPS_BEFORE_NOTES = 30;

const REMOVED_ADDRESS = "(address removed: not opened or found in this run)";

/** Addresses in a provenance file that occur in no source, note, plan or fetch of the run are inventions; they are taken out. */
export async function removeInventedAddresses(cwd: string, sources: string[], record = readingRecord): Promise<{ path: string; removed: string[] }[]> {
	const outputs = resolve(cwd, "outputs"), changed: { path: string; removed: string[] }[] = [];
	const list = (dir: string) => readdir(dir).catch(() => [] as string[]);
	let known: string | undefined;
	for (const name of (await list(outputs)).filter((entry) => entry.endsWith(".provenance.md"))) {
		const path = resolve(outputs, name), text = await readFile(path, "utf8");
		const addresses = [...new Set((text.match(/https?:\/\/[^\s<>"'`|)\]]+/g) ?? []).map((address) => address.replace(/[.,;:*_]+$/, "")))];
		if (!addresses.length) continue;
		if (known === undefined) {
			const files = (await Promise.all([".drafts", ".plans"].map(async (dir) => (await list(resolve(outputs, dir))).map((file) => resolve(outputs, dir, file))))).flat();
			known = [sources.join("\n"), record(), ...await Promise.all(files.map((file) => readFile(file, "utf8").catch(() => "")))].join("\n");
		}
		const removed = addresses.filter((address) => !known!.includes(address.replace(/^https?:\/\/|\/+$/g, "")));
		if (!removed.length) continue;
		// The longest first, so that an address is not cut out of a longer one.
		await writeFile(path, [...removed].sort((left, right) => right.length - left.length).reduce((rest, address) => rest.replaceAll(address, REMOVED_ADDRESS), text));
		changed.push({ path, removed });
	}
	return changed;
}

export function registerFactLedgerTools(pi: ExtensionAPI): void {
	const shownLeftOut = new Set<string>(), answeredShown = new Map<string, number>();
	const lostHeld = new Map<string, number>();
	const lastChecked = new Map<string, string>(), withIds = new Map<string, string>();
	let openText: { path: string; text: string } | undefined;
	// The reviewer checks the same text but must not edit it: only an agent that corrects it is asked to.
	const corrects = new Set<string>();
	const texts = registerSourceCapture(pi), built = new Map<string, string>(), heldFor = new Map<string, { reviews: number; last: string }>();
	let lookups = 0;
	pi.on("tool_result", (event) => {
		if (!/^(?:bash|read)$/.test(event.toolName)) return undefined;
		const content = event.content.map((part) => part.type === "text" ? { ...part, text: shortLedger(part.text) ?? part.text } : part);
		return content.some((part, index) => part.type === "text" && part.text !== (event.content[index] as { text?: string }).text) ? { content } : undefined;
	});
	const isLookup = (name: string) => /^(?:web_search|fetch_content|get_search_content)$/.test(name);
	const at = (cwd: string | undefined, path: string) => resolve(cwd ?? process.cwd(), path.replace(/^@/, ""));
	let ownNotes: string | undefined, looked = 0;
	pi.on("tool_result", (event, ctx) => {
		if (isLookup(event.toolName)) looked += 1;
		// The brief of a researcher names the notes that it has to write.
		const path = event.toolName === "read" && /-T\d+\.md$/.test(String((event.input as { path?: unknown }).path ?? "")) ? /outputs\/\.drafts\/[\w.-]+-research-[\w-]+\.md/.exec(event.content.map((part) => part.type === "text" ? part.text : "").join("\n"))?.[0] : undefined;
		if (path) ownNotes = at(ctx.cwd, path);
	});
	pi.on("tool_call", (event) => {
		if (!isLookup(event.toolName) || !ownNotes || looked < LOOKUPS_BEFORE_NOTES || existsSync(ownNotes)) return undefined;
		return { block: true, reason: `[Feynman] ${looked} lookups and no notes yet, while the rest of the research waits for them. Read the ledger and write ${ownNotes} now, with what you have for each item of your brief. Then this lookup works again, for an item that is still missing.` };
	});
	// Agents follow the reminder below only halfway: they save facts and look up the next thing.
	pi.on("tool_call", async (event) => {
		if (!isLookup(event.toolName) || !openText || !corrects.has(openText.path) || lookups < 2 * LOOKUPS) return undefined;
		if ((await readFile(openText.path, "utf8").catch(() => undefined)) !== openText.text) return undefined;
		if (takeRecommended(event.input)) return undefined;
		return { block: true, reason: `[Feynman] ${lookups} lookups without a change to ${openText.path}. First correct the text with what you have: figures, fact IDs and claims that the sources do not support. Then this lookup works again.` };
	});
	pi.on("tool_result", async (event) => {
		if (!openText) return undefined;
		// Searches through files that were already downloaded are lookups too, but a command is never blocked.
		const command = event.toolName === "bash" ? String((event.input as { command?: unknown })?.command ?? "") : "";
		if (!isLookup(event.toolName) && !(/\b(?:grep|rg|cat|head|tail)\b|\bsed -n\b/.test(command) && !command.includes(basename(openText.path)))) return undefined;
		const { path, text } = openText, now = await readFile(path, "utf8").catch(() => text);
		if (now !== text) { openText = { path, text: now }; lookups = 0; corrects.add(path); return undefined; }
		if (!corrects.has(path)) return undefined;
		return ++lookups % LOOKUPS ? undefined : { content: [...event.content, { type: "text" as const, text: `[Feynman] ${lookups} lookups in a row without a change to ${path}, which had open problems at the last check. What you have found is lost when this session is summarized. Before you open anything else, save the facts you have and correct the text with them, then go on with the rest.` }] };
	});
	pi.on("tool_result", async (event, ctx) => {
		if (!/^(?:bash|write|edit)$/.test(event.toolName)) return undefined;
		const moved = await returnUncheckedReports(ctx.cwd).catch(() => []);
		const restored = await restoreBuiltFiles(ctx.cwd, built).catch(() => []);
		const invented = await removeInventedAddresses(ctx.cwd, texts.sources()).catch(() => []);
		const notes = invented.map(({ path, removed }) => `[Feynman] These addresses in ${path} were not opened or found in this run, so they were removed: ${removed.join(", ")}. Copy the addresses from the report's Sources list instead of writing them from memory.`);
		// Told at once: the drafts of later steps copy the results from the notes.
		for (const { name, wrong } of await wrongResults(ctx.cwd, JSON.stringify(event.input ?? ""))) notes.push(`[Feynman] ${name} has results that do not follow from their own numbers. Correct them now, also in tables and conclusions that repeat them:\n- ${wrong.join("\n- ")}`);
		for (const { path, other } of await restoreFactIds(ctx.cwd, withIds).catch(() => [])) notes.push(`[Feynman] ${path} no longer had any fact ID such as [F1a2b3c], which every later check and correction needs, so its last version with IDs was put back. What you wrote is in ${other}. Make changes in ${path} and keep the IDs. The numbered version stays in the -rendered.md file.`);
		if (restored.length) notes.push(`[Feynman] ${restored.join(" and ")} changed after the check, so the checked version was put back. Your version is in outputs/.drafts with a name that ends in -edited.md. Make the change in the cited draft and run feynman_fact_check with output again.`);
		if (!moved.length && !notes.length) return undefined;
		if (!moved.length) return { content: [...event.content, { type: "text" as const, text: notes.join("\n") }] };
		return { content: [...event.content, ...notes.map((text) => ({ type: "text" as const, text })), { type: "text" as const, text: `[Feynman] The finished report was not built by feynman_fact_check, so readers would not know that its check failed. It was moved to ${moved.join(", ")}. Fix the listed problems in the cited draft, or label what you cannot check, then run feynman_fact_check with output.` }] };
	});
	// An agent reads on and loses the figures it saw when its session is summarized. Code saves them word for word: after some lookups without a save, and once the notes are written.
	const examined = new Set<string>(), kept = new Map<string, Fact>(), risks = new Map<string, RiskFact>();
	let sinceSave = 0;
	const keepFigures = async (cwd: string, ledger: string): Promise<Fact[]> => {
		const question = projectQuestion(cwd), pages = [...new Map(storedPageIds().flatMap((id) => storedPages(id)).filter(({ url }) => !examined.has(url) && texts.get(url).length).map((page) => [page.url, page])).values()];
		if (!question || !pages.length) return [];
		for (const { url } of pages) examined.add(url);
		const facts = parseLedger(await readLedger(ledger)).facts, added: Fact[] = [];
		for (const { source, sentence } of unsavedMeasures(question, pages, (text) => hasFigures(facts, text))) {
			const result = checkFact(texts, { claim: sentence, quote: sentence, source });
			// A note says that something about the quote is unclear, such as which part of the company it is about.
			if ("fact" in result && !result.note && !facts.has(result.fact.id)) added.push(result.fact);
		}
		// Researchers saved risks from the latest annual report only, in most runs.
		for (const { source, sentence, subject } of /\brisks?\b/i.test(question) ? pages.flatMap(riskSentences) : []) {
			const result = checkFact(texts, { claim: sentence, quote: sentence, source });
			if (!("fact" in result)) continue;
			risks.set(result.fact.id, { id: result.fact.id, subject, sentence, report: result.fact.title ?? source });
			if (!facts.has(result.fact.id) && !added.some(({ id }) => id === result.fact.id)) added.push(result.fact);
		}
		if (added.length) { await mkdir(dirname(ledger), { recursive: true }); await appendFile(ledger, added.map((fact) => `${JSON.stringify(fact)}\n`).join("")); }
		for (const fact of added) if (!risks.has(fact.id)) kept.set(fact.id, fact);
		return added;
	};
	const list = (facts: Fact[]) => facts.map((fact) => `- [${fact.id}] ${fact.claim} (${fact.title ?? fact.source})`).join("\n");
	pi.on("tool_result", async (event, ctx) => {
		const say = (text: string) => ({ content: [...event.content, { type: "text" as const, text: `[Feynman] ${text}` }] });
		if (event.toolName === "feynman_fact_save") { sinceSave = 0; return undefined; }
		if (isLookup(event.toolName)) {
			const ledger = ++sinceSave % LOOKUPS ? undefined : ledgerOfBriefs(ctx.cwd);
			const added = ledger ? await keepFigures(ctx.cwd, ledger).catch(() => []) : [];
			return added.length ? say(`After ${sinceSave} lookups without a saved fact, these sentences from the documents you opened were put in the ledger, so that they are not lost when this session is summarized. Cite them by their IDs, and save your other findings with feynman_fact_save now:\n${list(added)}`) : undefined;
		}
		const found = /^(?:bash|write|edit)$/.test(event.toolName) && !event.isError ? notesIn(ctx.cwd, JSON.stringify(event.input ?? "")) : undefined;
		if (!found) return undefined;
		await keepFigures(ctx.cwd, found.ledger).catch(() => []);
		const written = await readFile(found.notes, "utf8").catch(() => ""), more = written.trim() ? riskNotes(written, [...risks.values()]) : "";
		// Told to add them, a researcher changed one line and left "competition, cybersecurity" without a fact.
		if (more) await writeFile(found.notes, `${written.trimEnd()}\n\n${more}`);
		const notes = `${written}${more}`, left = [...kept.values()].filter(({ id }) => !notes.includes(id));
		kept.clear();
		const totals = wrongTotals(notes).map(({ line, figure, working }) => `- line ${line}: the notes say ${figure}, but ${working}`);
		const foreign = otherCompany(notes, parseLedger(await readFile(found.ledger, "utf8").catch(() => "")).facts).map((item) => `- line ${item.line}, "${item.text.slice(-90)}": ${describeOther(item)}`);
		const mixed = foreign.length ? `All researchers save to one ledger, and these lines of your notes use facts of another company:\n${foreign.slice(0, 12).join("\n")}` : "";
		const sums = totals.length ? `These totals in your notes do not add up. Correct them, and every growth rate that you calculated from them:\n${totals.join("\n")}` : "";
		const wrong = [mixed, sums].filter(Boolean).join("\n\n");
		if (!left.length) return wrong ? say(wrong) : undefined;
		return say(`${wrong ? `${wrong}\n\n` : ""}The documents you opened also state these figures for the user's question, and your notes do not have them. They are in the ledger. Add each one that answers the question to your notes with its ID, and correct any line that calls such a figure missing:\n${list(left)}`);
	});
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
				title: Type.Optional(Type.String({ description: "For filings, PDFs and data files whose page title is only a file name: the title as printed in the document, such as \"Costco Wholesale Corporation Reports Fourth Quarter Results\"." })),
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
				// One proper title per source is enough; later facts from it reuse the title.
				const title = input.title ?? [...existing.values()].find((fact) => !isFileName(fact.title) && sourceKey(fact.source) === sourceKey(onlyAddress(input.source)))?.title;
				let result = checkFact(texts, title ? { ...input, title } : input);
				// One figure too many should not cost the finding: the part that the quote states is saved.
				const part = "problem" in result && result.isStated ? statedPart(input.claim.trim(), result.isStated) : undefined;
				if (part && "problem" in result) {
					const shorter = checkFact(texts, { ...input, claim: part.claim, ...(title ? { title } : {}) });
					if ("fact" in shorter) result = { fact: shorter.fact, note: [`Saved without "${part.leftOut.join('", "')}". ${result.problem}`, shorter.note].filter(Boolean).join(" ") };
				}
				if ("problem" in result) { rejected.push({ claim: input.claim, source: input.source, problem: result.problem }); continue; }
				const other = otherYear(result.fact.claim, existing.values());
				if (other) { rejected.push({ claim: input.claim, source: input.source, problem: `${other.id} gives ${other.figure} to ${other.year}. Look up which name the company itself uses for this fiscal year; it is often the year in which it ends. If ${other.id} is right, cite it, or correct the year here. If it is wrong, say so in your notes and save the fact with both names, such as "FY2026 (called FY2025 in ${other.id})".` }); continue; }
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
			let markdown = await readFile(at(ctx?.cwd, params.path), "utf8");
			const { facts, damaged } = parseLedger(await readLedger(at(ctx?.cwd, params.ledger)));
			const compared = await savedComparison(at(ctx?.cwd, params.ledger));
			if (compared && markdown.search(FACT_TAG) >= 0) {
				const placed = placeComparison(markdown, compared.text);
				if (placed !== markdown) await writeFile(at(ctx?.cwd, params.path), markdown = placed);
			}
			// The section that code wrote was checked when it was written.
			const own = ownText(markdown), check = checkDraft(own, facts, undefined, compared ? workedOut(compared.text) : []), rankings = compared ? ownRankings(markdown, compared) : [];
			// Shown twice: a question can compare things that have no figures.
			const uncompared = !compared && asksToCompare(projectQuestion(ctx?.cwd ?? process.cwd())) && (answeredShown.get("comparison") ?? 0) < 2;
			if (uncompared) answeredShown.set("comparison", (answeredShown.get("comparison") ?? 0) + 1);
			const opened = [...new Map(storedPageIds().flatMap((id) => storedPages(id)).map((page) => [`${sourceKey(page.url)} ${page.content.length}`, page])).values()];
			// Each passage counts three times at most: the words may stand in the report of another company.
			const answered = statedAfterTerm(check.absences, markdown, opened, quantities).filter(({ passage }) => (answeredShown.get(passage) ?? 0) < 3);
			for (const { passage } of answered) answeredShown.set(passage, (answeredShown.get(passage) ?? 0) + 1);
			const growth = growthToWorkOut(check.absences, markdown, [...facts.values()], quantities).filter(({ id }) => (answeredShown.get(id) ?? 0) < 3);
			for (const { id } of growth) answeredShown.set(id, (answeredShown.get(id) ?? 0) + 1);
			const named = namedAnyway(check.absences, opened).filter(({ passage }) => (answeredShown.get(passage) ?? 0) < 3);
			for (const { passage } of named) answeredShown.set(passage, (answeredShown.get(passage) ?? 0) + 1);
			const ok = check.blocking === 0 && !rankings.length && !uncompared && !answered.length && !growth.length && !named.length;
			// Work that stays in the agent's memory is lost when a long session is summarized, so the same list comes back again and again.
			const unchanged = !ok && lastChecked.get(at(ctx?.cwd, params.path)) === markdown;
			lastChecked.set(at(ctx?.cwd, params.path), markdown);
			// The draft stays as it is: the verifier corrects its copy.
			const working = at(ctx?.cwd, params.path).replace(/-draft\.md$/, "-cited.md");
			const before = openText;
			openText = ok ? undefined : { path: working, text: working === at(ctx?.cwd, params.path) ? markdown : await readFile(working, "utf8").catch(() => markdown) };
			// Checking the same text again is no correction.
			if (!before || !openText || before.path !== openText.path || before.text !== openText.text) lookups = 0;
			// Only the verifier starts from the draft.
			if (working !== at(ctx?.cwd, params.path)) corrects.add(working);
			if (markdown.search(FACT_TAG) >= 0) withIds.set(at(ctx?.cwd, params.path), markdown);
			const written: string[] = [], judgments = judgmentsIn(own, sentences);
			if (params.output && at(ctx?.cwd, params.output) === at(ctx?.cwd, params.path)) throw new Error("output must differ from path: the draft with fact IDs is needed for later corrections.");
			// With a copy as path, the text with fact IDs would still be lost: these two names belong to it.
			if (params.output && /-(?:draft|cited|revised)\.md$/.test(params.output)) throw new Error(`${params.output} is the name of the text with fact IDs, which later corrections need. Keep that text there, give it as path, and write the numbered version to ${params.output.replace(/-(?:draft|cited|revised)\.md$/, "-rendered.md")}.`);
			let held = ok && params.output ? await missingReview(at(ctx?.cwd, params.output), params.ledger, judgments) : undefined, warning = "";
			if (held) {
				// Asking the same thing for ever helps nobody: after two new reviews the report is written and says what was not reviewed.
				const before = heldFor.get(held.path) ?? { reviews: 0, last: "" };
				const reviews = before.reviews + (held.review && held.review !== before.last ? 1 : 0);
				heldFor.set(held.path, { reviews, last: held.review });
				if (reviews > 2) { warning = "> **Review incomplete:** the reviewer did not check every comparison or every part of the question. Check the conclusions against the figures yourself.\n\n"; held = undefined; }
			}
			// Shown once: the agent decides whether a passage answers the question.
			const sources = new Set([...facts.values()].map((fact) => sourceKey(fact.source)));
			const pages = () => opened.filter(({ url }) => sources.has(sourceKey(url)));
			// Also for claims whose searches were run: they may have been run in a document that does not have the figure.
			// Every opened page counts: a filing that was read without saving a fact is where the figure tends to be.
			const statedInSources = check.absences.length ? contradictionsOf(check.absences, savedQuantities(facts), opened, quantities) : [];
			const noAnnualReport = check.absences.length ? annualReportsNotOpened([...facts.values()], opened) : [];
			// Held once: some companies publish no annual report.
			const unread = ok && params.output && !held ? noAnnualReport.filter((title) => !shownLeftOut.has(title)) : [];
			for (const title of unread) shownLeftOut.add(title);
			// Also held once: a filing may be out of reach.
			const unreadFilings = ok && params.output && !held && !shownLeftOut.has("filings not read") ? filingsNotRead(markdown.split("\n").flatMap(sentences)) : [];
			if (unreadFilings.length) shownLeftOut.add("filings not read");
			const leftOut = ok && params.output && !held ? [...statedInSources, ...figuresLeftOut(markdown, savedQuantities(facts), pages(), quantities)].filter(({ passage }) => !shownLeftOut.has(passage)) : [];
			for (const { passage } of leftOut) shownLeftOut.add(passage);
			// Held once for each company: the agent may have a reason to name only some.
			const ledgerPath = at(ctx?.cwd, params.ledger), notePrefix = basename(ledgerPath).replace(/facts\.jsonl$/, "research-");
			const noteNames = ok && params.output && !held ? (await readdir(dirname(ledgerPath)).catch(() => [] as string[])).filter((name) => name.startsWith(notePrefix) && name.endsWith(".md")) : [];
			const fewRisks = risksLeftOut(markdown, await Promise.all(noteNames.map(async (name) => ({ name, text: await readFile(resolve(dirname(ledgerPath), name), "utf8").catch(() => "") })))).filter(({ notes }) => !shownLeftOut.has(`risks ${notes}`));
			for (const { notes } of fewRisks) shownLeftOut.add(`risks ${notes}`);
			const rendered = ok && params.output && !held && !leftOut.length && !unread.length && !unreadFilings.length && !fewRisks.length ? renderReport(markdown, facts) : undefined;
			// A source that exists may not vanish between the draft and the report. An agent can ignore a hint, so nothing is written until it is back.
			let lost: { entry: string; foundTitle: string }[] = [];
			if (rendered) {
				// The checked text is <slug>-cited.md, whatever name the report gets.
				const draftPath = at(ctx?.cwd, params.path).replace(/(?:-[a-z]+)?\.md$/, "-draft.md"), times = lostHeld.get(draftPath) ?? 0;
				const draft = draftPath === at(ctx?.cwd, params.path) ? undefined : await readFile(draftPath, "utf8").catch(() => undefined);
				if (draft && times < 3) lost = await droppedRealSources(draft, rendered.report);
				lostHeld.set(draftPath, lost.length ? times + 1 : times);
			}
			if (rendered && params.output && !lost.length) {
				const evidence = rendered.evidence;
				const report = warning ? rendered.report.replace(/^(# .*\n+)?/, (title) => `${title}${warning}`) : rendered.report;
				const reportPath = at(ctx?.cwd, params.output), evidencePath = reportPath.replace(/(?:\.md)?$/, ".evidence.md");
				await mkdir(dirname(reportPath), { recursive: true });
				await Promise.all([writeFile(reportPath, report), writeFile(evidencePath, evidence)]);
				written.push(reportPath, evidencePath);
				built.set(reportPath, report).set(evidencePath, evidence);
			}
			return reply({
				ok, ...(!ok && /-draft\.md$/.test(params.path) ? { firstStep: `If you are the verifier: run \`cp -n ${params.path} ${params.path.replace(/-draft\.md$/, "-cited.md")}\` now, before you open any source. Correct that copy after every few claims, and check it instead of the draft.` } : {}), ...(unchanged ? { textUnchanged: `${params.path} has not changed since your last check. Write your corrections into the text now, before you open another source, a few lines at a time. For each problem, a saved fact probably exists already: look in the ledger first.` } : {}), factsInLedger: facts.size, factsUsed: check.used.length, ...check.problems,
				labelledAsUnchecked: check.labelled, claimsWithoutFact: check.untagged.slice(0, 25), claimsWithoutFactTotal: check.untagged.length,
				...(uncompared ? { comparisonMissing: "The question asks for a comparison. Run feynman_compare with each measure for every subject and full year. Code then writes the table and the sentences that say who is higher, and puts them into this text. If the question compares things without figures, run this check again." } : {}),
				...(rankings.length ? { ownRankings: { action: "These sentences rank the subjects in your own words. Code wrote the comparison in the section \"Comparison by figures\". Describe each subject by itself, or repeat a sentence of that section word for word. For a measure that is missing there, run feynman_compare again with all measures.", sentences: rankings } } : {}),
				...(growth.length ? { growthToWorkOut: { action: "The text says that a growth rate is not disclosed, but these facts give the amounts of several years. Work out the growth for each year that the question asks for and write the formula, for example (our calculation from [F1a2b3c]: 99.6 ÷ 79.3 − 1). Then say only that the company does not print the percentage itself.", facts: growth.map(({ id, claim }) => `[${id}] ${claim}`) } } : {}),
				...(named.length ? { namedInSource: { action: "The text says that a company or filing does not name or list something, but the words you searched for stand in these passages about risks. If they belong to that company, save a passage with feynman_fact_save and write what the filing says about the subject and in which connection. That it has no heading of its own is not worth a sentence without that.", passages: named } } : {}),
				...(answered.length ? { searchFoundIt: { action: "The text says that something is not disclosed or not found, but an opened source states the amount right behind the words you searched for. Save this passage with feynman_fact_save, give the figure for each period in the text, and correct every sentence and conclusion that was built on its absence.", passages: answered } } : {}),
				...(statedInSources.length ? { statedInSources, statedInSourcesNote: STATED_NOTE } : {}),
				...(noAnnualReport.length ? { annualReportNotOpened: { action: `${unread.length ? "Nothing was written yet. " : ""}The text says that something is not disclosed or not found, but nobody opened the annual report (such as Form 10-K) of the companies behind these releases. It gives yearly figures by segment that a release leaves out. Open it, search it for what the text calls missing, and save a fact or name that search.`, releases: noAnnualReport } } : {}),
				...(unreadFilings.length ? { filingsNotRead: { action: "Nothing was written yet. The text says that a filing was not read, although filings are public. Open it now (sec.gov for companies listed in the United States) with fetch_content, search it with get_search_content and findText, for example for \"Risk Factors\", save what the text needs with feynman_fact_save, cite the filing instead of a site that lists its headings, and remove the remark. If it really cannot be opened, keep the remark and run this tool with output again.", sentences: unreadFilings } } : {}),
				...(damaged.length ? { damagedLedgerEntries: damaged } : {}),
				...(judgments.length ? { judgmentsToCheck: judgments.slice(0, 40) } : {}),
				...(held ? { reviewIncomplete: `Nothing was written, because ${held.path} lacks:\n- ${held.gaps.join("\n- ")}\n${held.review ? `Run the reviewer agent with this task: "Add what is listed below to ${held.path}. Keep the rest of that file as it is, and do not repeat the whole review." Put the list above into the task.` : "Run the reviewer agent with the task text of your workflow, word for word."} Do not write the review yourself. Then correct the text and run this tool with output again.` } : {}),
				...(fewRisks.length ? { risksLeftOut: { action: "Nothing was written yet. The research notes name these risks of the company, and the text does not. Add each one that the filing names in a few words, with a fact: search the filing with get_search_content and findText, and save the sentence with feynman_fact_save. Name none that the filing does not. Then run this tool with output again.", companies: fewRisks } } : {}),
				...(leftOut.length ? { figuresLeftOut: { action: "Nothing was written yet. The text calls something not found or not disclosed, but these passages in its own sources name what was searched for and state amounts that no fact carries. If one answers the question, also in another form such as sales in dollars for each year, save it with feynman_fact_save and correct the text, the summary and every table. A growth rate can be calculated from two years. Then run this tool with output again.", passages: leftOut } } : {}),
				...(lost.length ? { droppedButReal: { action: "Nothing was written yet. The draft listed these sources, this check found that they exist, and the report no longer lists them, or lists them and no longer says anything about them. Not having opened a source is no reason to remove it. Open each one, restore what the draft said about it if the source supports that, and save a fact for each figure. If you only confirm that it exists, list it with its title and link under `## Also mentioned`. Then run this tool with output again.", sources: lost } } : {}),
				...(params.output ? { written: ok && !held && !leftOut.length && !unread.length && !unreadFilings.length && !fewRisks.length && !lost.length ? written : `Nothing was written. ${unreadFilings.length ? "Look at filingsNotRead first." : lost.length ? "Look at droppedButReal first." : unread.length ? "Look at annualReportNotOpened first." : held ? "Complete the review first." : leftOut.length ? "Look at figuresLeftOut first." : fewRisks.length ? "Look at risksLeftOut first." : "Fix the problems above first."}` } : {}),
				...(ok ? {} : { nextSteps: [
					"figuresNotInFact: the cited quote does not state this figure. Use the source's figure, or cite the fact that states it (savedAs lists facts with the same figure).",
					"figuresWithoutFact: open the source, save the fact with feynman_fact_save, and add its ID after the claim. If the cited source does not state it, search the other sources and the web for the figure before removing it.",
					"wrongCalculations: code repeated the calculation from the facts you cite and got the result in `working`. Correct the number everywhere it appears.",
					"calculationsNotReproduced: no ratio, growth rate, difference or sum of the cited facts gives this number. `closest` is a pair of figures that comes near it, which may be the intended calculation or a coincidence: recalculate before you change anything. Write the facts and the formula inside the label, with the figures as the facts state them: (our calculation from [F1a2b3c], [F4d5e6f]: 11,685 ÷ 10,383 − 1). Code then repeats that formula, with + − × ÷ and brackets. Only for what these cannot express, write (our calculation, not repeated by code: <formula>).",
					"swappedLabels: the sentence calls a figure adjusted that stands in a reported column, or the reverse. `columns` gives the heading of each figure in the source table. Correct the label here and wherever the figure is repeated.",
					"wrongSubjects: no fact cited here mentions the names in `names`, so the figure may belong to something else, such as the whole company instead of one part of it. Read the quote and its context, and name what the source names. If the figure is right, cite a fact that says whose it is. If the name is a source, the cited fact comes from another one: remove the name or cite a fact from that source.",
					"wrongMeanings: the words contradict the figures next to them: a direction that the pair of figures does not show, two measures under one name, or a fiscal year other than the one that the cited fact gives. Companies name their own fiscal years: use the name from the filing everywhere, also in the text around the figure. If the source does give the figure for the year you wrote, save a fact that says so and cite it. Correct the words, or describe each pair on its own.",
					"exclusiveClaims: \"additionally discloses\", \"unlike\", \"only X has\" or \"both name A; X flags B; Y flags C\" also says that the other side does not have it. Search the other side's main source for each thing named. If it is there, say that both have it. Otherwise add (searched for \"term\") with the terms you searched for in that source.",
					"claimsOfAbsence: the sentence says that something is not disclosed, reported or applicable, or that you did not get it. Fetch the main source, such as the annual report, and search its full text with get_search_content and findText for at least two short terms, including the plain word, such as \"eCommerce\". If you find it, save the fact and correct the sentence. If not, add (not found; searched for \"first term\", \"second term\"). Code compares the terms with the searches that were run. notSearched lists terms without a search. savedAs lists facts in the ledger that do state it and that the text does not use: correct the sentence and cite them. A list of searches is not enough then.",
					"If a real source cannot be opened, keep the claim and add (not checked against the full text). For a number you worked out, name the facts and the formula: (our calculation from [F1a2b3c], [F4d5e6f]: 11,685 ÷ 10,383 − 1). Code then repeats it. These problems are never false alarms to accept: the report is not written until they are gone.",
				] }),
			});
		},
	});
}
