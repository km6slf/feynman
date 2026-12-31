import { SUBJECTS } from "./risk-lists.js";

type Page = { url: string; content: string };
export type RiskSentence = { source: string; subject: string; sentence: string };

/** Words that say what a risk would do. "We compete with other retailers" describes the business. */
const HARM = /\b(?:advers\w+|negativ\w+|harm(?:s|ed|ful)?|damage\w*|disrupt\w*|declin\w+|reduc\w+|impair\w*|los(?:s|e|ses)|fail(?:ure|s)?|unable|materially)\b/i;
/** The form of the headings under "Risk Factors". They name a risk in general, where the text below gives examples. */
const HEADING = /\b(?:could|may|might)\b[^.]{0,60}\b(?:affect|impact|harm)\b[^.]{0,120}\.$/i;
const MAY = /\b(?:could|may|might|can|would)\b/i;

/** The text of "Item 1A. Risk Factors" in an annual report. The table of contents has the same heading, with nothing under it. */
export function riskFactors(content: string): string {
	const starts = [...content.matchAll(/\bitem\s+1a\b\W{0,12}risk\s+factors/gi)].map(({ index }) => index);
	const sections = starts.map((start) => {
		const end = content.slice(start + 20).search(/\bitem\s+(?:1b|1c|2)\b\W{0,12}(?:unresolved|cybersecurity|properties)/i);
		return end < 0 ? "" : content.slice(start, start + 20 + end);
	});
	return sections.sort((left, right) => right.length - left.length)[0] ?? "";
}

/**
 * One sentence for each subject that the risk factors of an annual report name. Researchers save four risks of twenty,
 * all from the latest report, and the comparison then lacks the other year.
 */
export function riskSentences(page: Page): RiskSentence[] {
	const section = riskFactors(page.content);
	if (section.length < 5000) return [];
	const sentences = section.split(/\n+|(?<=[a-z)][.!])\s+(?=\p{Lu})/u).map((text) => text.trim()).filter((text) => text.length >= 50 && text.length <= 420 && /^\p{Lu}[^|]*\.$/u.test(text) && HARM.test(text) && MAY.test(text));
	const used = new Set<string>();
	return Object.entries(SUBJECTS).flatMap(([subject, words]) => {
		// The subject stands early in the sentence that is about it, and late in a list of examples.
		const place = (text: string) => text.search(words), rank = (text: string) => HEADING.test(text) && text.length <= 240 && place(text) < 120 ? 0 : 1;
		const found = sentences.filter((text) => !used.has(text) && place(text) >= 0).sort((left, right) => rank(left) - rank(right) || place(left) - place(right))[0];
		if (!found) return [];
		used.add(found);
		return [{ source: page.url, subject, sentence: found }];
	});
}

export type RiskFact = { id: string; subject: string; sentence: string; report: string };

/** A section for the notes with the risks that they do not cite yet, by annual report. */
export function riskNotes(notes: string, risks: RiskFact[]): string {
	const left = risks.filter(({ id }) => !notes.includes(id));
	if (!left.length) return "";
	const reports = [...new Set(left.map(({ report }) => report))];
	return `## Risks that the annual reports name (sentences saved by code)\n\n${reports.map((report) => `### ${report}\n${left.filter((risk) => risk.report === report).map(({ id, subject, sentence }) => `- ${subject}: "${sentence}" [${id}]`).join("\n")}`).join("\n\n")}\n`;
}
