// Smart tables (models/smart-table.js): their column setup survives a save,
// and their numbers, counts and sorting come out right. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown, serializeMarkdown, setSmartCheckboxInMarkdown } from "../src/models/markdown-schema.js";
import { calculate, cleanColumn, compareCells, currencySymbol, moneyParts, readTypedDate, convertText, decodeSmart, encodeSmart, formatNumber, guessType, isChecked, optionsFrom, readDate, readNumber, readPicks } from "../src/models/smart-table.js";
import { packTableCell, TABLE_OPTIONS_RE } from "../src/utils/table-layout.js";
import { withCurrency } from "../src/models/recent-currencies.js";
import { withoutDataImages } from "../src/utils/data-images.js";
import { cardMarkdown, setCheckboxInMarkdown } from "../src/utils/markdown.js";

const COLS = [{ type: "text" }, { type: "number", format: "currency", currency: "PHP", decimals: 2, calc: "sum" }, { type: "select", options: [{ name: "Done ✓", color: "green" }, { name: "To do", color: "red" }] }, { type: "checkbox", calc: "checked_pct" }];

test("the column setup's code holds only Markdown-safe letters and comes back the same", () => {
	const code = encodeSmart({ icons: false, cols: COLS });
	assert.match(code, /^[A-Za-z0-9.-]+$/);
	assert.deepEqual(decodeSmart(code), { icons: false, cols: COLS.map(cleanColumn) });
	assert.equal(decodeSmart("not*code"), null);
});

test("the options line reads layouts, the smart code, or both", () => {
	assert.deepEqual(TABLE_OPTIONS_RE.exec("{: .header-col .row-1-blue}").slice(1), [".header-col .row-1-blue", undefined]);
	assert.deepEqual(TABLE_OPTIONS_RE.exec("{: .pin-row smart=abc-.D}").slice(1), [".pin-row ", "abc-.D"]);
	assert.deepEqual(TABLE_OPTIONS_RE.exec("{: smart=abc}").slice(1), ["", "abc"]);
	assert.equal(TABLE_OPTIONS_RE.exec("{: }"), null);
});

test("a smart table opens and saves without a change", () => {
	const md = `| Name | Cost | State | Paid |\n| --- | --- | --- | --- |\n| Rent | 330 | Done ✓ | \\[x\\] |\n| Food | 677 | To do | \\[ \\] |\n\n{: .row-1-blue smart=${encodeSmart({ cols: COLS })}}`;
	const doc = parseMarkdown(md);
	const table = doc.firstChild;
	assert.equal(table.attrs.smart, true);
	assert.equal(table.child(0).child(1).attrs.col.currency, "PHP");
	assert.equal(serializeMarkdown(doc).trimEnd(), md);
});

test("a reader checkbox edits one smart cell without rewriting the note", () => {
	const options = `{: .merge-1-1-2-1 .cell-1-0-blue smart=${encodeSmart({ cols: COLS })}}`;
	const first = ["| Name | Cost | State | Paid |", "| --- | --- | --- | --- |", "| Rent \\| fees | 330 | Done ✓ | \\[x\\] |", "| Food | | | |", "", options].join("\r\n");
	const markdown = `${first}\r\n\r\n${first.split("\r\n").map((line) => `> ${line}`).join("\r\n")}\r\n\r\n- [ ] Outside`;
	const saved = setSmartCheckboxInMarkdown(markdown, 1, 0, 3, false);
	assert.equal(saved.body, markdown.replace("> | Rent \\| fees | 330 | Done ✓ | \\[x\\] |", "> | Rent \\| fees | 330 | Done ✓ | \\[ \\] |"));
	assert.equal(saved.column.calc, "checked_pct");
	const tickedEmpty = setSmartCheckboxInMarkdown(saved.body, 1, 1, 3, true);
	assert.match(tickedEmpty.body, /> \| Food \| \| \| \\\[x\\\] \|/);
	assert.equal(setSmartCheckboxInMarkdown(markdown, 1, 0, 1, true), null);
	assert.equal(setSmartCheckboxInMarkdown(markdown, 1, 2, 3, true), null);
	assert.equal(setCheckboxInMarkdown(`${markdown}\n\n1. [ ] Ordered`, 1, true).split("\n").at(-1), "1. [x] Ordered");
});

