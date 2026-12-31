import type { Quantity } from "./fact-ledger.js";

const SCALES: Record<string, number> = { "": 1, k: 1e3, m: 1e6, b: 1e9, t: 1e12 };

/** The full number: "$1.2 billion" is 1,200,000,000. Percentages and multiples have none. */
export const amount = (item: Quantity): number => Number(item.value) * (SCALES[item.unit] ?? NaN);

const show = (item: Quantity): string => item.text.replace(/\s+/g, " ");

export type Calculation = { figure: string; status: "matches" | "wrong" | "not reproduced"; working?: string; closest?: string };

/** Among more amounts than this, an unrelated pair often comes close to any number by chance. */
const FEW_AMOUNTS = 4;

const NUMBER = /^([$€£¥]?)\s?(\d+(?:,\d{3})*(?:\.\d+)?)(?:\s?(%|trillion\b|billion\b|million\b|thousand\b|tn\b|bn\b|mn\b|[BMKTbmkt](?![\p{L}\p{N}])))?/u;
type Token = number | string;
type Formula = { text: string; result?: number; states?: string; unknown: string[] };

/** The amount of a written operand, taken from the cited fact that states it, or undefined. "11,685" can stand for $11,685 million. */
function operand(value: string, unit: string, inputs: Quantity[]): number | undefined {
	const number = Number(value), step = 10 ** -(value.split(".")[1]?.length ?? 0);
	if (unit === "%") return inputs.some((item) => item.unit === "%" && Number(item.value) === number) ? number / 100 : undefined;
	if (!unit && (number === 1 || number === 100)) return number;
	// "0.11 × 297,247" for a share of 11%.
	if (!unit && /^0\.\d+$/.test(value) && inputs.some((item) => item.unit === "%" && Math.abs(Number(item.value) - number * 100) < 1e-9)) return number;
	const amounts = inputs.map(amount).filter(Number.isFinite);
	const precise = value.replace(/\D/g, "").replace(/^0+/, "").length >= 3;
	// "4.4" can stand for $4.4 billion, but only exactly.
	for (const scale of unit ? [SCALES[unit]!] : precise || value.includes(".") ? Object.values(SCALES) : [1]) {
		const near = amounts.filter((item) => Math.abs(item - number * scale) <= (precise ? 0.5001 * step * scale : 0)).sort((a, b) => Math.abs(a - number * scale) - Math.abs(b - number * scale));
		if (near.length) return near[0];
	}
	// "10.1 ÷ 4.7" for two growth rates, written without their signs.
	if (!unit && value.includes(".") && inputs.some((item) => item.unit === "%" && Number(item.value) === number)) return number / 100;
	return undefined;
}

/**
 * True when the cited facts state this number in another form: "4,400" or "4.4" beside an operator for $4.4 billion,
 * and "$706.4B" for $706,413 million.
 */
export function restates(item: Quantity, sentence: string, inputs: Quantity[]): boolean {
	if (item.unit === "%" || item.value.replace(/\D/g, "").replace(/^0+/, "").length < 2) return false;
	// "0.11 × 297,247": the sign belongs to the formula, not to the figure as in "a 3× speedup".
	if (/^x$/i.test(item.unit) && new RegExp(`(?<![\\d.,])${item.value.replace(".", "\\.")}\\s?×\\s*[$€£(]?\\d`).test(sentence)) return operand(item.value, "", inputs) !== undefined;
	if (item.unit) return item.unit in SCALES && item.value.replace(/\D/g, "").length >= 3 && operand(item.value, item.unit, inputs) !== undefined;
	const text = item.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return !item.currency && operand(item.value, "", inputs) !== undefined && new RegExp(`[÷/×*−+]\\s*\\(?${text}(?![\\d.,]\\d)|(?<![\\d.,])${text}\\)?\\s*[÷/×*−+]`).test(sentence);
}

