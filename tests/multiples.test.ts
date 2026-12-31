import assert from "node:assert/strict";
import test from "node:test";

import { editingNotes, leadWithoutRates, wrongMultiples } from "../extensions/research-tools/meaning.js";

test("more than doubled has to be more than twice as much", () => {
	assert.match(wrongMultiples("Bolt's growth more than doubled Nut's (8.4% reported vs 4.3–4.6%).")[0]!, /1\.95 times/);
	assert.deepEqual(wrongMultiples("Bolt grew more than twice as fast (10.1% vs 4.7%)."), []);
	assert.deepEqual(wrongMultiples("Bolt grew over 2× as fast as Nut."), []);
	assert.equal(wrongMultiples("Bolt grew more than three times as fast (10.1% vs 4.7%).").length, 1);
});

test("steeper growth needs the rate of both sides", () => {
	assert.equal(leadWithoutRates("Nut's base is far larger; Bolt's online *growth* (~21%) is steeper.").length, 1);
	assert.equal(leadWithoutRates("Nut's online growth is faster.").length, 1);
	assert.deepEqual(leadWithoutRates("Nut's online growth (24.4%) is steeper than Bolt's (20.9%)."), []);
	assert.deepEqual(leadWithoutRates("Bolt's margin is higher."), []);
});

test("a reminder to save a figure is not report text", () => {
	assert.equal(editingNotes("Net sales were $5M (+5%) [TO BE SAVED] vs $4M.").length, 1);
	assert.equal(editingNotes("It is paid [TO BE SAVED — F8b4afb states the accrual].").length, 1);
	assert.deepEqual(editingNotes("The stores (to be opened in 2027) are large."), []);
});
