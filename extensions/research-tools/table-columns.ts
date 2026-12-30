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
	return [...withoutTags(text).matchAll(/(?<![\d.,])[$€£¥]?(\d[\d,]*(?:\.\d+)?)\s?%?\s*\(?(?:on an?\s+)?(unadjusted|unadj|non-adjusted|as[- ]reported|reported|adjusted|adj)\b/gi)].flatMap((match) => {
		const same = columns.filter(({ figure }) => digits(figure) === digits(match[1]!));
		const claimsAdjusted = /^adj/i.test(match[2]!);
		return same.length && same.every(({ heading }) => ADJUSTED.test(heading) !== claimsAdjusted) ? [match[0].trim()] : [];
	});
}