/** Works out "(11,685 − 10,383) ÷ 10,383". Returns undefined when the tokens are not a complete formula. */
function evaluate(tokens: Token[]): number | undefined {
	let at = 0;
	const atom = (): number => {
		const token = tokens[at++];
		if (typeof token === "number") return token;
		if (token !== "(") return NaN;
		const inner = sum();
		return tokens[at++] === ")" ? inner : NaN;
	};
	const product = (): number => {
		let result = atom();
		while (tokens[at] === "×" || tokens[at] === "÷") result = tokens[at++] === "×" ? result * atom() : result / atom();
		return result;
	};
	const sum = (): number => {
		let result = product();
		while (tokens[at] === "+" || tokens[at] === "−") result = tokens[at++] === "+" ? result + product() : result - product();
		return result;
	};
	const result = sum();
	return at === tokens.length && Number.isFinite(result) ? result : undefined;
}

/** The formulas written out in a sentence, worked out from the figures of the cited facts. */
export function formulas(sentence: string, inputs: Quantity[]): Formula[] {
	const text = sentence.replace(/\[F[0-9a-f]{6}[^\]]*\]/g, " ").replace(/\*\*/g, ""), found: Formula[] = [], steps: { stated: number; result: number }[] = [];
	let tokens: { token: Token; start: number; end: number; unknown?: string }[] = [];
	const close = (end: number) => {
		while (tokens.length && typeof tokens.at(-1)!.token === "string" && tokens.at(-1)!.token !== ")") tokens.pop();
		while (tokens.length && typeof tokens[0]!.token === "string" && tokens[0]!.token !== "(") tokens.shift();
		// The formula usually stands inside the label's own brackets.
		for (let depth = tokens.reduce((sum, { token }) => sum + (token === "(" ? 1 : token === ")" ? -1 : 0), 0); depth !== 0 && tokens.length; depth += depth > 0 ? -1 : 1) {
			if (depth > 0 && tokens[0]!.token === "(") tokens.shift(); else if (depth < 0 && tokens.at(-1)!.token === ")") tokens.pop(); else break;
		}
		if (tokens.filter(({ token }) => typeof token === "number").length > 1) {
			const start = tokens[0]!.start, last = tokens.at(-1)!.end;
			const unknown = tokens.flatMap((item) => (item.unknown ? [item.unknown] : []));
			const result = evaluate(tokens.map(({ token }) => token));
			const states = /^\s*(?:=|≈)\s*[~≈$€£¥+−-]*\s?(\d+(?:,\d{3})*(?:\.\d+)?)/.exec(text.slice(last, end + 40))?.[1]?.replace(/,/g, "");
			if (result !== undefined && !unknown.length && states && !/^\s*%/.test(text.slice(last).replace(/^\s*(?:=|≈)\s*[~≈$€£¥+−-]*\s?[\d,.]+/, ""))) {
				// "99.6 + 35.8 = 135.4; 135.4 ÷ 108.8": a later formula may use what an earlier one gives, when that is right.
				const step = 10 ** -(states.split(".")[1]?.length ?? 0);
				if (Object.values(SCALES).some((scale) => Math.abs(result / scale - Number(states)) <= 0.6 * step)) steps.push({ stated: Number(states), result });
			}
			if (result !== undefined) found.push({ text: text.slice(start, last).replace(/\s+/g, " "), ...(unknown.length ? {} : { result }), unknown, states });
		}
		tokens = [];
	};
	for (let at = 0; at < text.length;) {
		const rest = text.slice(at), space = /^\s+/.exec(rest);
		if (space) { at += space[0].length; continue; }
		const number = /[\p{L}\p{N}.]$/u.test(text.slice(0, at)) ? null : NUMBER.exec(rest);
		const sign = /^[÷/×*−+()]/.exec(rest)?.[0] ?? (/\s$/.test(text.slice(0, at)) ? /^[-–x](?=\s)/.exec(rest)?.[0] : undefined);
		const afterNumber = typeof tokens.at(-1)?.token === "number" || tokens.at(-1)?.token === ")";
		if (number && !afterNumber) {
			const unit = /^%$/.test(number[3] ?? "") ? "%" : (number[3]?.[0]?.toLowerCase() ?? "");
			const value = number[2]!.replace(/,/g, ""), known = operand(value, unit, inputs) ?? (unit ? undefined : steps.find(({ stated }) => stated === Number(value))?.result);
			tokens.push({ token: known ?? Number(value) * (unit === "%" ? 0.01 : SCALES[unit] ?? 1), start: at, end: at + number[0].length, ...(known === undefined ? { unknown: number[0].trim() } : {}) });
			at += number[0].length;
		} else if (sign && (sign === "(" ? !afterNumber : sign === ")" ? tokens.length > 0 : afterNumber)) {
			tokens.push({ token: ({ "/": "÷", "*": "×", x: "×", "-": "−", "–": "−" } as Record<string, string>)[sign] ?? sign, start: at, end: at + 1 });
			at += 1;
		} else {
			close(at);
			at += number ? 0 : 1;
			if (number) continue;
		}
	}
	close(text.length);
	return found;
}

