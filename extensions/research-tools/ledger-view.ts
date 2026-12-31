const AMOUNTS: Record<string, string> = { k: "thousands", m: "millions", b: "billions" };

/**
 * Agents print the whole ledger again and again. Three quarters of it is for code: the text around the quote, checksums
 * and dates. They get one short line for each fact, so that fewer sessions have to be summarized.
 */
export function shortLedger(output: string): string | undefined {
	if (!output.includes('"text_sha256"')) return undefined;
	let shortened = 0;
	const lines = output.split("\n").map((line) => {
		const start = line.indexOf('{"id":"F');
		if (start < 0) return line;
		try {
			const { id, claim, quote, title, source, scale } = JSON.parse(line.slice(start)) as Record<string, string | undefined>;
			if (!id || !claim || !quote) return line;
			shortened += 1;
			return `${line.slice(0, start)}[${id}] ${claim}${quote === claim ? "" : ` | quote: ${quote}`} | ${title ?? "source"}: ${source}${scale && AMOUNTS[scale] ? ` | amounts without a unit are in ${AMOUNTS[scale]}` : ""}`;
		} catch { return line; }
	});
	return shortened ? `[Feynman] ${shortened} facts, shown without their technical fields. The file still has them.\n${lines.join("\n")}` : undefined;
}
