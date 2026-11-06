// The mood chips in search: colors, groups (pleasant, high…) and single feelings,
// each with a short explanation for its tap sheet. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MOOD_GROUPS, moodExplained, moodOf } from "../src/config/emotions.js";

test("groups are the colors that share an energy or a pleasantness", () => {
	assert.deepEqual([...MOOD_GROUPS.pleasant.colors].sort(), ["green", "yellow"]);
	assert.deepEqual([...MOOD_GROUPS.unpleasant.colors].sort(), ["blue", "red"]);
	assert.deepEqual([...MOOD_GROUPS.high.colors].sort(), ["red", "yellow"]);
	assert.deepEqual([...MOOD_GROUPS.low.colors].sort(), ["blue", "green"]);
});

test("every mood chip has a sheet that says what it means", () => {
	assert.match(moodExplained("blue").text, /Low energy, unpleasant/);
	assert.match(moodExplained("pleasant").text, /Yellow.*Green/);
	assert.equal(moodExplained("awe").title, "Awe");
	assert.equal(moodExplained("nothing-here"), null);
	assert.equal(moodExplained(""), null);
});

test("a single feeling says which color it is in", () => {
	assert.equal(moodOf("angry"), "red");
	assert.match(moodExplained("angry").text, /red color/);
});