/**
 * Repeats a stated ratio, growth rate, difference or sum from the figures of the cited facts.
 * "wrong" means that one of them gives almost the stated number, so it was miscalculated or misrounded.
 * A formula written in the sentence decides. Without one, two figures that the sentence shows are
 * accepted. `quoted` holds the figures of the quotes, for formulas only. With neither, and with many amounts to choose from, a pair
 * that gives the number may be a coincidence, so it is only offered as `closest`.
 */
export function recalculate(stated: Quantity, inputs: Quantity[], sentence = "", shown: Quantity[] = [], quoted: Quantity[] = []): Calculation {
	const scale = SCALES[stated.unit] ?? 1;
	const step = scale * 10 ** -(stated.value.split(".")[1]?.length ?? 0), target = Number(stated.value) * scale;
	const decimals = Math.max(0, Math.round(-Math.log10(step / scale)));
	// A formula names its figures, so one that only the quotes state is no coincidence.
	const written = formulas(sentence, [...inputs, ...quoted]).flatMap(({ text, result, states, unknown }) => {
		if (result === undefined) return states === stated.value ? [{ text, unknown, off: Infinity, value: NaN, states: true }] : [];
		const readings = stated.unit === "%" ? [result * 100, (result - 1) * 100, result] : stated.unit === "bp" ? [result * 1e4] : stated.unit || stated.currency ? [result] : [result, result * 100, ...(Number(states) === Number(stated.value) ? [result / 1e3, result / 1e6, result / 1e9] : [])];
		return readings.map((value) => ({ text, unknown, off: Math.abs(Math.abs(value) - target) / step, value: Math.abs(value), states: Number(states) === Number(stated.value) }));
	}).sort((a, b) => a.off - b.off);
	const exact = written[0];
	if (exact && exact.off <= 0.6) return { figure: show(stated), status: "matches", working: exact.text };
	if (exact && exact.value && (exact.states || exact.off <= 3 && step / target < 0.02)) return { figure: show(stated), status: "wrong", working: `${exact.text} = ${Number((exact.value / scale).toFixed(decimals))}${stated.unit === "%" ? "%" : ""}` };
	if (exact?.unknown.length) return { figure: show(stated), status: "not reproduced", closest: `${exact.unknown.join(", ")} is not in the cited facts` };
	const visible = inputs.filter((item) => shown.some((other) => Math.abs(amount(item) - amount(other)) <= 1e-9 * amount(other)));
	if (sentence && visible.length > 1 && visible.length < inputs.length) {
		const pair = recalculate(stated, visible);
		if (pair.status === "matches") return pair;
	}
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
	const near = best && best.off <= 3 && step / target < 0.02 ? `${best.working} = ${Number((best.result / scale).toFixed(decimals))}${stated.unit === "%" ? "%" : ` ${stated.unit}`.trimEnd()}` : undefined;
	const amounts = new Set(inputs.filter((item) => !/^(?:%|bp|x)$/.test(item.unit)).map(amount)).size;
	if (best && best.off <= 0.6) return amounts <= FEW_AMOUNTS ? { figure, status: "matches", working: best.working } : { figure, status: "not reproduced", closest: `${best.working}; write the formula if this is it` };
	if (near && amounts <= FEW_AMOUNTS) return { figure, status: "wrong", working: near };
	return { figure, status: "not reproduced", ...(near ? { closest: near } : {}) };
}

