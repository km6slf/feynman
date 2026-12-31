import assert from "node:assert/strict";
import test from "node:test";

import { rateOfAPart } from "../extensions/research-tools/part-rows.js";

const PAGE = "Fees and other income\n\n6,750 \n\n6,447 \n\nTotal\n\nClub Nine segment\n\nFees and other income | $2,525 | $2,323\n\nFees and other income increased 8.7% for fiscal 2026. Fees and other income increased 4.7% overall.";

test("a rate that fits only the row of one segment has to name it", () => {
	const quote = "Fees and other income increased 8.7% for fiscal 2026";
	assert.match(rateOfAPart("Bolt fees and other income +8.7% in FY2026", quote, PAGE)!, /2,323 to 2,525\), one segment\. The largest.*6,447 to 6,750, which is 4\.7%/);
	assert.equal(rateOfAPart("Club Nine fees and other income +8.7% in FY2026", quote, PAGE), undefined);
	assert.equal(rateOfAPart("Fees and other income +4.7%", "Fees and other income increased 4.7% overall", PAGE), undefined);
	assert.equal(rateOfAPart("Rent +8.7%", "Rent paid increased 8.7%", PAGE), undefined);
});