test("a shortened smart table keeps its column types on Cards", () => {
	const options = `{: smart=${encodeSmart({ cols: COLS })}}`;
	const table = ["| Name | Cost | State | Paid |", "| --- | --- | --- | --- |", ...Array(30).fill("| Rent | 330 | Done ✓ | \\[x\\] |"), "", options].join("\n");
	const preview = cardMarkdown(table, 240);
	assert.ok(preview.length < table.length);
	assert.ok(preview.endsWith(`\n\n${options}`));
});

test("a plain table stays plain, aligned columns included", () => {
	const md = "| a | b |\n| :---: | ---: |\n| 1 | 2 |";
	const doc = parseMarkdown(md);
	assert.equal(doc.firstChild.attrs.smart, false);
	assert.equal(serializeMarkdown(doc).trimEnd(), md);
});

test("Markdown blocks in plain and smart cells keep their structure on save", () => {
	const blocks = "A **bold** word.\n\n- A [link](https://example.com/)\n- A pipe `x|y` and a literal `<br />`";
	for (const options of ["", `\n\n{: smart=${encodeSmart({ cols: [{ type: "text" }, { type: "checkbox" }] })}}`]) {
		const md = `| Notes | Done |\n| --- | --- |\n| ${packTableCell(blocks)} | \\[ \\] |${options}`;
		const doc = parseMarkdown(md);
		const cell = doc.firstChild.child(1).firstChild;
		assert.equal(cell.child(0).child(1).marks[0].type.name, "strong");
		assert.equal(cell.child(1).type.name, "bullet_list");
		assert.equal(cell.child(1).childCount, 2);
		assert.equal(cell.child(1).child(1).textContent, "A pipe x|y and a literal <br />");
		assert.equal(serializeMarkdown(doc).trimEnd(), md);
	}
});

test("search skips the column setup's code", () => {
	assert.equal(withoutDataImages("| a |\n|---|\n\n{: smart=eyJjb2xz}").includes("eyJ"), false);
});

test("cell values read the way people type them", () => {
	assert.equal(readNumber("1,007.50"), 1007.5);
	assert.equal(readNumber("$12"), 12);
	assert.equal(readNumber("50%"), 50);
	assert.ok(Number.isNaN(readNumber("twelve")));
	assert.equal(isChecked("[x]"), true);
	assert.equal(isChecked("[ ]"), false);
	assert.deepEqual(readPicks("Red, Blue, red, "), ["Red", "Blue"]);
	assert.equal(readDate("2026-2-3"), "2026-02-03");
	assert.equal(readDate("2026-02-30"), "");
});

test("numbers show in their column's format", () => {
	assert.equal(formatNumber(1234.5, { format: "commas" }), (1234.5).toLocaleString());
	assert.equal(formatNumber(3, { decimals: 2 }), (3).toLocaleString(undefined, { minimumFractionDigits: 2 }));
	assert.match(formatNumber(50, { format: "percent" }), /^50%$/);
	assert.match(formatNumber(10, { format: "currency", currency: "USD" }), /10/);
});

test("Calculate counts, sums and shares", () => {
	const texts = ["330", "677", "", "abc"];
	assert.deepEqual(calculate({ type: "number", calc: "sum" }, texts), { short: "SUM", value: formatNumber(1007, { decimals: 2 }) });
	assert.equal(calculate({ type: "number", calc: "empty" }, texts).value, "1");
	assert.equal(calculate({ type: "number", calc: "filled_pct" }, texts).value, "75%");
	assert.equal(calculate({ type: "multi", calc: "values" }, ["a, b", "a", ""]).value, "3");
	assert.equal(calculate({ type: "multi", calc: "unique" }, ["a, b", "A", ""]).value, "2");
	assert.equal(calculate({ type: "checkbox", calc: "checked" }, ["[x]", "[ ]", "[x]"]).value, "2");
	assert.equal(calculate({ type: "date", calc: "date_range" }, ["2026-01-01", "2026-01-11"]).value, "10 days");
	assert.equal(calculate({ type: "number", calc: "median" }, ["1", "9", "4"]).value, formatNumber(4, { decimals: 2 }));
	assert.equal(calculate({ type: "text" }, ["a"]), null);
});