const UNREPEATED_LABEL = /our calculation, not repeated by code\s*[:;,]\s*((?:[^()[\]]|\((?:[^()[\]]|\([^()]*\))*\)|\[F[^\]]*\])*)/gi;

/** "150.4 ÷ 706.413" with both amounts in billions: among many saved figures, each number alone can match one of another size. */
const inOneScale = (formula: string): string[] => ["B", "M", "K"].map((unit) => formula.replace(/(?<![\d.,])\d[\d,]*(?:\.\d+)?(?![\d.,]*\d)(?!\s?[%\p{L}])/gu, (number) => /^(?:1|100)$/.test(number) ? number : `${number}${unit}`));

/**
 * Agents also put "not repeated by code" on calculations that code can repeat. This works out the formula in each
 * such label from saved figures, and removes the words when every formula gives the figure in front of the label.
 */
export function confirmLabels(markdown: string, inputs: Quantity[], read: (text: string) => Quantity[]): { text: string; worked: Map<string, string> } {
	const worked = new Map<string, string>();
	const text = markdown.replace(UNREPEATED_LABEL, (label: string, body: string, at: number) => {
		const before = markdown.slice(Math.max(0, at - 160), at).split("\n").at(-1)!.replace(/\[F[^\]]*\]/g, " ");
		const stated = read(before).filter((item) => !item.minor).at(-1), written = formulas(body, inputs);
		if (!stated || !written.length) return label;
		const gives = (formula: string) => [formula, ...inOneScale(formula)].some((form) => {
			const [only, ...others] = formulas(form, inputs), { status, working } = recalculate(stated, inputs, form);
			return only?.result !== undefined && !others.length && status === "matches" && working === only.text;
		});
		// "150.4 ÷ (79.3 + 29.5 + 12.1) − 1 = 150.4 ÷ 120.9 − 1 = 24.4%": the label repeats a step, and the text has the whole formula.
		const whole = written.length === 1 && before.replace(/\*\*/g, "").includes(written[0]!.text) ? formulas(before, inputs).filter(({ text }) => text !== written[0]!.text) : [];
		const shown = written.every(({ text }) => gives(text)) ? written : written[0]!.result === undefined ? whole.filter(({ text }) => gives(text)).slice(0, 1) : [];
		if (!shown.length) return label;
		worked.set(recalculate(stated, inputs, shown[0]!.text).figure, shown.map((formula) => formula.text).join("; "));
		return label.replace(/, not repeated by code/i, "");
	});
	return { text, worked };
}

const DIVISION = /(?<![\d.,])[$€£]?(\d[\d,]*(?:\.\d+)?)\s?([BMK]|bn|billion|million)?\s*[\/÷]\s*[$€£]?(\d[\d,]*(?:\.\d+)?)\s?([BMK]|bn|billion|million)?\s*(?:=|≈)\s*[~≈]?(\d+(?:\.\d+)?)\s?%/gi;

const AMOUNT = "[$€£]?(\\d[\\d,]*(?:\\.\\d+)?)\\s?([BMK]|bn|billion|million)?(?![\\w%])", SHARE = "([+−–-])?\\s?[~≈]?(\\d+(?:\\.\\d+)?)\\s?%";
/** Now, before, stated growth, in the ways that notes and drafts write it. */
const GROWTH: { form: RegExp; pick: (match: RegExpMatchArray) => (string | undefined)[] }[] = [
	{ form: new RegExp(`(?<![\\d.,])${AMOUNT},? \\(?(up|down)\\s?${SHARE},? from ${AMOUNT}`, "gi"), pick: (m) => [m[1], m[2], m[6], m[7], m[3] === "down" ? "-" : m[4], m[5]] },
	{ form: new RegExp(`(?<![\\d.,])${AMOUNT}\\s*[/÷]\\s*${AMOUNT}\\s*[−–-]\\s*1\\s*[=≈]+\\s*${SHARE}`, "gi"), pick: (m) => [m[1], m[2], m[3], m[4], m[5], m[6]] },
	// "$6.750B (FY2025 $6.447B; +8.7%" and "$6.750B in FY2026, up from $6.447B in FY2025 (+8.7%)".
	{ form: new RegExp(`(?<![\\d.,])${AMOUNT} \\((?:vs\\.? )?(?:FY\\s?|fiscal )?20\\d\\d:? ${AMOUNT}[;,] ${SHARE}(?! \\(?(?:cc|adj))`, "gi"), pick: (m) => m.slice(1, 7) },
	{ form: new RegExp(`(?<![\\d.,])${AMOUNT}(?: in (?:FY\\s?|fiscal )?20\\d\\d)?,? (?:up|down) from ${AMOUNT}(?: in (?:FY\\s?|fiscal )?20\\d\\d)? \\(${SHARE}`, "gi"), pick: (m) => m.slice(1, 7) },
	{ form: new RegExp(`${SHARE}:? \\(${AMOUNT}\\s*[/÷]\\s*${AMOUNT}\\s*[−–-]\\s*1\\)`, "gi"), pick: (m) => [m[3], m[4], m[5], m[6], m[1], m[2]] },
];

