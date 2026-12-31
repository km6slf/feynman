import assert from "node:assert/strict";
import test from "node:test";

import { checkDraft } from "../extensions/research-tools/fact-ledger.js";
import { wrongTotals } from "../extensions/research-tools/table-totals.js";

const table = (total: string) => ["| Segment | FY24 | FY25 |", "|---|---|---|", "| Home | $65.4B | $79.3B [F1a2b3c] |", "| Abroad | $24.8B | $29.5B |", "| Clubs | $9.9B | $12.1B |", total].join("\n");

test("a total that does not add up is found when the other columns do", () => {
	const [wrong, ...rest] = wrongTotals(table("| **Total** | **$120.1B** | **$120.9B** |"));
	assert.equal(rest.length, 0);
	assert.equal(wrong!.figure, "$120.1B");
	assert.equal(wrong!.line, 6);
	assert.match(wrong!.working, /\$65\.4B \+ \$24\.8B \+ \$9\.9B = 100\.1B/);
});

test("right totals, rounded totals and totals that are no sum are left alone", () => {
	assert.deepEqual(wrongTotals(table("| Total | $100.1B | $120.9B |")), []);
	assert.deepEqual(wrongTotals(table("| Total | $100B | $121B |")), []);
	assert.deepEqual(wrongTotals(table("| Total company | $300B | $400B |")), [], "the rows are only a part");
	assert.deepEqual(wrongTotals("| Region | FY24 | FY25 |\n|---|---|---|\n| US | 6.2% | 8.2% |\n| Canada | 5.0% | 7.8% |\n| Total | 5.9% | 8.4% |"), []);
});

test("the check of a draft lists a wrong total among the wrong calculations", () => {
	const { problems } = checkDraft(table("| Total | $120.1B | $120.9B |"), new Map());
	assert.ok(problems.wrongCalculations.some(({ calculations }) => calculations?.some(({ figure }) => figure === "$120.1B")));
});

test("what neither company is said to name needs a search", () => {
	const claims = (text: string) => checkDraft(`${text}\n`, new Map()).problems.claimsOfAbsence.length;
	assert.equal(claims("Neither company names AI as a standalone risk in Item 1A."), 1);
	assert.equal(claims("The margin is our own figure: neither release nor 10-K reports an operating-margin percentage."), 1);
	assert.equal(claims("Neither company is a guaranteed outperformer."), 0);
	assert.equal(claims("Neither company's sales fell."), 0);
});
