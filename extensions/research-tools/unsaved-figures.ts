import { amount } from "./calculations.js";
import type { Quantity } from "./fact-ledger.js";
import { withoutTags } from "./source-text.js";

const SEARCH_LIST = /\bsearched (?:[^()"“]{0,80} )?for:?\s*((?:["“][^"”]+["”](?:\s*(?:,|and|or)\s*)*)+)/gi;
/** Words that name a period or a form of figure, not the subject of the search. */
const NOT_A_TOPIC = /^(?:full[- ]year|annual|fiscal(?: \d+)?|quarter(?:ly)?|total|growth|increased?|(?:net |total |comparable )?(?:sales|revenue|income)|fees?|percent(?:age)?|\d+)$/i;

const NEAR = 170;

export type LeftOut = { source: string; passage: string };

/**
 * Sentences in the sources of the report that name what the draft calls not found, and state amounts that no saved
 * fact carries. "Not disclosed" is often written after a search that did show the figures in another form.
 */
export function figuresLeftOut(markdown: string, saved: Quantity[], pages: { url: string; content: string }[], read: (text: string) => Quantity[]): LeftOut[] {
	const terms = [...new Set([...markdown.matchAll(SEARCH_LIST)].flatMap((match) => [...match[1]!.matchAll(/["“]([^"”]+)["”]/g)].map((term) => term[1]!.trim().toLowerCase())))].filter((term) => term.length > 3 && !NOT_A_TOPIC.test(term));
	return passagesAbout(terms, saved, pages, read);
}

function passagesAbout(terms: string[], saved: Quantity[], pages: { url: string; content: string }[], read: (text: string) => Quantity[]): LeftOut[] {
	if (!terms.length) return [];
	const known = saved.map(amount).filter(Number.isFinite), found: (LeftOut & { amounts: number })[] = [];
	for (const { url, content } of new Map(pages.map((page) => [page.url, page])).values()) {
		const text = withoutTags(content).replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " "), lower = text.toLowerCase();
		for (const term of terms) for (let at = lower.indexOf(term); at >= 0; at = lower.indexOf(term, at + term.length)) {
			if (/[a-z]/.test(lower[at - 1] ?? "") || /^(?!s\b)[a-z]/.test(lower.slice(at + term.length, at + term.length + 2))) continue;
			// The sentence, or as much of it as stands near the term: a table before it has no full stop.
			const before = text.slice(Math.max(0, at - NEAR), at), after = text.slice(at, at + term.length + NEAR);
			const passage = (before.split(/[.!?;]\s+(?=[A-Z]|$)/).at(-1)! + after.split(/(?<=[.!?;])\s+(?=[A-Z\d•])/)[0]!).trim();
			const amounts = read(passage).filter((item) => /^[bmt]$/.test(item.unit) && item.currency).map(amount);
			if (amounts.length < 2 || amounts.some((item) => known.some((other) => Math.abs(item - other) <= 1e-6 * item))) continue;
			if (!found.some((item) => item.passage.includes(passage.slice(-60)))) found.push({ source: url, passage: `…${passage}…`, amounts: amounts.length });
		}
	}
	return found.sort((left, right) => right.amounts - left.amounts).slice(0, 5).map(({ source, passage }) => ({ source, passage }));
}

const PLAIN_WORD = /^(?:a|an|the|and|or|of|in|on|as|for|to|by|with|from|at|is|are|was|were|be|not|no|nor|only|neither|either|both|it|its|their|this|that|these|full|year|line|lines|total|company|companies|report|reports|reported|disclose|discloses|disclosed|state|states|stated|publish|publishes|published|standalone|absolute|separate|separately|figure|figures|amount|amounts|dollars?|materials?|read|release|releases|filings?|found|searched)$/;

/** What a statement such as "reports no membership-fee line" is about: a table row's label, or pairs of words in the sentence. */
export function topicsOf(statement: string): string[] {
	const row = /^\s*\|([^|]*)\|/.exec(statement), said = statement.replace(/\*+/g, "").replace(/^[-•\s]+/, "");
	const absent = /\bno\s+((?:(?!\bno\s)[^.;:|()[\]])+?)\s+(?:is|are|was|were)\s+(?:\w+\s+)?(?:disclosed|reported|published|stated|provided|given|broken out)\b/i.exec(said)?.[1]?.replace(/["“”]/g, "");
	const alone = /\bno\s+(?:standalone|stand-alone|separate|dedicated)\s+([^.;:|()[\]]{3,80}?)\s+(?:lines?|figures?|amounts?|numbers?|totals?|breakdowns?|disclosures?)\b/i.exec(said)?.[1]?.replace(/["“”]/g, "");
	const what = row?.[1] ?? absent ?? alone ?? /\b(?:reports?|discloses?|publish(?:es)?|provides?|gives?|states?)\s+no\s+([^.,;:|([]+)/i.exec(said)?.[1]
		?? /(?:\bnot|n't)\s+(?:\w+\s+)?(?:disclose|report|publish|state|break out)\s+([^.,;:|([]+)/i.exec(said)?.[1]
		?? /\b(?:shows?|gives?|discloses?|provides?|states?|includes?|contains?)\s+only\s+([^.,;:|([]+)/i.exec(said)?.[1]
		?? /\bonly\s+((?:the\s+)?(?:Q[1-4]|quarterly|segment)\b[^.,;:|([]+)/i.exec(said)?.[1]
		?? /([^.;|()]+?):?\s+(?:(?:is|are|was|were)\s+)?(?:not|never)\b/i.exec(said)?.[1] ?? "";
	const text = what.replace(/\[[^\]]*\]|["“][^"”]*["”]|\([^)]*\)/g, " , ").replace(/\*+/g, "").toLowerCase().replace(/\becommerce\b/g, "e-commerce");
	const topics = new Set<string>();
	for (const part of text.split(/[^a-z\s'’-]+/)) {
		const words = part.trim().split(/\s+/).filter(Boolean);
		for (const [index, word] of words.entries()) {
			if (/^[a-z]+-[a-z]{3,}$/.test(word) && word !== "full-year") { topics.add(word.replace("-", " ")); topics.add(word.replace("-", "")); topics.add(word); }
			const next = words[index + 1];
			if (next && !word.includes("-") && ![word, next].some((item) => item.length < 3 || PLAIN_WORD.test(item))) topics.add(`${word} ${next}`);
		}
	}
	return [...topics].map((topic) => topic.replace(/s$/, "")).filter((topic) => topic.length > 5 && !NOT_A_TOPIC.test(topic));
}

/** Facts about the same company that state an amount for what the statement calls not disclosed. */
export function factsAgainst<T extends { claim: string }>(statement: string, facts: T[], read: (text: string) => Quantity[], limit = 3): T[] {
	const topics = topicsOf(statement).filter((topic) => !/^(?:net|total|other|comparable|operating|net-sales) ?(?:sale|revenue|income)?$/.test(topic));
	return facts.filter(({ claim }) => {
		const subject = /^[\p{Lu}][\p{L}\d&.-]+/u.exec(claim)?.[0], said = claim.toLowerCase();
		return subject && statement.includes(subject) && topics.some((topic) => new RegExp(`(?<![a-z])${topic}`).test(said)) && read(claim).some((item) => item.currency && /^[bmt]$/.test(item.unit));
	}).slice(0, limit);
}

const plain = (text: string) => text.toLowerCase().replace(/\be-commerce\b/g, "ecommerce");
/** "full-year e-commerce growth rate": what grew, without the words that only describe the rate. */
const GREW = /((?:[\p{L}'’-]+\s+){1,4})growth\b/giu;
const NOT_WHAT_GREW = /^(?:full-year|full|year|annual|yearly|total|global|the|an?|its|their|any|of|for|in|and|or|only|both|company|companywide|consolidated|percentage|explicit|separate|no|not|absolute|dollars?|segment|comp|comp-sales|comparable|comparable-sales|sales|revenues?|income|net|fiscal|computed|inferred|on|quarterly|strong|rate|with|has|state[sd]?|disclose[sd]?|give[sn]?|report(?:s|ed)?|print(?:s|ed)?)$/;

/**
 * "No full-year e-commerce growth is disclosed", while saved facts give the amounts of two or three years. The reader
 * asked for the growth, and it can be worked out. A fact counts as done once the text divides its amounts.
 */
export function growthToWorkOut<T extends { id: string; claim: string }>(absences: string[], markdown: string, facts: T[], read: (text: string) => Quantity[]): T[] {
	const lines = markdown.split("\n"), found = new Set<T>();
	for (const text of absences) {
		const names = new Set([...text.matchAll(/(?<![\p{L}\d])\p{Lu}[\p{L}'’]+/gu)].map((match) => match[0].toLowerCase()).filter((word) => word !== "ecommerce"));
		const topics = [...plain(text.replace(/["“][^"”]*["”]|\[[^\]]*\]/g, " , ")).matchAll(GREW)].flatMap((match) => match[1]!.trim().split(/\s+/)).filter((word) => word.length > 3 && !NOT_WHAT_GREW.test(word) && !names.has(word));
		// The company often stands only at the start of the paragraph.
		const line = lines.find((item) => item.includes(text.slice(0, 60))) ?? text;
		for (const fact of topics.length ? facts : []) {
			const { id, claim } = fact, said = plain(claim), who = [...claim.matchAll(/(?<![\p{L}\d])\p{Lu}[\p{L}\d&.-]{2,}/gu)].map((match) => match[0]).filter((name) => !/^(?:FY|Q\d|Net|Total|Operating|Fiscal|Membership|Digitally)/.test(name));
			const amounts = new Set(read(claim).filter((item) => item.currency && /^[bmt]$/.test(item.unit)).map(amount));
			if (amounts.size > 1 && !/\d\s?%|\bgrowth\b/i.test(claim) && (claim.match(/\b(?:FY\s?|fiscal (?:year )?)?20\d\d\b|\bFY\s?\d\d\b/gi) ?? []).length > 1
				&& topics.every((topic) => new RegExp(`(?<![\\p{L}])${topic}(?![\\p{L}])`, "u").test(said)) && who.some((name) => line.includes(name))
				&& !new RegExp(`\\[${id}\\][^.\\n]{0,8}:[^÷\\n]{0,60}÷`).test(markdown)) found.add(fact);
		}
	}
	return [...found];
}

/** Passages that state amounts for what a draft says is not disclosed. */
export const contradictionsOf = (statements: string[], saved: Quantity[], pages: { url: string; content: string }[], read: (text: string) => Quantity[]): LeftOut[] =>
	[...new Set(statements.flatMap(topicsOf))].map((topic) => passagesAbout([topic], saved, pages, read).slice(0, 2)).flatMap((found) => found.map((item, rank) => ({ ...item, rank })))
		.sort((left, right) => left.rank - right.rank).map(({ source, passage }) => ({ source, passage }))
		.filter(({ passage }, index, all) => all.findIndex((other) => other.passage === passage) === index).slice(0, 6);

/**
 * "No fee figure (searched for "membership fee")", while an opened report says "Membership fee revenue was $4.4 billion".
 * The amount stands right behind the searched words, so the search did find it. Nothing is returned once the text states the amount.
 */
export function statedAfterTerm(absences: string[], markdown: string, pages: { url: string; content: string }[], read: (text: string) => Quantity[]): LeftOut[] {
	const terms = [...new Set(absences.flatMap((text) => [...text.matchAll(SEARCH_LIST)]).flatMap((match) => [...match[1]!.matchAll(/["“]([^"”]+)["”]/g)].map((term) => term[1]!.trim().toLowerCase())))].filter((term) => /[a-z][\s-]+[a-z]/.test(term) && !NOT_A_TOPIC.test(term));
	const amounts = (text: string) => read(text).filter((item) => item.currency && /^[bmt]$/.test(item.unit)).map(amount), known = amounts(markdown), found = new Map<string, LeftOut>();
	for (const { url, content } of terms.length ? pages : []) {
		const text = withoutTags(content).replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ");
		for (const term of terms) {
			const stated = new RegExp(`(?<![a-z])${term.replace(/[^\w\s]/g, "\\$&")}s?(?:\\s(?!was|were|is|are)[a-z]+){0,2}\\s(?:was|were|is|are|totall?ed|amounted to|reached)\\s(?:approximately |about |nearly )?[$€£]\\s?\\d[^;]{0,160}?(?:\\.\\s|$)`, "gi");
			for (const [passage] of text.matchAll(stated)) if (!amounts(passage).some((item) => known.some((other) => Math.abs(item - other) <= 1e-6 * item)) && amounts(passage).length) found.set(passage, { source: url, passage: passage.trim() });
		}
	}
	return [...found.values()].slice(0, 4);
}

const RELEASE = /earnings?[\s_+-]*release|press release|operating results|\b8-K\b|ex-?99|quarterly results/i;
const ANNUAL = /\bannual report\b|\b(?:form )?(?:10|20|40)-[KF]\b/i;
type Page = { url: string; title?: string; content: string };
/** The number that the SEC gives a company, from a path such as /data/104169/ or a filing number such as 0000104169-26-000032. */
const filer = (url: string) => (/\/data\/0*(\d{4,10})\//.exec(url) ?? /\b0*(\d{4,10})-\d\d-\d{6}\b/.exec(url))?.[1];

/**
 * Releases of companies whose annual report nobody opened. "Not disclosed" after a search of a release says little:
 * the annual report gives the yearly figures by segment that a release leaves out.
 */
export function annualReportsNotOpened(sources: { source: string; title?: string }[], opened: Page[]): string[] {
	const annual = opened.map((page) => ({ page, start: `${page.title ?? ""} ${page.url} ${withoutTags(page.content.slice(0, 20_000)).slice(0, 6000)}` }))
		.filter(({ page, start }) => ANNUAL.test(start) && !RELEASE.test(`${page.title ?? ""} ${page.url}`) && page.content.length > 20_000);
	const missing = new Map<string, string>();
	for (const { source, title = "" } of sources) {
		if (!RELEASE.test(`${title} ${source}`) || !/^https?:/.test(source)) continue;
		const host = new URL(source).hostname.split(".").at(-2)!, name = (host === "sec" ? /[A-Z][\w&'’-]{2,}/.exec(title)?.[0] : host)?.toLowerCase(), id = filer(source);
		if (!name && !id) continue;
		if (annual.some(({ page, start }) => id && filer(page.url) === id || name && start.toLowerCase().includes(name))) continue;
		missing.set(id ?? name!, title || source);
	}
	return [...missing.values()];
}
