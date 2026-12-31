import assert from "node:assert/strict";
import test from "node:test";

import { adjustedAsYear } from "../extensions/research-tools/adjusted-years.js";

const columns = [["19.5%", "16 Weeks"], ["19.8%", "16 Weeks Adjusted*"], ["20.9%", "52 Weeks"], ["20.7%", "52 Weeks Adjusted*"]].map(([figure, heading]) => ({ figure: figure!, heading: heading! }));

test("the adjusted column is not the year before", () => {
	assert.equal(adjustedAsYear("Digital sales: FY2026 20.9%; FY2025 20.7% (52 weeks, adjusted ex-gasoline/FX)", columns).length, 1);
	assert.equal(adjustedAsYear("Digital sales grew **20.9% in FY2026** and 20.7% in 2025 [Faaaaaa].", columns).length, 1);
	assert.deepEqual(adjustedAsYear("FY2026: 20.9% reported / 20.7% adjusted; FY2025 15.6%", columns), []);
	assert.deepEqual(adjustedAsYear("Total 19.5% reported / 19.8% adjusted in FY2027 [Fbbbbbb] (20.9% / 20.7% in FY2026 [Faaaaaa]).", columns), []);
	assert.deepEqual(adjustedAsYear("FY2026 20.9%, FY2026 adjusted 20.7%", columns), []);
	assert.equal(adjustedAsYear("Total Company 20.9% (vs 20.7% prior year)", columns).length, 1);
	assert.deepEqual(adjustedAsYear("Total Company 20.9% (vs 20.7% adjusted); 15.6% in the prior year", columns), []);
});
