import type { Quantity } from "./fact-ledger.js";

const SCALES: Record<string, number> = { "": 1, k: 1e3, m: 1e6, b: 1e9, t: 1e12 };

/** The full number: "$1.2 billion" is 1,200,000,000. Percentages and multiples have none. */
export const amount = (item: Quantity): number => Number(item.value) * (SCALES[item.unit] ?? NaN);

const show = (item: Quantity): string => item.text.replace(/\s+/g, " ");

export type Calculation = { figure: string; status: "matches" | "wrong" | "not reproduced"; working?: string };

/**
 * Repeats a stated ratio, growth rate, difference or sum from the figures of the cited facts.
 * "wrong" means that one of them gives almost the stated number, so it was miscalculated or misrounded.
 */
export function recalculate(stated: Quantity, inputs: Quantity[]): Calculation {
	const scale = SCALES[stated.unit] ?? 1;
	const step = scale * 10 ** -(stated.value.split(".")[1]?.length ?? 0), target = Number(stated.value) * scale;
	let best: { off: number; result: number; working: string } | undefined;
	const consider = (result: number, working: string) => {
		const off = Math.abs(Math.abs(result) - target) / step;
		if (Number.isFinite(off) && (!best || off < best.off)) best = { off, result: Math.abs(result), working };
	};
	for (const a of inputs) for (const b of inputs) {
		if (a === b) continue;
		const [x, y] = [amount(a), amount(b)], pair = (sign: string) => `${show(a)} ${sign} ${show(b)}`;
		const sameKind = !a.currency || !b.currency || a.currency === b.currency;
		if (sameKind && x > 0 && y > 0) {
			if (stated.unit === "%") { consider(x / y * 100, pair("÷")); consider((x / y - 1) * 100, `${pair("÷")} − 1`); }
			else if (stated.unit === "x") consider(x / y, pair("÷"));
			else { consider(x - y, pair("−")); consider(x + y, pair("+")); if (!stated.currency) consider(x / y, pair("÷")); }
		}
		if (a.unit === "%" && b.unit === "%") {
			const points = Number(a.value) - Number(b.value);
			if (!stated.unit) consider(points, pair("−"));
			if (stated.unit === "bp") consider(points * 100, pair("−"));
		}
	}
	const figure = show(stated);
	// Inputs are often rounded themselves, so allow slightly more than half a unit in the last place.
	if (best && best.off <= 0.6) return { figure, status: "matches", working: best.working };
	if (best && best.off <= 3 && step / target < 0.02) return { figure, status: "wrong", working: `${best.working} = ${Number((best.result / scale).toFixed(Math.max(0, Math.round(-Math.log10(step / scale)))))}${stated.unit === "%" ? "%" : ` ${stated.unit}`.trimEnd()}` };
	return { figure, status: "not reproduced" };
}