test("sorting puts empty cells last and selects in their list's order", () => {
	const num = ["10", "", "9", "100"].sort((a, b) => compareCells({ type: "number" }, a, b, 1));
	assert.deepEqual(num, ["9", "10", "100", ""]);
	const down = ["10", "", "9"].sort((a, b) => compareCells({ type: "number" }, a, b, -1));
	assert.deepEqual(down, ["10", "9", ""]);
	const col = { type: "select", options: [{ name: "High" }, { name: "Low" }] };
	assert.deepEqual(["Low", "High"].sort((a, b) => compareCells(col, a, b, 1)), ["High", "Low"]);
});

test("a column's type is guessed from its words, and kept when changed", () => {
	assert.equal(guessType(["1", "2.5", ""]), "number");
	assert.equal(guessType(["2026-01-02"]), "date");
	assert.equal(guessType(["[x]", "[ ]"]), "checkbox");
	assert.equal(guessType(["a@b.co"]), "email");
	assert.equal(guessType(["hello"]), "text");
	assert.equal(convertText("A, B", "multi", "select"), "A");
	assert.equal(convertText("yes", "text", "checkbox"), "[x]");
	assert.deepEqual(
		optionsFrom(["A", "B, A"], true).map((o) => o.name),
		["A", "B"],
	);
});

test("numbers read with any currency sign before or after them", () => {
	const signs = "$ ¢ £ ¤ ¥ ֏ ؋ ৲ ৳ ৻ ૱ ௹ ฿ ៛ ₠ ₡ ₢ ₣ ₤ ₥ ₦ ₧ ₨ ₩ ₪ ₫ € ₭ ₮ ₯ ₰ ₱ ₲ ₳ ₴ ₵ ₶ ₷ ₸ ₹ ₺ ₻ ₼ ₽ ₾ ₿".split(" ");
	for (const s of signs) {
		assert.equal(readNumber(`${s}1,234.5`), 1234.5, s);
		assert.equal(readNumber(`1234.5 ${s}`), 1234.5, s);
		assert.equal(readNumber(`-${s}5`), -5, s);
	}
	assert.equal(readNumber("PHP 12"), 12);
	assert.equal(readNumber("12 USD"), 12);
	// Words with a number in them stay words.
	assert.ok(Number.isNaN(readNumber("Q1")));
	assert.equal(guessType(["Q1", "Q2"]), "text");
});

test("money splits into its sign and amount, so a column's signs line up", () => {
	const money = moneyParts(-31413, { format: "currency", currency: "EUR", decimals: 2 });
	assert.equal(money.sign, "€");
	assert.equal(money.amount.replace(/[^\d.,-]/g, "").replace(/[−]/g, "-"), (-31413).toLocaleString(undefined, { minimumFractionDigits: 2 }).replace(/[^\d.,-]/g, ""));
	assert.equal(typeof money.first, "boolean");
	assert.equal(moneyParts(12, { format: "commas" }), null);
});

test("a date can be typed in many ways", () => {
	const now = new Date(2026, 11, 2);
	for (const t of ["2026-12-25", "12/25/2026", "12/25", "25/12", "Dec 25", "25 Dec 2026", "December 25, 2026", "dec. 25th"]) assert.equal(readTypedDate(t, now), "2026-12-25", t);
	assert.equal(readTypedDate("tomorrow", now), "2026-12-03");
	assert.equal(readTypedDate("2/30", now), "");
	assert.equal(readTypedDate("hello", now), "");
});

test("dragged column widths are saved with the table; an old Full width is let go", () => {
	const md = "| a | b |\n| --- | --- |\n| 1 | 2 |\n\n{: .w-0-180 .w-1-96}";
	const doc = parseMarkdown(md.replace("{: ", "{: .full "));
	assert.deepEqual(doc.firstChild.child(1).child(0).attrs.colwidth, [180]);
	assert.equal(serializeMarkdown(doc).trimEnd(), md);
	assert.deepEqual(TABLE_OPTIONS_RE.exec("{: .w-1-96}").slice(1), [".w-1-96", undefined]);
});

