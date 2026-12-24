// Cells copied from one table and pasted in another (models/table-paste.js). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { movedText, pastedOptions, readTabbed, shownText, writeTabbed } from "../src/models/table-paste.js";

const MONEY = { type: "number", format: "currency", currency: "USD" };

test("a smart cell keeps the words the person sees in a plain table", () => {
	assert.match(shownText(MONEY, "1200"), /1,200/);
	assert.equal(movedText("[x]", { type: "checkbox" }, null), "Yes");
	assert.equal(movedText("[ ]", { type: "checkbox" }, null), "No");
	assert.match(movedText("2026-12-02", { type: "date" }, null), /2026/);
	assert.equal(movedText("not a date", { type: "date" }, null), "not a date");
});

test("words that need no change are left alone, with their bold and links", () => {
	assert.equal(movedText("bold", null, null), null);
	assert.equal(movedText("bold", { type: "url" }, { type: "text" }), null);
	assert.equal(movedText("[x]", { type: "checkbox" }, { type: "checkbox" }), null);
});

test("words from a plain table become what the smart column takes", () => {
	assert.equal(movedText("$1,200.50", null, MONEY), "1200.5");
	assert.equal(movedText("Dec 25, 2026", null, { type: "date" }), "2026-12-25");
	assert.equal(movedText("Yes", null, { type: "checkbox" }), "[x]");
	assert.equal(movedText("No", null, { type: "checkbox" }), "[ ]");
});

test("a select column gains the pasted options, in the colors they had", () => {
	const to = { type: "select", options: [{ name: "Mid", color: "green" }] };
	const from = { type: "select", options: [{ name: "High", color: "red" }, { name: "mid", color: "pink" }] };
	assert.deepEqual(pastedOptions(to, ["High", "Mid", ""], from), [{ name: "Mid", color: "green" }, { name: "High", color: "red" }]);
});

test("cells as words with tabs go out and come back the same", () => {
	const rows = [["a", "two\nlines", ""], ['"quoted" word', "tab\there", "c"]];
	assert.deepEqual(readTabbed(writeTabbed(rows)), rows);
	assert.deepEqual(readTabbed("a\tb\r\nc\td\r\n"), [["a", "b"], ["c", "d"]]);
	assert.equal(readTabbed("no tabs here"), null);
	assert.equal(readTabbed("a\tb\nonly one"), null);
});
