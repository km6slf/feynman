import type { Column } from "./table-columns.js";

/** Checks of what a sentence says about its figures, for mistakes that follow a fixed pattern. */
type Cited = { claim: string; quote: string; authors?: string[]; title?: string; context?: string; source: string; columns?: Column[] };

const TAGS = /\[[^\]]*\bF[0-9a-f]{6}[^\]]*\]/g;
const plain = (text: string) => text.toLowerCase().replace(/[’`]/g, "'").replace(/[*_]/g, "");
const NAME = /\b[A-Z][\w&'’-]*(?:\s+(?:[A-Z][\w&'’-]*|U\.S\.))+/g;
/** Capitalised words that name a period or a document, not a subject. */
const NOT_A_SUBJECT = /^(?:Q[1-4]|FY\s?\d*|Annual|Report|Release|Form|Item|Section|Table|Figure|Appendix|Fiscal|Year|Quarter|January|February|March|April|May|June|July|August|September|October|November|December|The|In|Both|For|At|On|And|Its|This|These|Total|Net|Operating|Sales|Income|Revenue|Excluding|Including|Adjusted|Reported|FX)$/i;

function subjectsIn(text: string): string[] {
	return (text.replace(TAGS, " ").match(NAME) ?? []).flatMap((name) => {
		const words = name.split(/\s+/);
		return words.slice(1).map((word, index) => [words[index]!, word]).filter((pair) => !pair.some((word) => NOT_A_SUBJECT.test(word) || /\d|&/.test(word))).map((pair) => pair.join(" "));
	});
}

/**
 * Names that a passage gives to its figures although no fact it cites mentions them, such as "Sam's Club"
 * for a figure of the whole company. Only names that the ledger uses elsewhere count.
 */
export function foreignSubjects(sentence: string, facts: Map<string, Cited>, ledgerText: string): { names: string[]; ids: string[] }[] {
	const row = /^\s*\|/.test(sentence), cells = row ? sentence.split("|").slice(1, -1) : [], passages: string[] = [];
	if (row) passages.push(...cells.slice(1).map((cell) => `${cells[0]} : ${cell}`));
	else {
		let from = 0;
		for (const tag of sentence.matchAll(TAGS)) { passages.push(sentence.slice(from, tag.index! + tag[0].length)); from = tag.index! + tag[0].length; }
	}
	return passages.flatMap((passage) => {
		const ids = [...new Set(passage.match(/\bF[0-9a-f]{6}\b/g) ?? [])].filter((id) => facts.has(id));
		if (!ids.length || !/\d/.test(passage.replace(TAGS, "").replace(/\b(?:FY\s?|20)\d\d(?:\d\d)?\b/g, ""))) return [];
		const known = plain(ids.map((id) => { const fact = facts.get(id)!; return [fact.claim, fact.quote, fact.title, fact.context, fact.source, ...(fact.columns ?? []).map(({ heading }) => heading)].join(" "); }).join(" "));
		const names = [...new Set(subjectsIn(passage))].filter((name) => ledgerText.includes(plain(name)) && !known.includes(plain(name)));
		return names.length ? [{ names, ids }] : [];
	});
}

const SCOPE = /\b(?:our|its|their|the company's)\s+(international|foreign|overseas|domestic|u\.s\.|canadian|european|asian|chinese|mexican)\s+(?:markets?|operations|segments?|business(?:es)?|stores|clubs|warehouses|subsidiaries)\b/g;
const SAME_SCOPE: Record<string, RegExp> = { international: /\b(?:international|intl|foreign|overseas|abroad|outside)/i, "u.s.": /\bU\.?S\b|\bdomestic|\bAmerica|United States/i, canadian: /\bcanad/i, chinese: /\bchin/i, mexican: /\bmexic/i, european: /\beurop/i, asian: /\basia/i };
SAME_SCOPE.foreign = SAME_SCOPE.overseas = SAME_SCOPE.international!;
SAME_SCOPE.domestic = SAME_SCOPE["u.s."]!;

/** "Bolt's online sales grew by $6.3 billion", from a quote about "our international markets": a part is reported as the whole. */
export function leftOutScope(sentence: string, facts: Map<string, Cited>): string[] {
	const text = sentence.replace(TAGS, " "), digits = (part: string) => new Set((part.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).filter((item) => !/^20\d\d$/.test(item)));
	const stated = digits(text);
	return [...new Set(sentence.match(/\bF[0-9a-f]{6}\b/g) ?? [])].flatMap((id) => {
		const quote = facts.get(id)?.quote;
		if (!quote || ![...digits(quote)].some((item) => stated.has(item))) return [];
		const scopes = [...new Set([...plain(quote).matchAll(SCOPE)].map((match) => match[1]!))];
		// "28 in total: 18 in the U.S., five in our Canadian segment" also gives the whole.
		if (/\btotal\b/i.test(quote) || Object.values(SAME_SCOPE).some((words) => words.test(quote) && !scopes.some((scope) => SAME_SCOPE[scope] === words))) return [];
		return scopes.length && !scopes.some((scope) => SAME_SCOPE[scope]!.test(text)) ? [`the quote of ${id} is only about the ${scopes.join(" and ")} part of the company, and the sentence does not say so. Name that part, or use the figure for the whole`] : [];
	});
}

/**
 * "(cooking-agi measuring [F1]; Sampling Is Not Selecting [F1])": a label in brackets names one source and the
 * fact behind it comes from another. Only labels that belong to another source of the report count.
 */
export function foreignSources(sentence: string, facts: Map<string, Cited>, listed: string[]): { names: string[]; ids: string[] }[] {
	const about = (fact: Cited) => plain([fact.source, fact.title, ...(fact.authors ?? [])].join(" "));
	return [...sentence.matchAll(/[(;]\s*([A-Za-z][^()[\];:|]{2,60}?)\s*\[(F[0-9a-f]{6}(?:\s*[,;]\s*F[0-9a-f]{6})*)\]/g)].flatMap((match) => {
		const ids = match[2]!.split(/\s*[,;]\s*/).filter((id) => facts.has(id)), first = /[A-Za-z][\w'’-]{3,}/.exec(match[1]!)?.[0];
		// "(Nature 2025 [F1])" names a place of publication and "(release figure [F1])" a kind of document.
		if (!ids.length || !first || /^(?:[A-Z]{3,}|[A-Z][a-z]+)\s+(?:19|20)\d\d$/.test(match[1]!.trim()) || /^(?:release|report|figure|quote|page|table|annual|quarter|filing|official|company|same|this|that|from|both|with|also)/i.test(first)) return [];
		const name = plain(first), sources = new Set(ids.map((id) => facts.get(id)!.source));
		// A listed entry for the same paper, under any copy of it, carries the names of its authors.
		const titles = ids.map((id) => plain(facts.get(id)!.title ?? "").split(":")[0]!).filter((title) => title.length > 12), addresses = [...sources].map((source) => /\d{4}\.\d{4,5}/.exec(source)?.[0] ?? plain(source));
		if (listed.map(plain).some((text) => text.includes(name) && [...titles, ...addresses].some((part) => text.includes(part)))) return [];
		const own = [...facts.values()].filter(({ source }) => sources.has(source)).map((fact) => `${about(fact)} ${plain(`${fact.claim} ${fact.quote} ${fact.context ?? ""}`)}`).join(" ");
		const others = [...[...facts.values()].filter(({ source }) => !sources.has(source)).map(about), ...listed.map(plain)];
		return !own.includes(name) && others.some((text) => text.includes(name)) ? [{ names: [match[1]!.trim()], ids }] : [];
	});
}

export const textOfLedger = (facts: Map<string, Cited>): string => plain([...facts.values()].map(({ claim, quote }) => `${claim} ${quote}`).join(" "));

// "Improved" is left out: a lower error rate is an improvement.
const UP = "accelerat(?:ed|es|ing)|ros(?:e)|ris(?:es|ing)|increas(?:ed|es|ing)|climb(?:ed|s|ing)|grew|widen(?:ed|s|ing)|expand(?:ed|s|ing)|ticked up|edged up";
const DOWN = "compress(?:ed|es|ing)|fad(?:ed|es|ing)|slow(?:ed|s|ing)|decelerat(?:ed|es|ing)|declin(?:ed|es|ing)|fell|fall(?:s|ing)|decreas(?:ed|es|ing)|slipp(?:ed|ing)|slips|dropp(?:ed|ing)|drops|shr(?:ank|inks|inking)|narrow(?:ed|s|ing)|ticked down|edged down";
const PAIR = /([+−-]?)\$?(\d[\d,]*(?:\.\d+)?)\s?(%|pp|[BMK]\b|billion|million)?\s*(?:→|->|⟶)\s*([+−-]?)\$?(\d[\d,]*(?:\.\d+)?)/g;

// "+8% FY2026 vs +6% FY2025", "4.3% in fiscal 2026, compared with 4.8% in fiscal 2025".
const YEAR_OF_RATE = String.raw`([+−-]?\d+(?:\.\d+)?)\s?%[^%;()→]{0,25}?\b(?:FY\s?|fiscal (?:year )?|in )(?:20)?(\d\d)\b`;
const RATES_BY_YEAR = new RegExp(`${YEAR_OF_RATE}[^%;()→]{0,25}?\\b(?:vs\\.?|versus|from|against|compared (?:with|to)|after|and|to)\\s[^%;()→\\d]{0,25}?${YEAR_OF_RATE}`, "gi");
const SPEED = /\b(?:(accelerat(?:ed|es|ing)|sped up)|(decelerat(?:ed|es|ing)|slow(?:ed|s|ing)))\b/gi;

/** "Growth decelerated (+8% FY2026 vs +6% FY2025)": the years say which rate came first. */
function wrongSpeeds(text: string): string[] {
	if (/^\s*\|/.test(text)) return [];
	const words = [...text.matchAll(SPEED)], rate = (figure: string) => Number(figure.replace("−", "-"));
	return [...text.matchAll(RATES_BY_YEAR)].flatMap((pair) => {
		const word = words.filter((item) => item.index! < pair.index!).at(-1);
		// A sentence or a new subject after the word starts something else.
		if (!word || pair[2] === pair[4] || /[.!?]\s+[A-Z]/.test(text.slice(word.index!, pair.index!).replace(/\bU\.S\./g, "US"))) return [];
		const change = (rate(pair[1]!) - rate(pair[3]!)) * (Number(pair[2]) > Number(pair[4]) ? 1 : -1);
		return (word[1] && change < 0) || (word[2] && change > 0) ? [`"${word[0]}" with ${pair[0].trim()}`] : [];
	});
}

/** "Comparable-sales growth decelerated at both companies": without its rates nobody can see that it is wrong. */
export function speedWithoutRates(sentence: string): string[] {
	if (/^\s*\|/.test(sentence)) return [];
	const text = sentence.replace(TAGS, "").replace(/\bU\.S\./g, "US");
	return [...text.matchAll(/\b(?:growth|sales|comps?|revenues?)\s(?:\w+\s){0,2}?(?:accelerat(?:ed|es)|decelerat(?:ed|es)|slowed|sped up)\b/gi)].flatMap((match) => {
		const start = Math.max(...[";", ". "].map((mark) => text.lastIndexOf(mark, match.index))) + 1, rest = text.slice(match.index), end = /;(?![^(]*\))|\.\s/.exec(rest)?.index ?? rest.length;
		const rates = text.slice(start, match.index + end).match(/\d\s?%/g)?.length ?? 0;
		const needed = /\bboth\b/i.test(rest.slice(0, Math.min(end, match[0].length + 40))) ? 4 : 2;
		return rates >= needed ? [] : [`"${match[0]}" is stated without the growth rate of each year${needed === 4 ? " for each side" : ""}. Add them, with their fact IDs, and correct the direction if they show another one`];
	});
}

const AHEAD = /\b(?:outgrew|outgrows|outpaced|outpaces|outperformed|outperforms|(?:grew|growing|grows) (?:much |far |clearly )?faster(?: than)?)\b/gi;
const COMPARED = /([+−-]?\d+(?:\.\d+)?)(?:\s?[–-]\s?(\d+(?:\.\d+)?))?\s?%[^%;()→]{0,30}?\b(?:vs\.?|versus|against|compared (?:with|to))\s[^%;()→\d]{0,30}?([+−-]?\d+(?:\.\d+)?)(?:\s?[–-]\s?\d+(?:\.\d+)?)?\s?%/gi;

/** "Bolt outgrew Nut on online sales (+20.9% vs roughly +24–27%)": the one named first is the one that is said to be ahead. */
function wrongLeads(text: string): string[] {
	if (/^\s*\|/.test(text)) return [];
	const number = (figure: string) => Number(figure.replace("−", "-"));
	return [...text.matchAll(AHEAD)].flatMap((word) => {
		const rest = text.slice(word.index!), end = /;(?![^(]*\))|\b(?:while|but|whereas|although|however|except)\b|[.!?]\s+(?=[A-Z])/i.exec(rest)?.index ?? rest.length;
		return [...rest.slice(0, end).matchAll(COMPARED)].filter((pair) => number(pair[2] ?? pair[1]!) < number(pair[3]!)).map((pair) => `"${word[0]}" with ${pair[0].trim()}`);
	});
}

/** "Nut's operating income (+8.6%) outpaced Bolt's net income": nobody can check a lead when the other side has no figure. */
export function leadWithoutRates(sentence: string): string[] {
	if (/^\s*\|/.test(sentence)) return [];
	const text = sentence.replace(TAGS, "").replace(/\bU\.S\./g, "US");
	return [...text.matchAll(/\b(?:outgrew|outgrows|outpaced|outpaces|(?:is|was|are|were) (?:much |far |clearly |also )?steeper|(?:growth|momentum) (?:is|was) (?:much |far |clearly |also )?(?:faster|higher|stronger))\b/gi)].flatMap((word) => {
		const start = Math.max(...[";", ". "].map((mark) => text.lastIndexOf(mark, word.index))) + 1, rest = text.slice(word.index), end = /;(?![^(]*\))|\.\s/.exec(rest)?.index ?? rest.length;
		// Figures before the verb belong to it only in its own clause: "sales rose 10% and 4.7%, and profit outpaced ...".
		const lead = text.slice(start, word.index).split(/,\s(?:and|but|while)\s/i).at(-1)!;
		return ((lead + text.slice(word.index, word.index + end)).match(/\d\s?%/g)?.length ?? 0) >= 2 ? [] : [`"${word[0]}" is stated without the growth rate of both sides. Add both, for the same measure and year and with their fact IDs, or remove the comparison`];
	});
}

/** "Bolt's faster sales and membership-fee growth vs Nut": fees had grown faster at Nut. Every measure needs a rate for each side. */
export function fasterWithoutRates(sentence: string): string[] {
	if (/^\s*\|/.test(sentence)) return [];
	const text = sentence.replace(TAGS, "").replace(/\bU\.S\./g, "US");
	return [...text.matchAll(/\b(?:faster|stronger|higher|quicker|slower|weaker|lower) (?!than\b)((?:[\w'’-]+,? ){0,7}?)growth(?: rates?)? (?:vs\.?|versus|than|compared (?:with|to)|relative to)\s/gi)].flatMap((match) => {
		const clause = text.slice(Math.max(0, ...[";", ". "].map((mark) => text.lastIndexOf(mark, match.index) + 1)), match.index) + text.slice(match.index).split(/;(?![^(]*\))|\.\s|,\s(?:and|but|while|although|whereas)\s/)[0]!;
		const needed = /\b(?:and|as well as)\b|,/.test(match[1]!) ? 4 : 2;
		return (clause.match(/\d\s?%/g)?.length ?? 0) >= needed ? [] : [`"${match[0].trim()}" is stated without the growth rate of both sides${needed > 2 ? " for each measure" : ""}. Look up each rate, also the one that seems obvious, put them beside the claim with their fact IDs, and leave out every measure in which the other side grew faster`];
	});
}

/** "More than doubled (8.4% vs 4.3%)" is 1.95 times. The end of a range that suits the claim best counts. */
export function wrongMultiples(sentence: string): string[] {
	const text = sentence.replace(TAGS, "").replace(/\*+/g, "");
	return [...text.matchAll(/\b(?:more than|over) (?:(doubled?|twice|two times|2(?:\.0)?\s?[×x])|(tripled?|three times|3(?:\.0)?\s?[×x]))(?![\p{L}\d])/giu)].flatMap((claim) => {
		const pair = [...text.slice(claim.index).matchAll(COMPARED)][0], least = claim[1] ? 2 : 3;
		if (!pair) return [];
		const [top, other] = [pair[2] ?? pair[1]!, pair[3]!].map((figure) => Number(figure.replace(/[−–]/g, "-"))) as [number, number], times = top / other;
		return top > 0 && other > 0 && times < least ? [`"${claim[0]}" with ${pair[0].trim()}: that is ${times.toFixed(2)} times`] : [];
	});
}

const FASTER = /\b(?:grew|grows|grown|growing|growth|rose|rising|increased|expanded)\b[^.;()]{0,40}?\b(faster|quicker|more (?:quickly|rapidly)|slower|more slowly)\b|\b(faster|quicker|slower)\s+(?:[\w-]+\s+){0,3}(?:growth|acceleration|expansion|increase)\b/giu;
/** The first rate after "than" or "vs" may stand at the end of a calculation. A plus or approximate sign tells it from a share. */
const OWN_RATE = /^[^;%]{0,60}?([−–-]?\d+(?:\.\d+)?)\s?%/, OTHER_RATE = /^(?:(?!\bthan\b|\bvs\b).){0,120}?\b(?:than|vs)\b(?:[^%$€£]{0,40}?\([^()%\d]{0,30}|[^%$€£]{0,260}?(?:[+≈]\s?|(?<!\S)))[~≈+]*\s?(\d+(?:\.\d+)?)\s?%/;
const MUCH_MARGIN = /\b(?:much|far|substantially|significantly|considerably|markedly|well) (?:higher|lower|better|thinner|fatter) (?:operating )?margins?\b/i;

/** "Bolt grew much faster (+21%) than Nut (+24%)", and "much higher margins (4.2%)" beside 3.9%: the figures stand next to the claim and do not support it. */
export function claimAgainstItsFigures(sentence: string): string[] {
	const text = sentence.replace(TAGS, "").replace(/\*+/g, "").replace(/\bU\.S\./g, "US"), rate = (figure: string) => Number(figure.replace(/[−–]/g, "-"));
	const turned = [...text.matchAll(FASTER)].flatMap((claim) => {
		const word = claim[1] ?? claim[2]!, rest = text.slice(claim.index + claim[0].length), first = OWN_RATE.exec(rest), own = first?.[1];
		// "Faster than Nut (24%)": the first rate belongs to the other side.
		if (!first || !own || /\b(?:than|vs)\b/.test(first[0])) return [];
		const other = OTHER_RATE.exec(rest.slice(first[0].length))?.[1];
		if (!other) return [];
		const wrong = /slow/i.test(word) ? rate(own) >= rate(other) : rate(own) <= rate(other);
		return wrong ? [`"${word}" stands beside ${own}% and ${other}%, which say the opposite. Turn the comparison round, here and wherever the text repeats it, and compare the same measure on both sides`] : [];
	});
	const much = MUCH_MARGIN.exec(text)?.[0], margins = much ? [...text.matchAll(/\bmargins?\b[^.;()%]{0,20}\(?\s?[~≈]?(\d+(?:\.\d+)?)\s?%/gi)].map((match) => Number(match[1])) : [];
	const high = Math.max(...margins), low = Math.min(...margins);
	return margins.length === 2 && low > 0 && high / low < 1.25 ? [...turned, `"${much}" stands beside ${low}% and ${high}%, a difference of ${(high - low).toFixed(1)} percentage points. Say "slightly", or give the difference`] : turned;
}

/** "8.4% could not be verified and is omitted": the reader loses a finding, and learns only that something is missing. */
export function omittedFigures(sentence: string): string[] {
	return /\b(?:is|are|was|were)\s+(?:therefore\s+)?(?:omitted|left out|dropped)\b|\bomitted (?:as|because|since|here)\b/i.test(sentence) && /\d\s?%|[$€£]\s?\d|\bfigures?\b/i.test(sentence) && !/\b(?:compan(?:y|ies)|filings?|releases?|authors?|paper|study)\s+(?:\w+\s+)?omit/i.test(sentence)
		? ["figures are left out because they were not checked. Put them back: open a source that states them and save the fact, or keep them with (not checked against the full text)"] : [];
}

/**
 * "Global sales grew 16% … membership income, up 13%", saved as income of one segment: the words left out held the heading
 * that says whose figure it is. A later reader of the quote takes it for the whole company.
 */
export function subjectLeftOut(claim: string, quote: string, page: string, title = ""): string[] {
	if (!/\w.{12,}(?:\.\.\.|…).{12,}\w/s.test(quote)) return [];
	const known = plain(`${quote} ${title}`), text = plain(page);
	// "Epoch" stands for "Epoch AI".
	const named = (name: string) => known.includes(name) || (name.split(" ")[0]!.length > 3 && new RegExp(`\\b${name.split(" ")[0]!.replace(/[^\w']/g, "\\$&")}(?![\\w'])`).test(known));
	return [...new Set(subjectsIn(claim))].filter((name) => !named(plain(name)) && text.includes(plain(name)));
}

/** "Additionally, growth was partially offset by lower fuel sales" does not say whose growth: that is a segment, named only before the quote. */
export function subjectBefore(quote: string, before: string, after = ""): string | undefined {
	if (/^\W*(?:IT|It is (?:difficult|possible|likely|unclear))\s/.test(quote) || !/^\W*(?:additionally|in addition|furthermore|moreover|also|however|(?:this|these|those|they|it|its|their)\s|such\s|the (?:increase|decrease|decline|growth|change)s?\s)/i.test(quote)) return undefined;
	const text = before.replace(/\s+/g, " ").trim().slice(-700), next = after.replace(/\s+/g, " ").trim().slice(0, 160);
	return text.length < 20 ? undefined : `The quote starts in the middle of a passage and may be about one segment, group or product only. The source around it: "…${text} […] ${next}…". If that names a part of the company or study, name it in the claim and in the text.`;
}

/**
 * "Membership and other income increased 8.7%" stands under the heading of one segment. A row of the same report has the
 * amounts of the whole company, which grew by 4.7%: two saved facts with one label that cannot be about the same thing.
 */
export function growthOfAPart(sentence: string, facts: Map<string, Cited>): string[] {
	const text = sentence.replace(TAGS, " "), number = (value: string) => Number(value.replace(/,/g, ""));
	return [...new Set(sentence.match(/\bF[0-9a-f]{6}\b/g) ?? [])].flatMap((id) => {
		const fact = facts.get(id), said = fact && /(?:^|[.…]\s*)([A-Z][A-Za-z ]{5,60}?)\s+(increased|grew|rose|decreased|declined|fell)\s+(?:by\s+)?(\d+(?:\.\d+)?)\s?%/.exec(fact.quote.trim());
		if (!said || !text.includes(`${said[3]}%`) && !text.includes(`${said[3]} %`)) return [];
		const rate = number(said[3]!) * (/^(?:de|fell)/.test(said[2]!) ? -1 : 1), label = said[1]!.toLowerCase(), digits = said[3]!.split(".")[1]?.length ?? 0;
		// The sentence already names the part: "Sam's Club".
		const own = plain(`${fact.title ?? ""} ${fact.quote}`), around = plain(fact.context ?? "");
		if (subjectsIn(text).some((name) => around.includes(plain(name)) && !own.includes(plain(name)))) return [];
		for (const [otherId, other] of facts) {
			const quote = other.quote.trim();
			if (otherId === id || other.source !== fact.source || !quote.toLowerCase().startsWith(label)) continue;
			const row = /^(?:\s*\(\d\))?\s*[$€£]?\s*(\d[\d,]*(?:\.\d+)?)\s+[$€£]?\s*(\d[\d,]*(?:\.\d+)?)(?![\d%]|\s?%)/.exec(quote.slice(label.length));
			if (!row || !number(row[2]!) || row[1]!.replace(/\D/g, "").length < 3) continue;
			const result = (number(row[1]!) / number(row[2]!) - 1) * 100;
			if (Math.abs(result - rate) > Math.max(0.6 * 10 ** -digits, 0.1)) return [`${id} says ${said[3]}% for "${said[1]}", but the amounts of ${otherId} (${row[2]} to ${row[1]}) give ${result.toFixed(1)}%. The passage of ${id} is about one part of the company: open it and see which. Name that part, or use the growth of the amounts and write its formula`];
		}
		return [];
	});
}

/** "Both margins were flat or improving: 3.85% → 3.93%; 4.31% → 4.18%": one of the two went the other way. */
export function bothMoveAlike(sentence: string): string[] {
	const text = sentence.replace(TAGS, ""), claim = /\bboth\b[^.;:]*?\b(?:(improv\w*|expand\w*|ros?e|rising|increas\w*|grew|growing|higher)|(declin\w*|fell|falling|shr[aiu]nk\w*|decreas\w*|narrow\w*|lower))\b/i.exec(text);
	if (!claim) return [];
	return [...text.matchAll(/(\d+(?:\.\d+)?)\s?%?\s*(?:→|->)\s*[~≈]?(\d+(?:\.\d+)?)\s?%/g)].filter(([, from, to]) => claim[1] ? Number(to) < Number(from) : Number(to) > Number(from)).map(([pair]) => `"both" is not true of ${pair}, which went the other way. Say it for each one separately`);
}

/** "Net sales grew 5.1% [F…]" from a quote that gives this rate to total revenue; net sales grew 5.0%. */
export function salesOrRevenue(sentence: string, facts: Map<string, Cited & { claim: string }>): string[] {
	const text = sentence.replace(TAGS, " ");
	if (/^\s*\|/.test(sentence) || !/\bnet[- ]sales\b/i.test(text) || /\brevenues?\b/i.test(text)) return [];
	const cited = [...sentence.matchAll(/F[0-9a-f]{6}(?!\w)/g)].flatMap(([id]) => facts.get(id) ?? []), rates = (value: string) => [...value.matchAll(/(?<![\d.,])(\d+(?:\.\d+)?)\s?%/g)].map((match) => match[1]!);
	// "Revenue up 4.1% • Global eCommerce sales grew 16%": the rate belongs to its own bullet point.
	const revenueParts = (quote: string) => quote.split(/\s•\s|;\s|…/).filter((part) => !/\be-?commerce\b/i.test(part)).join(" ; ");
	const isSales = (fact: Cited & { claim: string }) => /\bnet[- ]sales\b/i.test(`${fact.claim} ${fact.quote}`);
	return [...new Set(cited.filter((fact) => !isSales(fact) && /\brevenues?\b/i.test(fact.quote) && !/\b(?:fee|membership|advertising|other) revenues?\b/i.test(fact.quote)).flatMap((fact) => rates(text)
		.filter((rate) => rates(revenueParts(fact.quote)).includes(rate) && !cited.some((other) => isSales(other) && rates(`${other.claim} ${other.quote}`).includes(rate)))
		.map((rate) => `${rate}% is the growth of revenue in the cited quote, not of net sales. Use the figure for net sales, or call it revenue`)))];
}

const MARGIN_RANK = /(?<!\b(?:may|can|could|will|would|might|to|and|or|that|which) )\b(?:(?:much |far |significantly |clearly |structurally )?(?:higher|lower|better|superior|thin(?:ner)?|fatter|wider|richer|stronger|weaker)[- ](?:absolute |operating |profit |net )*margins?|margins? (?:is|are|was|were) (?:much |far |well )?(?:higher|lower|above|below|thinner|better)|(?:far |well )?(?:above|below) \p{Lu}[\p{L}'’]+ (?:much )?(?:higher |lower )?(?:operating )?margins?)\b/iu;

/** "Bolt is the higher-margin business", in a report whose own table says 3.9% against 4.2%. The two figures have to stand beside the claim. */
export function marginWithoutFigures(sentence: string): string[] {
	const text = sentence.replace(TAGS, ""), claim = MARGIN_RANK.exec(text)?.[0];
	return !claim || /^\s*\|/.test(text) || /\bgross\b/i.test(text) || (text.match(/\d\s?%/g)?.length ?? 0) >= 2 ? [] : [`"${claim}" is stated without the margin of each side. Compare the margins that the text gives, put both figures and their fact IDs beside the claim, and turn it round or remove it if they do not support it`];
}

const SIZE = /\b(?:is|are|was|were|remains?)\s+(?:much |far |clearly |slightly |also )?(smaller|lower|larger|bigger|higher)\b/i;
const LAST_AMOUNT = /[$€£](\d[\d,]*(?:\.\d+)?)\s?([BMK]\b|billion|million)?(?![^;]*[$€£]\d)/i;

/** "Bolt's fees ($5,323M → $5,907M); Nut's line is smaller ($6,447M → $6,750M)": the latest amounts on both sides say the opposite. */
function wrongSizes(sentence: string): string[] {
	if (/^\s*\|/.test(sentence)) return [];
	const parts = sentence.split(";");
	// "Fees ($5.3B → $5.9B) and, at Nut, only as a smaller line ($6.45B → $6.75B)"
	const within = parts.flatMap((part) => {
		const size = /\ba (?:much |far )?(smaller|larger|bigger)\s(?!(?:share|part|portion|percentage|fraction|proportion)\b)/i.exec(part);
		if (!size) return [];
		const before = [...part.slice(0, size.index).matchAll(/[$€£](\d[\d,]*(?:\.\d+)?)\s?([BMK]\b|billion|million)?/gi)].at(-1);
		const after = /^[^$€£]*?[$€£](\d[\d,]*(?:\.\d+)?)\s?([BMK]\b|billion|million)?(?:\s*(?:→|to)\s*~?[$€£](\d[\d,]*(?:\.\d+)?)\s?([BMK]\b|billion|million)?)?/i.exec(part.slice(size.index));
		if (!before || !after || (after[4] ?? after[2])?.[0]?.toUpperCase() !== before[2]?.[0]?.toUpperCase()) return [];
		const [mine, theirs] = [after[3] ?? after[1]!, before[1]!].map((amount) => Number(amount.replace(/,/g, ""))) as [number, number];
		return (/smaller/i.test(size[1]!) ? mine > theirs : mine < theirs) ? [`"${size[1]}" with ${mine} against ${theirs}`] : [];
	});
	return [...within, ...parts.slice(1).flatMap((part, index) => {
		const size = SIZE.exec(part), own = size && LAST_AMOUNT.exec(part.slice(size.index)), other = LAST_AMOUNT.exec(parts[index]!);
		if (!size || !own || !other || own[2]?.[0]?.toUpperCase() !== other[2]?.[0]?.toUpperCase()) return [];
		const [mine, theirs] = [own, other].map((amount) => Number(amount![1]!.replace(/,/g, ""))) as [number, number];
		return (/smaller|lower/i.test(size[1]!) ? mine > theirs : mine < theirs) ? [`"${size[1]}" with ${own[0].trim()} against ${other[0].trim()}`] : [];
	})];
}

/** "Comparable sales are fading (4.8% → 4.3%)": with fuel. Without it they rose from 4.5% to 4.6%, which the report left out. */
export function fuelLeftOut(sentence: string, facts: Map<string, Cited>): string[] {
	const text = sentence.replace(TAGS, ""), claim = /\b(?:fad(?:ed|es|ing)|slow(?:ed|s|ing)|decelerat\w+|weaken\w*|cool(?:ed|s|ing)|soften\w*)\b/i.exec(text)?.[0];
	if (!claim || !/\bcomp(?:s\b|arable)/i.test(text) || /\b(?:fuel|gas(?:oline)?)\b/i.test(text) || (/\badjusted\b/i.test(text) && !/\bthan\b/i.test(text))) return [];
	const both = [...facts.values()].some((fact) => /\bcomp(?:s\b|arable)/i.test(`${fact.claim} ${fact.quote}`) && /\b(?:fuel|gas(?:oline)?)\b/i.test(`${fact.quote} ${fact.context ?? ""}`));
	return both ? [`"${claim}" about comparable sales does not say whether fuel is included, and the sources give both. Fuel prices can turn the direction round. Look up the full-year rates without fuel for both years, give them beside the claim, and change it if they do not support it`] : [];
}

/** "(release basis, Q4, ex-fuel, 52/53-wk)": a quarter has 12 to 17 weeks, so one of the two labels is wrong. */
export function quarterOfAYear(sentence: string): string[] {
	return [...sentence.matchAll(/\(([^()]*)\)/g)].map((match) => match[1]!).filter((label) => /\b(?:Q[1-4]|(?:first|second|third|fourth)[- ]quarter)\b/i.test(label) && /\b5[23](?:\s?\/\s?5[23])?[- ]?w(?:ee)?ks?\b/i.test(label) && !/\d\s?%|\b(?:ended|reported|filed|released|vs)\b|;|\band\b|\b1[2-7][- ]?w(?:ee)?ks?\b/i.test(label))
		.map((label) => `"${label.trim()}" calls figures quarterly and yearly at once: 52 or 53 weeks are a full year. Look at the cited fact and keep the right label, also where the text repeats it`);
}

/** "Accelerated (7.6% → 6.6%)": the direction word that stands last before a pair of figures contradicts the pair. */
export function wrongDirections(sentence: string): string[] {
	const text = sentence.replace(TAGS, ""), words = [...text.matchAll(new RegExp(`\\b(?:(${UP})|(${DOWN}))\\b`, "gi"))];
	const value = (sign: string, digits: string) => Number(digits.replace(/,/g, "")) * (/[−-]/.test(sign) ? -1 : 1);
	return [...wrongSpeeds(text), ...wrongLeads(text), ...wrongSizes(text), ...[...text.matchAll(PAIR)].flatMap((pair) => {
		const word = words.filter((item) => item.index! < pair.index!).at(-1);
		if (!word || /^\s*\|/.test(text)) return [];
		// "Grew 16% in Q4 FY25 → 24%": the first number belongs to the name of the period.
		if (/(?:\bFY|\bQ|\bfiscal(?: year)?)\s?$/i.test(text.slice(0, pair.index + pair[0].search(/\d/)))) return [];
		// Work that "accelerated" from 10 to 2 hours took less time. Only a rate rises with its speed.
		if (/^(?:accel|decel|slow)/i.test(word[0]) && pair[3] !== "%") return [];
		// "Revenue grew: +5.1% → +4.7%" gives two growth rates, and both are growth.
		if (word[1] && pair[1] === "+" && pair[4] === "+" && pair[3] === "%" && !/^(?:accel|speed|sped)/i.test(word[0])) return [];
		const change = value(pair[4]!, pair[5]!) - value(pair[1]!, pair[2]!);
		return (word[1] && change < 0) || (word[2] && change > 0) ? [`"${word[0]}" with ${pair[0].trim()}`] : [];
	})];
}

const SHARED = /(\d+(?:\.\d+)?)\s?% and (\d+(?:\.\d+)?)\s?% of (?:our |its |their |the |total |consolidated )*([a-z][a-z ]{2,30}?) and ([a-z][a-z ]{2,30}?)(?=\s+(?:in|for|during|respectively)\b|\s*(?:$|[,.;]))/i;
const lastWord = (text: string) => text.trim().split(/\s+/).at(-1)!.toLowerCase();

/** "86% and 83% of net sales and operating income" gives each figure its own measure. */
export function measuresOf(quote: string): { first: string; second: string; of: string; and: string } | undefined {
	const match = SHARED.exec(quote.replace(/\s+/g, " "));
	return match ? { first: match[1]!, second: match[2]!, of: match[3]!.trim(), and: match[4]!.trim() } : undefined;
}

/** A sentence that uses both figures but names one of the two measures. */
export function mixedMeasures(sentence: string, facts: Iterable<Cited>): string[] {
	const text = sentence.replace(TAGS, ""), found = new Set<string>();
	const has = (figure: string) => new RegExp(`(?<![\\d.])${figure.replace(".", "\\.")}(?![\\d]|\\.\\d)\\s?(?:%|[–/-]\\s?~?\\d+(?:\\.\\d+)?\\s?%)`).test(text);
	for (const { quote } of facts) {
		const pair = measuresOf(quote);
		if (!pair || pair.first === pair.second || !has(pair.first) || !has(pair.second)) continue;
		const names = [pair.of, pair.and].map((measure) => new RegExp(`\\b${lastWord(measure)}\\b`, "i").test(text));
		// "86% U.S./83% Canada of sales and operating income": what stands between the figures must name the first measure, or be only a connector.
		const between = new RegExp(`(?<![\\d.])${pair.first.replace(".", "\\.")}\\s?%(.{1,60}?)(?<![\\d.])${pair.second.replace(".", "\\.")}\\s?%`).exec(text)?.[1] ?? "";
		const relabelled = /\p{L}/u.test(between.replace(/\b(?:and|or|to|vs|versus|respectively|(?:in |for )?(?:FY|fiscal (?:year )?)\s?\d{2,4})\b/gi, "")) && ![pair.of, pair.and].some((measure) => new RegExp(`\\b${lastWord(measure)}\\b`, "i").test(between));
		if (names[0] !== names[1] || relabelled) found.add(`${pair.first}% is of ${pair.of}, ${pair.second}% is of ${pair.and}`);
	}
	return [...found];
}

const SALES_MEASURE = /\b(?:(net sales)|((?:total |consolidated )?revenues?)|comp(?:arable)?s?\b|(?:membership|advertising|other)(?: fees?)?(?: revenues?| income)?|e-?commerce|digital(?:ly)?|operating|income|margins?|earnings|profit)\b/gi;
const CITED_GROWTH = /([+−-]?\d+(?:\.\d+)?)\s?%\s*\[(F[0-9a-f]{6})\]/g;

/** Growth named as net sales whose fact states only the growth of revenue, or the other way round: the two differ by fees and other income. */
export function mixedBases(sentence: string, facts: Map<string, Cited & { claim: string }>): string[] {
	if (/^\s*\|/.test(sentence)) return [];
	return [...sentence.matchAll(CITED_GROWTH)].flatMap(([, figure, id], index, all) => {
		const fact = facts.get(id!), named = [...sentence.slice(0, all[index]!.index).replace(/\[[^\]]*\]|\([^)]*\)/g, " ").matchAll(SALES_MEASURE)].at(-1);
		if (!fact || !named || !(named[1] || named[2])) return [];
		const said = `${fact.claim} ${fact.quote}`, sales = /\bsales\b/i.test(said), revenue = /\brevenues?\b/i.test(said);
		if (named[1] ? revenue && !sales : sales && !revenue) return [`${figure}% is the growth of ${named[1] ? "total revenue" : "net sales"} in ${id}, not of ${named[0].toLowerCase()}`];
		return [];
	});
}

/** Whether a claim gives this amount, also when it has $713,163M for $713.2B. */
function states(claim: string, amount: string): boolean {
	const value = Number(amount.replace(/,/g, "")), places = amount.split(".")[1]?.length ?? 0;
	return [...claim.matchAll(/(?<![\d.,])\d[\d,]*(?:\.\d+)?/g)].some(([text]) => {
		const other = Number(text.replace(/,/g, ""));
		return other === value || places > 0 && /,\d{3}$/.test(text) && (other / 1000).toFixed(places) === value.toFixed(places);
	});
}

/** "3.85% → 3.93% (+3.85%, our calculation: 10,383 ÷ 269,912)": a plus sign makes a share look like growth. */
export function signedShares(sentence: string): string[] {
	return [...new Set([...sentence.replace(TAGS, "").matchAll(/\+(\d+(?:\.\d+)?\s?%),?\s*\(?our calc[^:;()]*:\s*[$€£]?[\d.,]+\s?[BMK]?\s*[÷/]\s*[$€£]?[\d.,]+\s?[BMK]?\s*(?:=[^;)]*)?(?=[;)])/gi)].map((match) => `+${match[1]} is a share, not growth: write ${match[1]} without the plus sign, and only once`))];
}

const AMOUNT_PAIR = /[$€£](\d[\d,]*(?:\.\d+)?)\s?(?:[BM]\b|billion|million)?\s*(?:vs\.?|versus|against|compared (?:with|to))\s*[$€£](\d[\d,]*(?:\.\d+)?)\s?(?:[BM]\b|billion|million)?\s+(?:in\s+)?(?:(net sales)|((?:total )?revenues?))\b/gi;

/** "$713.2B vs $297.2B net sales" when the fact behind the first amount states revenue: one label for two measures. */
export function mixedAmounts(sentence: string, facts: Map<string, Cited & { claim: string }>): string[] {
	const cited = [...sentence.matchAll(/F[0-9a-f]{6}/g)].flatMap(([id]) => facts.get(id) ?? []);
	return [...sentence.replace(TAGS, "").matchAll(AMOUNT_PAIR)].flatMap((pair) => [pair[1]!, pair[2]!].flatMap((amount) => {
		const own = cited.filter(({ claim }) => states(claim, amount)).map(({ claim }) => claim);
		const other = pair[3] ? /\brevenues?\b/i : /\bsales\b/i, same = pair[3] ? /\bsales\b/i : /\brevenues?\b/i;
		return own.length && own.every((claim) => other.test(claim) && !same.test(claim)) ? [`${amount} is ${pair[3] ? "total revenue" : "net sales"} in the cited fact, not ${(pair[3] ?? pair[4])!.toLowerCase()}. Compare the same measure on both sides`] : [];
	}));
}

/** "Operating margin: 11,685 ÷ 303,154 = 0.0385" leaves the reader to convert the result. */
export function bareFractions(sentence: string): string[] {
	if (!/\b(?:margins?|share|growth|grew|rates?|percent(?:age)?)\b/i.test(sentence)) return [];
	return [...new Set([...sentence.matchAll(/=\s*(0\.\d{2,5})(?!\d|\s?%)/g)].map((match) => match[1]!))].flatMap((fraction) => {
		const shown = [1, 2].map((places) => (Number(fraction) * 100).toFixed(places));
		return shown.some((percent) => new RegExp(`(?<![\\d.])${percent.replace(".", "\\.")}\\d?\\s?%`).test(sentence)) ? [] : [`${fraction} is hard to read. Write the result as ${shown[1]}%, before the formula`];
	});
}

const TELLS = "(?:discloses?|reports?|quantif(?:y|ies)|highlights?|notes?|describes?|details?|emphasi[sz]es?|stresses|identif(?:y|ies)|breaks? out|names?|lists?|warns?|flags?|cites?|mentions?|carr(?:y|ies)|faces?|adds?|has|have)";
const EXCLUSIVE = new RegExp(`\\b[Bb]oth\\b[^.]*;\\s*\\p{Lu}[\\p{L}’'-]+\\s+additionally\\s[^.]*\\b(?:while|whereas)\\s+\\p{Lu}[\\p{L}’'-]+\\s+${TELLS}\\b|\\b(?:additionally|uniquely|alone)\\s+${TELLS}\\b|\\b${TELLS}\\s+uniquely\\b|\\b[Oo]nly\\s+\\p{Lu}[\\p{L}’'-]+\\s+${TELLS}\\b|\\b[Uu]nlike\\s+\\p{Lu}[\\p{L}’'-]+,|\\b[Bb]oth\\s+(?:\\w+\\s+)?${TELLS}\\b[^.]*;\\s*\\p{Lu}[\\p{L}’'-]+\\s+${TELLS}\\b|\\p{Lu}[\\p{L}’'-]+\\s+adds\\s[^.;]*;\\s*\\p{Lu}[\\p{L}’'-]+\\s+adds\\s|\\bwith\\s+\\p{Lu}[\\p{L}’'-]+\\s+adding\\s[^.;]*\\band\\s+\\p{Lu}[\\p{L}’'-]+\\s+\\p{Ll}+ing\\b`, "u");

/**
 * "Both name inflation; Costco flags privacy; Walmart flags AI" reads as if only Walmart named AI.
 * "Walmart additionally discloses labor risk" also says that the other company does not, which its report may contradict.
 */
export const isExclusive = (sentence: string): boolean => EXCLUSIVE.test(sentence.replace(TAGS, "").replace(/\*+/g, ""));

const RISK_RANK = /\b(?:more|greater|higher|less|lower|fewer|bigger|larger|smaller|heavier|lighter|wider|broader|narrower)\s+(?:[\w/-]+\s+){0,3}(?:risks?|exposure)\b|\b(?:more|less)\s+(?:[\w-]+-(?:sensitive|exposed)|risky|vulnerable|exposed)\b|\b(?:(?:most|least)\s+[\w-]+|biggest|largest|greatest)\s+(?:[\w-]+\s+)?(?:risks?|exposure)\b|\bhard(?:er)? to diversify\b/gi;
const TOP_RISK = /\b(?:top|leading|foremost|chief|number[- ]one)\s+(?:[\w/&-]+\s+){0,3}(?:risks?|exposure|threats?)\b/gi;
const OWN_VIEW = /\b(?:our|my)\s+(?:own\s+)?(?:judge?ment|view|opinion|interpretation|assessment|inference)\b/i;

/** "Top operational risk: staff", saved with a quote that only describes the risk: later steps would take the ranking for a finding. */
export const addedRank = (claim: string, quote: string): string | undefined => (claim.match(TOP_RISK) ?? []).find((phrase) => !plain(quote).includes(plain(phrase)));

/**
 * "Bolt faces more tariff risk": filings list risks, they do not rank them against another company. Such a ranking
 * is the writer's opinion unless a cited fact says it in these words, and the reader must see that.
 */
export function rankedRisks(sentence: string, facts: Map<string, Cited>): string[] {
	// A label belongs to its own part of the sentence: "Both are slow (our judgment: ...); privacy is its most serious risk".
	const outside = sentence.replace(/\((?:[^()]|\([^()]*\))*\)/g, (part) => (OWN_VIEW.test(part) ? "(OWNVIEW)" : part));
	if (OWN_VIEW.test(outside)) return [];
	const open = outside.split(/;\s+/).filter((part) => !part.includes("(OWNVIEW)")).join("; ");
	const ids = sentence.match(/\bF[0-9a-f]{6}\b/g) ?? [], quoted = plain(ids.map((id) => facts.get(id)?.quote ?? "").join(" "));
	const cited = `${quoted} ${plain(ids.map((id) => facts.get(id)?.claim ?? "").join(" "))}`, own = open.replace(TAGS, "").replace(/\*+/g, "");
	// "Top risk" is often the agent's own wording in the claim of a fact, so there only the quote counts.
	return [...new Set([...(own.match(RISK_RANK) ?? []).filter((phrase) => !cited.includes(plain(phrase))), ...(own.match(TOP_RISK) ?? []).filter((phrase) => !quoted.includes(plain(phrase)))])]
		.map((phrase) => `"${phrase}" ranks a risk, and no cited fact does. Remove the ranking, or label it in the sentence with the reason: (our judgment: ...)`);
}

const COUNT = String.raw`(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:a )?single)`;
const OWN_LIST = new RegExp(String.raw`\b${COUNT}\s+(?:[\w-]+\s+){0,3}(?:passages?|risks?|risk factors?|items?|bullets?|facts?)\b[^;]*?\b(?:vs\.?|versus|against|compared)\s[^;]*?\b${COUNT}\b`, "i");
const COUNTED = new RegExp(String.raw`\b${COUNT}\b[^;]*?\b(?:vs\.?|versus|against|compared (?:with|to))\s`, "i");

/**
 * "(our judgment: 8 risks listed here vs 6)" and "(our judgment: three segments vs one, not saved as a fact)": the
 * label marks an opinion, but its reason must still be true. How many items this report lists says nothing about a
 * company, and a count that no fact states is a claim without a source.
 */
export function weakReasons(sentence: string): string[] {
	const labels = (sentence.match(/\((?:[^()]|\([^()]*\))*\)/g) ?? []).filter((part) => /^\(\s*(?:our|my)\s+(?:own\s+)?(?:judge?ment|view|opinion|assessment)\b/i.test(part));
	return labels.flatMap((label) => {
		const short = label.length > 120 ? `${label.slice(0, 117)}...` : label;
		if (OWN_LIST.test(label)) return [`${short} counts the items that this report lists. That shows what was saved, not what a company discloses. Remove the comparison`];
		if (/\bnot (?:\w+ )?saved as (?:a )?facts?\b/i.test(label) || COUNTED.test(label) && !/\bF[0-9a-f]{6}\b/.test(label)) return [`${short} gives a reason that no fact states. Save a fact for each side and cite it inside the label, or remove the statement`];
		return [];
	});
}

const NO_GROWTH = "(?:flat(?:[- ]to[- ](?:down|lower|falling|slower|slowing|weaker|soft))?|stagnant|stagnating|sideways)";
const FLAT_SALES = new RegExp(`\\b${NO_GROWTH}\\s+(?:(?:store|consumer|same-store|U\\.S\\.)\\s+)?(?:comp(?:arable)?s?(?:[- ](?:store[- ])?sales)?|same-store sales|demand)\\b(?![- ](?:sales )?(?:growth|rate))|\\b(?:comp(?:arable)?(?:[- ]store)?[- ]sales|comps|same-store sales|demand)\\s+(?:(?:were|was|are|is|stayed|remained|moved|went)\\s+)?(?:(?:roughly|essentially|broadly|largely|mostly|nearly|about|basically|virtually)\\s+)?(?:${NO_GROWTH}|flattened|stagnated|shrank|fell|declined)\\b`, "i");

/**
 * "Flat comparable sales" for growth of 4.5% and then 4.6%: the rate stayed level, and the sales grew.
 * "Declining comparable sales" is left alone, because filings name it as a risk.
 */
export function flatSales(sentence: string): string[] {
	const text = sentence.replace(TAGS, ""), flat = FLAT_SALES.exec(text)?.[0];
	// A stated rate around or below zero supports the wording.
	return flat && !/[−-]\s?\d+(?:\.\d+)?\s?%|(?<![\d.])0(?:\.\d+)?\s?%/.test(text) ? [`"${flat}" says that sales did not grow. Comparable sales are given as growth rates: 4.5% and then 4.6% is steady growth, and 5.9% and then 5.1% is slower growth. Write that, with the rate of each year`] : [];
}

const COUNTED_IN = /\b(\p{Lu}[\p{L}\d&.-]+(?:['’]s?)?)\s+(?:[\w-]+\s+){0,4}(?:e-?commerce|digital(?:ly-enabled)?|online|sales|revenues?|income|margins?|fees?|comps?|metrics?|measures?|figures?)\s+(?:[\w-]+\s+){0,2}(?:excludes?|includes?|omits?|(?:does|do) not (?:include|count))\s+(?!(?:only|the following)\b)/u;

/** "Walmart's e-commerce excludes store pickup": what a company counts is a fact, and agents fill it in from memory. */
export function scopeWithoutFact(sentence: string): string[] {
	const text = sentence.replace(/\*+/g, "");
	return COUNTED_IN.test(text) && !new RegExp(TAGS.source).test(text) ? ["this says what a company's figure includes or leaves out, and has no fact. Open the filing, save its own definition and add the ID, or take the statement out. Companies often count more than the name suggests"] : [];
}

/** "Read from the release but not saved as facts": the reader learns that a figure exists, and not which. */
export function unsavedFigures(sentence: string): string[] {
	return /\b(?:not|never)\s+(?:\w+\s+){0,2}(?:saved|fact-saved|fact-ID['’]?d)\b(?!\s+(?:the|any|an?|its|their|them)\b)/i.test(sentence) ? ['"not saved" is about your work, not about the subject. Open the source again, save the figures as facts, and state them in the text with their IDs. If no source states them, say what is not disclosed and which terms you searched for'] : [];
}

/** "Digitally-enabled sales are 11% of net sales (e-commerce was 7%)": two measures with different definitions look like one that grew. */
export function mixedOnlineShares(sentence: string): string[] {
	const text = sentence.replace(TAGS, "").split(/;\s/).find((part) => /\bdigital/i.test(part)) ?? "", share = (name: string) => new RegExp(`\\b${name}[^%;]{0,70}?(\\d+(?:\\.\\d+)?)\\s?% of (?:its |total )*(?:net )?sales`, "i").exec(text)?.[1];
	const digital = share("digital(?:ly)?[- ]\\w+"), before = /\bfrom (?:about |approximately |roughly )?[~≈]?(\d+(?:\.\d+)?)\s?%\s+(?:for |in |of )?(?:e-?commerce|online)(?! comp)/i.exec(text)?.[1], online = before ?? share("(?:e-?commerce|online)(?! comp)");
	// A third share is the figure of the same measure for the other period.
	const shares = new Set(text.replace(/\bcomp[^.;%]*%|(?:[+−-]|increased |grew |rose )~?\d+(?:\.\d+)?\s?%/gi, "").match(/\d+(?:\.\d+)?(?=\s?%)/g));
	return digital && online && digital !== online && shares.size < 3 && !/\bdefin|\bdifferent(?:ly)? (?:measure|metric)|not (?:directly )?comparable|\bbroader\b/i.test(text) ? [`${digital}% is the share of digital sales and ${online}% the share of e-commerce: two measures with different definitions. Give the same measure for both periods, or say that they are not comparable`] : [];
}

/** "11% of net sales, up from 7%" with one fact about digital sales and one about e-commerce: the text does not say that they differ. */
export function mixedShareFacts(sentence: string, quotes: string[]): string[] {
	const text = sentence.replace(TAGS, ""), pair = /(\d+(?:\.\d+)?)\s?%\s*(?:→|->|to|and then|versus|vs\.?)\s*(\d+(?:\.\d+)?)\s?% of (?:its |total )*(?:net )?sales/i.exec(text);
	// "E-commerce/digitally-enabled comparable sales accelerated (15.6% → 20.9%)" joins the two names over one figure of each.
	const joined = /\b(?:e-?commerce|online)\s?\/\s?digital|\bdigital[\w-]*\s?\/\s?(?:e-?commerce|online)/i.test(text);
	const growth = pair ? null : /\b(?:e-?commerce|online|digital[\w-]*)\b[^%;]{0,50}\bcomp[^%;]{0,60}?(\d+(?:\.\d+)?)\s?%\s*(?:→|->|to|versus|vs\.?)\s*(\d+(?:\.\d+)?)\s?%/i.exec(text);
	if (growth && (joined || !(/\bdigital/i.test(text) && /\be-?commerce/i.test(text)))) return twoMeasures(growth, quotes, "growth");
	if (!pair || !joined && /\bdigital/i.test(text) && /\be-?commerce/i.test(text)) return [];
	return twoMeasures(pair, quotes, "share");
}

function twoMeasures(pair: RegExpExecArray, quotes: string[], what: string): string[] {
	const measure = (figure: string) => quotes.flatMap((quote) => !new RegExp(`(?<![\\d.])${figure.replace(".", "\\.")}\\s?%`).test(quote) ? [] : /\bdigital/i.test(quote) ? ["digital sales"] : /\be-?commerce|\bonline\b/i.test(quote) ? ["e-commerce"] : []);
	const [first, second] = [measure(pair[1]!), measure(pair[2]!)];
	return first.length && second.length && !first.some((name) => second.includes(name)) ? [`${pair[1]}% is the ${what} of ${first[0]} and ${pair[2]}% the ${what} of ${second[0]}: two measures with different definitions. Give the same measure for both periods, or name both`] : [];
}

/** "Declining comparable sales (+2.9%)": the rate is lower than before, and the sales still grew. */
export function decliningButPositive(sentence: string): string[] {
	const text = sentence.replace(TAGS, ""), claim = /\b(?:declining|falling|shrinking|negative|dropping)\s+(?:[\w.'’-]+\s+){0,4}?(?:comparable|comp|same-store|net|online|e-?commerce)\s?(?:sales|comps)?\b([^.;%−–]{0,25}?)\s\(?(?<![−–-])\+?(\d+(?:\.\d+)?)\s?%/i.exec(text);
	return claim && Number(claim[2]) > 0 && !/\b(?:down|by|minus)\b/i.test(claim[1]!) ? [`"${claim[0].trim()}": a positive rate is growth. If the rate was higher before, write that growth slowed, with both rates`] : [];
}

/** "Membership fee revenue (Walmart+) was $4.4B": the fact gives the figure for the whole company, and the text for one service. */
export function serviceNotInFact(sentence: string, quotes: string[]): string[] {
	const text = sentence.replace(TAGS, "");
	if (!quotes.length || !/[$€£]\s?\d/.test(text)) return [];
	return [...new Set(text.match(/\p{Lu}[\p{L}]+\+(?!\p{L}|\d)/gu) ?? [])].filter((name) => !quotes.some((quote) => quote.includes(name))).map((name) => `the cited facts do not name ${name}. The figure may be for the whole company. Give it the name that the source uses, or save the passage that gives it for ${name}`);
}

/** "FY2025 is largely parallel": the reader asked for the risks of both years and gets them for one. */
export function risksNotNamed(sentence: string): string[] {
	const words = /\b(?:FY\s?|fiscal (?:year )?)\d{2,4}(?: 10-K| report)?(?:(?: is| was| has)?(?: a)? (?:largely|broadly|mostly|substantially|very) (?:parallel|similar|the same|identical|unchanged)|(?: carries| has| lists| repeats| names)(?: largely| broadly| mostly)? the same (?:\w+ )?(?:categories|themes|risks?|factors))\b/i.exec(sentence.replace(TAGS, ""))?.[0];
	return words && /\brisks?\b|\bItem 1A\b/i.test(sentence) ? [`"${words}" does not tell the reader which risks. Name those that the report of that year gives, with a fact from that report, and what differs`] : [];
}

/** "Not disclosed in the parts read" is about the reading. The figure may stand in a part, or a report, that nobody opened. */
export function onlyPartsRead(sentence: string): string[] {
	const words = /\bin (?:the )?(?:parts|sections|pages|passages|excerpts) (?:we |I )?(?:read|opened|checked|reviewed|seen)\b/i.exec(sentence.replace(TAGS, ""))?.[0];
	return words ? [`"${words}" leaves open whether the source gives the figure. Open the annual report or paper for that very year and search its full text. State the figure, or name the document that you searched completely`] : [];
}

/** "Not disclosed (annual report not opened)": the note admits that the place to look was left out. Other unread filings are held once, by filingsNotRead. */
export function reportNotOpened(sentence: string): string[] {
	const words = /\b(?:annual report|10-K|20-F|40-F|filing|full (?:report|text|paper))s?\s+(?:(?:was|were|is|has|have)\s+)?(?:not|never)\s+(?:been\s+)?(?:opened|read|checked|consulted|searched|fetched|reviewed)\b/i.exec(sentence.replace(TAGS, ""))?.[0];
	return words && /\bnot (?:separately |yet )?(?:disclosed|found|available|stated|given|reported)\b|\bonly\b/i.test(sentence) && !/https?:|\b(?:HTTP )?(?:403|404)\b|\bpaywall/i.test(sentence) ? [`"${words}" says that nobody looked where the figure usually stands. Find that report with web_search, open it, and search it for what the text calls missing. Save the figure and state it. Only if the report cannot be opened, give its address and the error in the text`] : [];
}

/** "Essentially flat ($29.5B → $31.1B; +5.4%)": the growth in the same brackets says otherwise. */
export function flatWithGrowth(sentence: string): string[] {
	const match = /\b(?:flat|unchanged|stable|level)\b(?!\s+(?:growth|rate|margin))[^.;()]{0,40}\([^()%]{0,60}?([+−-]\s?\d+(?:\.\d+)?)\s?%(?!\s?(?:→|to\b))/i.exec(sentence.replace(TAGS, "").replace(/\*+/g, ""));
	return match && Math.abs(Number(match[1]!.replace("−", "-").replace(/\s/g, ""))) >= 3 ? [`"flat" stands beside ${match[1]}%, which is a clear change. Say which figure is flat (such as the margin, with its value for each year), and which one changed`] : [];
}

/** "Net income +13.9% against operating income +1.6%": two measures, one for each company. */
export function differentProfits(sentence: string): string[] {
	const text = sentence.replace(TAGS, "").replace(/\*+/g, "").replace(/\((?:our calculation|calculated)[^()]*\)/gi, "");
	// A point inside a number does not end the clause.
	const side = (name: string) => `\\b(?:${name})\\b(?:[^.;]|\\.\\d){0,60}`, net = "net income|net profit", operating = "operating income|operating profit", against = "\\b(?:vs\\.?|versus|against|compared with)\\s(?:[^.;,\\d]){0,40}";
	return new RegExp(`${side(net)}${against}(?:${operating})\\b|${side(operating)}${against}(?:${net})\\b`, "i").test(text) ? ["this sets net income against operating income. Compare the same measure for both sides: operating income with operating income, or net income with net income"] : [];
}

/** "14-week basis: +4.5% (FY2025), +4.6% (FY2026)": 13 or 14 weeks are a quarter, and the figures are for whole years. */
export function quarterLabelOnYears(sentence: string): string[] {
	const weeks = /\b1[34][- ]weeks?\b/i.exec(sentence.replace(TAGS, ""))?.[0];
	return weeks && !/\bQ[1-4]\b|\bquarter/i.test(sentence) && (sentence.match(/\bFY\s?(?:20)?\d\d\b/g)?.length ?? 0) >= 2 ? [`"${weeks}" is the length of a quarter, but the figures are given for fiscal years. Look up which period the source gives them for, and correct the label or the figures`] : [];
}

const EDITING_NOTE = /\bauto-saved\b[^\]).;|]*|\[(?:the )?research (?:notes?|file)\b[^\]]*\]|\b(?:(?:is|are|was|were) )?(?:not |also |only )?(?:noted |reported |listed |found |quoted )?in (?:the |our )?(?:fact ledger|research (?:notes?|file))\b|\((?:the\s+)?research notes?\b[^)]*\)|\bnot (?:re-?)?saved (?:to|in) the ledger\b|[;:(,]\s*(?:add|insert|fix|replace|change|remove|update)\s+(?:the\s+|a\s+)?(?:date|title|venue|year|citation|source|link|quote|label|figure)\b[^.;)]*|\blabel\s+["“][^"”]+["”]\s+(?:as\s+)?unverified\b|\b(?:TODO|TBD|FIXME)\b|\[(?:still )?pending\b[^\]]*\]|\[(?:figure |figures? )?(?:passage|release|10-K|filing|source|context)\](?!\()|[—–-]\s*pending(?=\s*[).;])|[—–-]\s*do not (?:extrapolate|reconcile|mix)\b[^.;)]*|[\[(](?:still |yet )?(?:to be|needs? to be)\s+(?:saved|added|checked|verified|confirmed|filled|cited|updated)\b[^\])]*[\])]|\bStatus:[^·|;.]*\b(?:draft|pending)\b[^·|;.]*|\b(?:is|are|was|were)\s+(?:now|since)\s+(?:saved|recorded)(?: as (?:a )?facts?)?|\((?:as )?per (?:the )?research notes?\)|\b(?:citations?\s+pending|pending (?:the )?verifi(?:er|cation)|(?:to be )?cited by the verifier)\b/gi;

/** "Ord (tobyord.com; add date 25 June 2025)": an instruction from the review was pasted into the report in place of being done. */
export const editingNotes = (sentence: string): string[] =>
	(sentence.replace(/`[^`]*`/g, " ").match(EDITING_NOTE) ?? []).map((note) => `"${note.replace(/^[;:(,]\s*/, "").trim()}" is a note to the editor, not report text. Do what it says and remove it`);

const FILING = /\b(?:10-K|20-F|10-Q|annual report|Item 1A?|MD&A)\b/i;
const NOT_READ = /\b(?:not|never)(?: been| yet)? (?:read|opened)\b|\bn['’]t (?:read|open)\b|\bheading-level\b/i;

/** "Full Item 1A text not read directly": a gap that the agent can close itself, because filings are public. */
export const filingsNotRead = (sentences: string[]): string[] => sentences.filter((sentence) => FILING.test(sentence) && NOT_READ.test(sentence)).map((sentence) => sentence.replace(TAGS, "").trim().slice(0, 200));
