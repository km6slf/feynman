import { withoutTags } from "./source-text.js";

/** The heading above a figure in a table row: "52 Weeks Adjusted*". A column that says no more than its neighbours has a short heading. */
export type Column = { figure: string; heading: string };

type Cell = { text: string; from: number; to: number };
type Row = { start: number; end: number; cells: Cell[] };

const clean = (text: string): string => withoutTags(text).replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const YEAR = /^(?:FY\s?)?(?:19|20)\d\d$/i;
const FIGURE = /^[(+−–-]?\s?[$€£¥]?\s?\(?\d[\d,]*(?:\.\d+)?\s?\)?\s?%?\)?$/;
const isFigure = (text: string): boolean => FIGURE.test(text) && !YEAR.test(text);

/** The tables that a place in the page touches, as rows of cells with the grid columns that they cover. A quote often runs on into the footnote. */
function tablesAt(page: string, start: number, end: number): Row[][] {
	const lower = page.toLowerCase(), tables: Row[][] = [];
	for (let open = Math.max(0, lower.lastIndexOf("<table", start)); open >= 0 && open < end; open = lower.indexOf("<table", open + 1)) {
		if (!lower.startsWith("<table", open)) continue;
		const stop = lower.indexOf("</table", open), close = stop < 0 ? page.length : stop;
		if (close <= start) continue;
		tables.push([...page.slice(open, close).matchAll(/<tr\b[^>]*>([\s\S]*?)(?=<\/tr|<tr\b|$)/gi)].map((row) => {
			let column = 0;
			const cells = [...row[1]!.matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)(?=<\/t[dh]|<t[dh]\b|$)/gi)].map((cell) => {
				const from = column;
				column += Number(/colspan\s*=\s*["']?(\d+)/i.exec(cell[1]!)?.[1] ?? 1);
				return { text: clean(cell[2]!), from, to: column };
			});
			return { start: open + row.index, end: open + row.index + row[0].length, cells };
		}));
	}
	if (tables.length) return tables;
	// Markdown: the lines around the place that contain cell borders.
	let lines: Row[] = [];
	let at = 0;
	for (const line of page.split("\n")) {
		const row = { start: at, end: at + line.length, cells: [] as Cell[] };
		at += line.length + 1;
		if ((line.match(/\|/g)?.length ?? 0) > 1) lines.push({ ...row, cells: line.trim().replace(/^\||\|$/g, "").split("|").map((text, index) => ({ text: clean(text).replace(/^:?-{2,}:?$/, "").replace(/\*\*/g, ""), from: index, to: index + 1 })) });
		else { if (lines.length && lines.at(-1)!.end > start) tables.push(lines); lines = []; if (row.start > end) break; }
	}
	return lines.length && lines.at(-1)!.end > start ? [...tables, lines] : tables;
}

/** The column headings of the figures in the table rows that a quote covers. Empty outside a table or without headings. */
export function columnsOf(page: string, start: number, end: number): Column[] {
	const found = tablesAt(page, start, end).flatMap((rows) => columnsIn(rows, start, end));
	return found.some(({ heading }) => heading) ? found.slice(0, 40) : [];
}

function columnsIn(rows: Row[], start: number, end: number): Column[] {
	const found: Column[] = [];
	const isData = (row: Row) => row.cells.some(({ text }) => isFigure(text));
	for (const [index, row] of rows.entries()) {
		if (row.end <= start || row.start >= end || !isData(row)) continue;
		// The nearest group of rows above that has text over the figures, not only a label at the left.
		const first = row.cells.find(({ text }) => isFigure(text))!.from, headings: Row[] = [];
		for (let above = index - 1; above >= 0; above -= 1) {
			const candidate = rows[above]!;
			const heads = !isData(candidate) && candidate.cells.some(({ text, to }) => text && to > first);
			if (heads) headings.unshift(candidate);
			else if (headings.length && candidate.cells.some(({ text }) => text)) break;
		}
		if (!headings.length) continue;
		for (const cell of row.cells) if (isFigure(cell.text)) {
			const heading = headings.flatMap(({ cells }) => cells.filter(({ text, from, to }) => text && from < cell.to && to > cell.from).map(({ text }) => text)).join(" ").slice(0, 120);
			found.push({ figure: cell.text, heading });
		}
	}
	return found;
}

export const showColumns = (columns: Column[]): string => columns.map(({ figure, heading }) => `${figure} = ${heading || "(no heading)"}`).join("; ");