/** "$5.907B, up 11.1% from $5.323B" (11.0%). Every value that the rounded amounts allow counts as right. */
function wrongGrowth(text: string): string[] {
	const digits = (value: string) => value.replace(/,/g, ""), half = (value: string) => 0.5 * 10 ** -(digits(value).split(".")[1]?.length ?? 0);
	return GROWTH.flatMap(({ form, pick }, kind) => [...text.matchAll(form)].flatMap((match) => {
		const [now, nowUnit = "", before, beforeUnit = "", sign, stated] = pick(match);
		const a = Number(digits(now!)), b = Number(digits(before!)), rate = Number(stated) * (sign && sign !== "+" ? -1 : 1);
		if (!b || /^(?:19|20)\d\d$/.test(digits(now!)) && /^(?:19|20)\d\d$/.test(digits(before!)) || nowUnit.slice(0, 1).toUpperCase() !== beforeUnit.slice(0, 1).toUpperCase()) return [];
		const low = ((a - half(now!)) / (b + half(before!)) - 1) * 100, high = ((a + half(now!)) / (b - half(before!)) - 1) * 100, room = half(stated!) * 1.02;
		// "35.8 ÷ 29.5 − 1 ≈ 21.0%" (21.4%): a reader who repeats a formula gets one result. "Up 11.1% from" can rest on exact amounts.
		if (kind > 0 && Math.abs(rate - (a / b - 1) * 100) <= half(stated!) * 1.02) return [];
		return kind === 0 && rate >= low - room && rate <= high + room ? [] : [`${match[0].replace(/\s+/g, " ")} is wrong: the result is ${((a / b - 1) * 100).toFixed(Math.max(2, stated!.split(".")[1]?.length ?? 0))}%`];
	}));
}

/** "11,685 / 303,154 = 38.5%" in notes or a draft: divisions whose stated percentage is wrong. No facts are needed for this. */
export function wrongDivisions(markdown: string): string[] {
	const number = (text: string) => Number(text.replace(/,/g, "")), unit = (text = "") => text.slice(0, 1).toUpperCase();
	const plain = markdown.replace(/\*\*|\[F[0-9a-f]{6}[^\]]*\]/g, "");
	return [...new Set([...wrongGrowth(plain), ...[...plain.matchAll(DIVISION)].flatMap((match) => {
		const [whole, above, first, below, second, stated] = match, step = 10 ** -(stated!.split(".")[1]?.length ?? 0);
		if (unit(first) !== unit(second) || !number(below!)) return [];
		const percent = (number(above!) / number(below!)) * 100;
		// Rounded inputs such as 4.4 / 3.8 leave the last digit open. Exact ones do not.
		const exact = [above!, below!].every((figure) => figure.replace(/\D/g, "").length >= 5);
		return Math.abs(percent - number(stated!)) <= (exact ? 0.51 : 1.01) * step ? [] : [`${whole.replace(/\s+/g, " ")} is wrong: the result is ${percent.toFixed(Math.max(2, stated!.split(".")[1]?.length ?? 0))}%`];
	})])];
}