test("a new table's width, the words' own, is kept until every column has one", () => {
	const md = "| a | b |\n| --- | --- |\n| 1 | 2 |\n\n{: .fill}";
	const doc = parseMarkdown(md);
	assert.equal(doc.firstChild.attrs.fill, true);
	assert.equal(serializeMarkdown(doc).trimEnd(), md);
	const sized = parseMarkdown(md.replace(".fill", ".fill .w-0-180 .w-1-96"));
	assert.equal(serializeMarkdown(sized).trimEnd(), md.replace(".fill", ".w-0-180 .w-1-96"));
	assert.equal(parseMarkdown("| a | b |\n| --- | --- |\n| 1 | 2 |").firstChild.attrs.fill, false, "a table from before stays as it was");
});

test("a smart table with merged cells (turned smart anyway) keeps both", () => {
	const code = encodeSmart({ cols: [{ type: "text" }, { type: "number", calc: "sum" }, { type: "checkbox" }] });
	const md = `| Item | Cost | Paid |\n| --- | --- | --- |\n| Rent | 330 | \\[x\\] |\n| Note: shared bill |  |  |\n\n{: .merge-2-0-1-3 smart=${code}}`;
	const doc = parseMarkdown(md);
	const table = doc.firstChild;
	assert.equal(table.attrs.smart, true);
	assert.equal(table.child(2).child(0).attrs.colspan, 3);
	assert.equal(serializeMarkdown(doc).trimEnd(), md);
});

test("the two currencies picked last come first, each once", () => {
	assert.deepEqual(withCurrency([], "PHP"), ["PHP"]);
	assert.deepEqual(withCurrency(["PHP"], "USD"), ["USD", "PHP"]);
	assert.deepEqual(withCurrency(["USD", "PHP"], "EUR"), ["EUR", "USD"]);
	assert.deepEqual(withCurrency(["USD", "PHP"], "PHP"), ["PHP", "USD"]);
});

test("money shows a currency's sign where it has one, its letters where not", () => {
	assert.equal(currencySymbol("PHP"), "₱");
	assert.equal(currencySymbol("KRW"), "₩");
	assert.equal(currencySymbol("CHF"), "");
	assert.match(formatNumber(12, { format: "currency", currency: "PHP" }), /^₱/);
	assert.match(formatNumber(12, { format: "currency", currency: "CHF" }), /CHF/);
});

test("alignment of a column, a row and a cell survives a save", () => {
	const md = "| a | b | c |\n| :---: | --- | --- |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n\n{: .alrow-1-right .al-2-2-center}";
	const doc = parseMarkdown(md);
	const at = (r, c) => doc.firstChild.child(r).child(c).attrs.align;
	assert.equal(at(1, 0), "center"); // the column's
	assert.equal(at(1, 1), "right"); // the row's
	assert.equal(at(2, 2), "center"); // the cell's own
	assert.equal(at(2, 1), null);
	assert.equal(serializeMarkdown(doc).trimEnd(), md);
});

test("a column keeps its own icon: a Lucide name or an emoji, nothing else", async () => {
	const { cleanIcon } = await import("../src/models/smart-table.js");
	assert.equal(cleanIcon("wallet"), "wallet");
	assert.equal(cleanIcon("📝"), "📝");
	assert.equal(cleanIcon("<svg>"), "");
	assert.equal(cleanIcon("two words"), "");
	assert.equal(cleanColumn({ type: "text", icon: "wallet" }).icon, "wallet");
	assert.equal("icon" in cleanColumn({ type: "text", icon: "bad icon!" }), false);
});

test("a narrow column's Calculate shows the name's initials", async () => {
	const { calcInitials } = await import("../src/views/smart-cells.js");
	assert.equal(calcInitials("SUM"), "S");
	assert.equal(calcInitials("NOT EMPTY"), "NE");
	assert.equal(calcInitials("AVERAGE"), "A");
});
