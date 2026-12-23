import { test } from "node:test";
import assert from "node:assert/strict";
import { sheetParts } from "../src/models/menu-sheet.js";

const ids = (list) => list.map((i) => (i === "-" ? "-" : i.id));

test("the phone's sheet: quick rows go up to the icons, More's rows are spread, no stray lines", () => {
	const { quick, rows } = sheetParts([
		{ id: "edit", quick: "Edit" },
		"-",
		{ id: "index" },
		{ id: "share", quick: "Share", sub: [{ id: "link" }] },
		{ id: "more", spread: true, sub: [{ id: "rename" }, "-", { id: "copy", quick: "Copy" }, { id: "download" }] },
		"-",
		{ id: "delete", quick: "Delete" },
	]);
	assert.deepEqual(ids(quick), ["edit", "share", "copy", "delete"]);
	assert.deepEqual(ids(rows), ["index", "-", "rename", "-", "download"]);
});

test("the phone's sheet: a menu with no quick rows keeps its order, and a ▸ row stays one row", () => {
	const items = [{ head: "Kyle" }, { id: "profile" }, { id: "theme", sub: [{ id: "light" }] }, "-", { id: "trash" }];
	assert.deepEqual(sheetParts(items), { quick: [], rows: items });
	assert.deepEqual(sheetParts([]), { quick: [], rows: [] });
});
