type Column = { figure: string; heading: string };

const YEAR = "(?:FY\\s?|fiscal(?: year)?\\s)?((?:20)?\\d\\d)", plain = (text: string) => text.replace(/[^\d.]/g, "");
const bare = (heading: string) => heading.replace(/\(?\badjusted\b\)?\*?/gi, "").replace(/[^\p{L}\d]+/gu, " ").trim().toLowerCase();

/** The year that a text gives to a rate: "FY2026 20.9%" or "20.9% in FY2026". */
function yearOf(text: string, figure: string): string | undefined {
	const rate = `(?<![\\d.])${figure.replace(".", "\\.")}\\s?%`;
	const match = new RegExp(`\\b(?:FY\\s?|fiscal(?: year)? )?((?:FY\\s?|\\b)(?:20)?\\d\\d)\\b(?!\\s?%|\\.\\d|[- ]weeks?)[\\s:=(+–-]{0,6}(?:was |at |of )?[+]?${rate}`, "i").exec(text);
	const after = new RegExp(`${rate}\\s*(?:\\(|in |for )\\s*${YEAR}\\b(?!\\s?%|\\.\\d)`, "i").exec(text)?.[1];
	// "8.4% in FY2026 (5.9% / 7.6% in FY2025)": the first year belongs to the figure before it.
	const before = match && !/%[^%;.]{0,30}\b(?:in|for|during)\s*$/i.test(text.slice(0, match.index)) ? match[1] : undefined;
	return (after ?? before)?.replace(/\D/g, "").slice(-2);
}

/**
 * "Digital sales: FY2026 20.9%; FY2025 20.7%", from the columns "52 Weeks" and "52 Weeks Adjusted" of one table: both are
 * for the same year. A writer who looks for two years takes the adjusted column for the year before.
 */
export function adjustedAsYear(text: string, columns: Column[]): string[] {
	const words = text.replace(/\[F[^\]]*\]/g, " ").replace(/\*+/g, "");
	return columns.flatMap((column, index) => {
		if (!/\badjusted\b/i.test(column.heading) || !bare(column.heading)) return [];
		const own = columns[index - 1];
		if (!own || /\badjusted\b/i.test(own.heading) || bare(own.heading) !== bare(column.heading) || plain(own.figure) === plain(column.figure)) return [];
		const [reported, adjusted] = [plain(own.figure), plain(column.figure)], years = [yearOf(words, reported), yearOf(words, adjusted)];
		// "8.4% (vs 6.6% prior year)" gives the adjusted figure to the year before without its number.
		const before = new RegExp(`(?<![\\d.])${reported.replace(".", "\\.")}\\s?%[^%]{0,40}?\\b(?:vs\\.?|versus|against|compared (?:to|with)|from|up from|down from)\\s+[+]?${adjusted.replace(".", "\\.")}\\s?%\\s*(?:in |for )?(?:the )?(?:prior|previous|last|a|one|preceding)[- ]year`, "i").test(words);
		return before || years[0] && years[1] && years[0] !== years[1]
			? [`${reported}% and ${adjusted}% are given to different years, but the table has them for the same period: "${own.heading}" and "${column.heading}". ${adjusted}% is the adjusted figure of that period. Look up the other year in its own release`] : [];
	});
}
