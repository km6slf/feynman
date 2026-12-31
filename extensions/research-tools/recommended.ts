/** Addresses that a hint of Feynman told the agent to open. A limit on lookups that blocked one of them made the agent report a real paper as unavailable. */
const recommended = new Set<string>();
const plain = (url: string) => url.replace(/^https?:\/\/(?:www\.)?|[/#?]+$/g, "").toLowerCase();

export function recommend(urls: string[]): void {
	for (const url of urls) recommended.add(plain(url));
}

/** Whether a lookup opens nothing but recommended addresses. Each of them is let through once, so that a limit still ends a loop. */
export function takeRecommended(input: unknown): boolean {
	const { url, urls } = (input ?? {}) as { url?: unknown; urls?: unknown };
	const asked = [url, ...(Array.isArray(urls) ? urls : [])].filter((item): item is string => typeof item === "string").map(plain);
	if (!asked.length || !asked.every((item) => recommended.has(item))) return false;
	for (const item of asked) recommended.delete(item);
	return true;
}
