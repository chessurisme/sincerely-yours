// A new table row guesses its cells from the rows above (models/row-pattern.js).
import assert from "node:assert/strict";
import { test } from "node:test";
import { nextCellText } from "../src/models/row-pattern.js";

test("a number that steps the same way each row takes its next step", () => {
	assert.equal(nextCellText(["Week 1", "Week 2"]), "Week 3");
	assert.equal(nextCellText(["1", "2", "3"]), "4");
	assert.equal(nextCellText(["Card #1: Beach", "Card #2: Beach"]), "Card #3: Beach");
	assert.equal(nextCellText(["1.5", "2.0"]), "2.5");
	assert.equal(nextCellText(["007", "008"]), "009");
});

test("a date steps by days, across a month and a year", () => {
	assert.equal(nextCellText(["2026-12-01", "2026-12-08"]), "2026-12-15");
	assert.equal(nextCellText(["2026-12-30", "2026-12-31"]), "2027-01-01");
});

test("words that stay the same are copied", () => {
	assert.equal(nextCellText(["Done", "Done"]), "Done");
});

test("no pattern, one row, or a step the third row disagrees with: empty", () => {
	assert.equal(nextCellText(["apple", "pear"]), "");
	assert.equal(nextCellText(["only"]), "");
	assert.equal(nextCellText(["1", "2", "4"]), "");
	assert.equal(nextCellText(["Week 1", ""]), "");
});