const digits = (text: string): string => text.replace(/[^\d.]/g, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
const ADJUSTED = /adjust|\badj\b/i;

/**
 * Figures that a text calls adjusted although their column does not, or the reverse. In many filings the
 * reported column has no word of its own, so the two are easily swapped.
 */
export function swappedLabels(text: string, columns: Column[]): string[] {
	if (!columns.some(({ heading }) => ADJUSTED.test(heading)) || !columns.some(({ heading }) => !ADJUSTED.test(heading))) return [];
	return [...listsUnderLabel(text, columns), ...[...withoutTags(text).matchAll(/(?<![\d.,])[$€£¥]?(\d[\d,]*(?:\.\d+)?)\s?%?\s*\(?(?:on an?\s+)?(unadjusted|unadj|non-adjusted|as[- ]reported|reported|rep|adjusted|adj)\b/gi)].flatMap((match) => {
		const same = columns.filter(({ figure }) => digits(figure) === digits(match[1]!));
		const claimsAdjusted = /^adj/i.test(match[2]!);
		return same.length && same.every(({ heading }) => ADJUSTED.test(heading) !== claimsAdjusted) ? [match[0].trim()] : [];
	})];
}

/** "Adjusted: U.S. 8.2%, Canada 7.8%, total 8.4%; unadjusted total 6.6%": one label that stands before a list of figures. */
function listsUnderLabel(text: string, columns: Column[]): string[] {
	return withoutTags(text).replace(/\[[^\]]*\]/g, " ").split(/;|\n|(?<!\bU\.S)\.\s/).flatMap((part) => {
		const labels = [...part.matchAll(/\b(?:(adjusted|adj)|unadjusted|unadj|non-adjusted|as[- ]reported|reported)\b(?!\s+(?:EPS|earnings|operating|income|diluted|net))/gi)];
		const first = part.search(/\d[\d.,]*\s?%/);
		if (labels.length !== 1 || first < 0 || labels[0]!.index! > first) return [];
		const known = [...part.slice(labels[0]!.index).matchAll(/(?<![\d.,])(\d+(?:\.\d+)?)\s?%/g)].map((match) => columns.filter(({ figure }) => digits(figure) === digits(match[1]!))).filter((same) => same.length);
		// With one figure that fits, the label may belong to that one alone.
		const wrong = known.every((same) => same.every(({ heading }) => ADJUSTED.test(heading) !== Boolean(labels[0]![1])));
		return known.length && wrong ? [part.slice(labels[0]!.index).trim().slice(0, 80)] : [];
	});
}

/** Two or more headings in a row, before a run of at least four figures without words between them. */
function lostItsColumns(text: string): boolean {
	const first = text.search(/\d[\d.,]*\s?%/);
	return first >= 0 && /\badjusted\b\W+(?:\w+\W+){0,2}adjusted\b/i.test(text.slice(0, first)) && /(?:[-(]?\d[\d.,]*\s?%\)?\s+){3}[-(]?\d[\d.,]*\s?%/.test(text);
}

const PERIOD = "(?:\\d+[- ](?:Weeks?|Months?)|(?:First|Second|Third|Fourth) Quarter|Fiscal Year|Quarter|Year)(?: Ended)?";
const PAIRED_HEADINGS = new RegExp(`((?:${PERIOD}\\s+){2,})((?:Adjusted[\\\\*]{0,4}\\s+)+)`, "gi");
const PERCENT = "[(+−–-]?\\d[\\d.,]*\\s?%\\)?";

/**
 * Columns of a table whose copy kept only the words: "16 Weeks 16 Weeks 52 Weeks 52 Weeks Adjusted* Adjusted* U.S.
 * 10.7% 7.2% 8.2% 6.6%". When every period stands there twice and "Adjusted" once for each period, each pair is the
 * reported figure and then the adjusted one. Anything that does not fit this exactly gives no columns.
 */
export function pairedColumns(page: string, start: number, end: number): Column[] {
	const from = Math.max(0, start - 1500), text = page.slice(from, end + 300);
	return [...text.matchAll(PAIRED_HEADINGS)].flatMap((match) => {
		const periods = [...match[1]!.matchAll(new RegExp(PERIOD, "gi"))].map(([period]) => period), adjusted = match[2]!.match(/adjusted/gi)!.length;
		const fits = periods.length === 2 * adjusted && periods.every((period, index) => index % 2 === 0 ? periods[index + 1]?.toLowerCase() === period.toLowerCase() : periods[index + 1]?.toLowerCase() !== period.toLowerCase());
		if (!fits) return [];
		const found: Column[] = [], row = new RegExp(`[\\s….]*[A-Z][\\p{L}.&'’/ -]*?\\s+((?:${PERCENT}\\s*){${periods.length}})(?!\\s*${PERCENT})`, "uy");
		row.lastIndex = match.index + match[0].length;
		for (let line = row.exec(text); line; line = row.exec(text)) {
			// Only rows that the quote covers.
			if (from + line.index < end && from + row.lastIndex > start) for (const [index, [figure]] of [...line[1]!.matchAll(new RegExp(PERCENT, "g"))].entries()) found.push({ figure, heading: `${periods[index]}${index % 2 ? " Adjusted" : ""}` });
		}
		return found;
	}).slice(0, 40);
}

/** Copies are easy to find and the original is not, unless the search names the kind of document. */
const FIND_ORIGINAL = 'Open the original, where the columns are kept, save the fact from there and cite it. Search the web for "<company> <date of the release> press release Exhibit 99.1 sec.gov": listed companies in the United States file each earnings release there.';

/** Told when the fact is saved, while the researcher still has the page at hand. */
export const lostColumnsNote = (claim: string, quote: string, columns: Column[]): string | undefined =>
	!columns.some(({ heading }) => heading) && lostItsColumns(withoutTags(quote).replace(/\\/g, "")) && /\b(?:adjusted|adj|unadjusted|reported)\b/i.test(claim) ? `This copy of the table lost its columns, so it does not show which figures are adjusted. ${FIND_ORIGINAL} Do that now: otherwise the report has to mark these labels as not confirmed.` : undefined;

const YEAR_BEFORE = /\b(?:(?:prior|previous|preceding|last)[- ](?:fiscal[- ])?year|year[- ](?:earlier|ago|before))\b/i;

/** "Prior-year 52-week: U.S. 7.2%" from a table whose columns were a quarter and its adjusted figures: the writer guessed what a column means. */
export const guessedYear = (claim: string, quote: string, columns: Column[]): string | undefined => {
	const text = withoutTags(quote).replace(/\\/g, "");
	return !columns.some(({ heading }) => /\b(?:19|20)\d\d\b/.test(heading)) && lostItsColumns(text) && !YEAR_BEFORE.test(text) ? YEAR_BEFORE.exec(claim)?.[0] : undefined;
};

/**
 * Copies of a release often keep the words of a table but not its columns: "52 Weeks 52 Weeks Adjusted Adjusted U.S.
 * 8.2% 6.6%". Which figure is the adjusted one cannot be read from such a quote, and writers guess.
 */
export function unconfirmedColumns(sentence: string, cited: { id: string; quote: string; columns?: Column[] }[]): string[] {
	if (/column not confirmed/i.test(sentence)) return [];
	const known = cited.flatMap(({ columns }) => columns ?? []).filter(({ heading }) => heading).map(({ figure }) => digits(figure));
	const figures = [...sentence.replace(/\[[^\]]*\]/g, " ").matchAll(/(?<![\d.,])[$€£¥]?(\d[\d,]*(?:\.\d+)?)\s?%?\s*\(?(?:unadjusted|unadj|as[- ]reported|reported|rep|adjusted|adj)\b/gi)].map((match) => digits(match[1]!)).filter((figure) => !known.includes(figure));
	return cited.flatMap(({ id, quote, columns }) => {
		const text = withoutTags(quote).replace(/\\/g, "");
		if (columns?.some(({ heading }) => heading) || !lostItsColumns(text)) return [];
		const paired = pairedColumns(text, 0, text.length);
		if (paired.length) {
			const swapped = swappedLabels(sentence.replace(/\[[^\]]*\]/g, " "), [...paired, ...cited.flatMap((other) => other.columns ?? [])]);
			return swapped.length ? [`the columns of ${id} contradict "${swapped.join('", "')}": ${showColumns(paired).slice(0, 600)}`] : [];
		}
		const stated = [...text.matchAll(/\d[\d,]*(?:\.\d+)?(?=\s?%)/g)].map((match) => digits(match[0]));
		const own = [...new Set(figures.filter((figure) => stated.includes(figure)))];
		return own.length ? [`the quote of ${id} comes from a copy of a table that lost its columns, so it does not show whether ${own.join(", ")} is the adjusted or the reported figure. ${FIND_ORIGINAL} If you do not find it, keep every figure as it is and add (column not confirmed) after it. Do not replace exact figures with rounded ones from another document, and do not drop a year or a measure`] : [];
	});
}
