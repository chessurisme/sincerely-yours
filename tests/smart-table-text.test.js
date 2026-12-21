// Smart tables read from Markdown with no editor (models/smart-table-text.js),
// for an AI editing a note through the API: a table stays smart when it comes
// back without its setup, and pasted pictures come back whole.
// The editor's mouse drag rule (models/table-drag.js) is here too. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "../src/models/markdown-schema.js";
import { decodeSmart, encodeSmart } from "../src/models/smart-table.js";
import { keepSmartTables, picturesIn, smartTablesOf, tablesIn, withPicturePlaces, withPicturesBack } from "../src/models/smart-table-text.js";
import { dragPick } from "../src/models/table-drag.js";

const COLS = [{ type: "text" }, { type: "number", format: "currency", currency: "USD" }, { type: "checkbox" }];
const smartLine = (cols = COLS, more = "") => `{: ${more}smart=${encodeSmart({ cols })}}`;
const TABLE = "| Item | Cost | Paid |\n| --- | --- | --- |\n| Rent | 330 | \\[x\\] |\n| Food | 677 | \\[ \\] |";
const NOTE = `# Budget\n\n${TABLE}\n\n${smartLine()}\n\nAfter.`;

const setupOf = (md, n = 0) => decodeSmart(tablesIn(md)[n].code);

test("tables are found with their rows and setup, in quotes too, never in code", () => {
	const md = `${NOTE}\n\n\`\`\`\n| a | b |\n| - | - |\n\`\`\`\n\n> | A | B |\n> | --- | --- |\n> | 1 | 2 |\n>\n> ${smartLine([{ type: "text" }, { type: "number" }])}`;
	const t = tablesIn(md);
	assert.equal(t.length, 2);
	assert.deepEqual(t[0].headers, ["Item", "Cost", "Paid"]);
	assert.deepEqual(t[0].rows[0], ["Rent", "330", "\\[x\\]"]);
	assert.equal(t[1].quote, "> ");
	assert.equal(setupOf(md, 1).cols[1].type, "number");
});

test("an AI reads what each smart column is, by name", () => {
	const [table] = smartTablesOf(NOTE);
	assert.equal(table.table, 1);
	assert.deepEqual(table.columns.map((c) => [c.name, c.type]), [["Item", "text"], ["Cost", "number"], ["Paid", "checkbox"]]);
	assert.equal(table.columns[1].currency, "USD");
	assert.deepEqual(smartTablesOf(TABLE), []);
});

test("a smart table sent back without its setup line stays smart", () => {
	const back = `# Budget\n\n${TABLE}\n| Gas | 50 | [x] |\n\nAfter.`;
	const kept = keepSmartTables(NOTE, back);
	assert.deepEqual(setupOf(kept).cols.map((c) => c.type), ["text", "number", "checkbox"]);
	// Its checkboxes are written the way the app writes them, and the note still reads as a smart table.
	assert.match(kept, /\| Gas \| 50 \| \\\[x\\\] \|/);
	const table = parseMarkdown(kept).content.content.find((n) => n.type.name === "table");
	assert.equal(table.attrs.smart, true);
});

test("columns added, dropped or moved keep their types by name; a new one is guessed", () => {
	const back = "| Paid | Item | When |\n| --- | --- | --- |\n| yes | Rent | 2026-12-01 |";
	const kept = keepSmartTables(NOTE, back);
	assert.deepEqual(setupOf(kept).cols.map((c) => c.type), ["checkbox", "text", "date"]);
	assert.match(kept, /\| \\\[x\\\] \| Rent \|/);
});

test("a setup line kept by the AI after a column was added is fitted again", () => {
	const back = `| Item | Cost | Paid | Note |\n| --- | --- | --- | --- |\n| Rent | 330 | \\[x\\] | hi |\n\n${smartLine(COLS, ".row-1-blue ")}`;
	const kept = keepSmartTables(NOTE, back);
	assert.deepEqual(setupOf(kept).cols.map((c) => c.type), ["text", "number", "checkbox", "text"]);
	assert.match(kept, /\{: \.row-1-blue smart=/);
});

test("an AI can make a table smart, change a column, or make it plain", () => {
	const plain = "| Task | Done | State |\n| --- | --- | --- |\n| Wash | x | Doing |";
	const made = keepSmartTables("", plain, [{ table: 1, columns: ["text", "checkbox", { type: "select", options: [{ name: "To do", color: "red" }] }] }]);
	const cols = setupOf(made).cols;
	assert.deepEqual(cols.map((c) => c.type), ["text", "checkbox", "select"]);
	// The option it named keeps its color; one only in the cells is added.
	assert.deepEqual(cols[2].options.map((o) => o.name), ["To do", "Doing"]);
	assert.match(made, /\| Wash \| \\\[x\\\] \| Doing \|/);
	const off = keepSmartTables(NOTE, NOTE, [{ table: 1, smart: false }]);
	assert.equal(tablesIn(off)[0].code, "");
	assert.equal(off.includes("smart="), false);
	assert.throws(() => keepSmartTables("", plain, [{ table: 2, columns: [] }]), /no table 2/);
	assert.throws(() => keepSmartTables("", plain, [{ table: 1, columns: ["text"] }]), /3 columns/);
});

test("a plain table that shares no names stays plain", () => {
	const other = "| A | B |\n| --- | --- |\n| 1 | 2 |";
	assert.equal(keepSmartTables(NOTE, other), other);
});

test("pasted pictures become #picture-N for the AI and come back as they were", () => {
	const data = "data:image/png;base64,iVBORw0KGgo=";
	const md = `Hi ![a.png](${data}){: .left width=40%}\n\n| File |\n| --- |\n| ![b](data:image/gif;base64,R0lG) |`;
	const shown = withPicturePlaces(md);
	assert.equal(shown, "Hi ![a.png](#picture-1){: .left width=40%}\n\n| File |\n| --- |\n| ![b](#picture-2) |");
	assert.equal(withPicturesBack(md, shown), md);
	assert.deepEqual(picturesIn(md), [data, "data:image/gif;base64,R0lG"]);
	assert.throws(() => withPicturesBack(md, "![x](#picture-3)"), /#picture-3/);
});

test("a mouse drag picks words, then the column, then the whole table", () => {
	const cell = (left) => ({ left, right: left + 1 });
	assert.equal(dragPick(cell(1), cell(1), true), "words");
	assert.equal(dragPick(cell(1), cell(1), false), "column");
	assert.equal(dragPick(cell(1), cell(2), false), "table");
	assert.equal(dragPick({ left: 0, right: 2 }, cell(1), false), "column");
});
