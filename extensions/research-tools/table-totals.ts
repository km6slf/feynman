export type WrongTotal = { line: number; text: string; figure: string; working: string };

type Amount = { value: number; decimals: number; unit: string; text: string };
const CELL = /^[$€£¥]?\s?(\d[\d,]*(?:\.\d+)?)\s?(billion|million|thousand|bn|mn|[BMK])?(?![\w%])/i;

/** The amount that a table cell starts with, without notes behind it: "**$99.6B** [F1a2b3c]". */
function amountIn(cell: string): Amount | undefined {
	const text = cell.replace(/[*~≈_]/g, "").trim(), match = CELL.exec(text);
	if (!match || /^[\d,.]+\s?%/.test(text)) return undefined;
	return { value: Number(match[1]!.replace(/,/g, "")), decimals: match[1]!.split(".")[1]?.length ?? 0, unit: (match[2]?.[0] ?? "").toLowerCase(), text: match[0].trim() };
}

/**
 * Totals in Markdown tables that are not the sum of the rows above them. A row called "Total" is not always a sum, so
 * a total counts as wrong only if the same row adds up in another column of the table.
 */
export function wrongTotals(markdown: string): WrongTotal[] {
	const found: WrongTotal[] = [];
	let rows: string[][] = [];
	for (const [index, line] of markdown.split("\n").entries()) {
		if (!/^\s*\|/.test(line)) { rows = []; continue; }
		if (/^[\s|:-]+$/.test(line)) { rows = []; continue; }
		const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
		if (/^[*_\s]*(?:grand |combined )?total\b/i.test(cells[0]!) && rows.length > 1) {
			const columns = cells.slice(1).flatMap((cell, at) => {
				const total = amountIn(cell), parts = rows.map((row) => amountIn(row[at + 1] ?? ""));
				if (!total || !parts.every((part) => part && part.unit === total.unit)) return [];
				const sum = parts.reduce((all, part) => all + part!.value, 0), places = Math.max(total.decimals, ...parts.map((part) => part!.decimals));
				// Each rounded part may be off by half of its last digit.
				const slack = 0.5 * [total, ...parts].reduce((all, part) => all + 10 ** -part!.decimals, 0);
				return [{ total, adds: Math.abs(sum - total.value) <= slack + 1e-9, working: `${parts.map((part) => part!.text).join(" + ")} = ${sum.toFixed(places)}${total.unit.toUpperCase()}` }];
			});
			// Bare small numbers are often counts or ranks, not amounts that add up.
			if (columns.some(({ adds }) => adds)) for (const { total, adds, working } of columns) if (!adds && /[$€£¥,]|\p{L}/u.test(total.text)) found.push({ line: index + 1, text: line.trim(), figure: total.text, working });
		}
		rows.push(cells);
	}
	return found;
}
