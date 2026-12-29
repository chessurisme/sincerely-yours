// What a [[link]] calls the card it points at (wiki: links).
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkView } from "../src/models/note-links.js";
import { state } from "../src/models/state.js";

const at = "2026-11-01T00:00:00.000Z";
const card = (start, extra = {}) => ({ id: `${start}-1111-4000-8000-000000000001`, title: "", body: "", createdAt: at, updatedAt: at, dayKey: "2026-11-01", tags: [], ...extra });
const file = (name) => ({ attachments: [{ id: "f", name, type: "application/pdf", size: 1 }] });
const label = (target) => linkView(target).label;

test("a link to a card made from a file shows the whole file name, not the ID", () => {
	const long = `${"November 2026 report ".repeat(6)}(S-30).pdf`;
	state.notes = [card("533876f5", file("November 2026 (S-26).pdf")), card("6b2bc18f", file(long)), card("8a300740", { ...file("a.pdf"), title: "My own title" })];
	assert.equal(label("533876f5"), "November 2026 (S-26).pdf");
	assert.equal(label("6b2bc18f"), long);
	assert.equal(label("8a300740"), "My own title");
});

test("a card with no title goes by its first line, and by its ID only when it is empty", () => {
	state.notes = [card("aaaaaaa1", { body: "\n## Buy **milk** at [the shop](https://example.com)\nMore" }), card("aaaaaaa2"), card("aaaaaaa3", { body: "word ".repeat(40) })];
	assert.equal(label("aaaaaaa1"), "Buy milk at the shop");
	assert.equal(label("aaaaaaa2"), "#aaaaaaa2");
	assert.ok(label("aaaaaaa3").length <= 60 && label("aaaaaaa3").endsWith("…"));
});

test("a link in the first line shows a name, keeps private cards private, and never goes round", () => {
	state.notes = [
		card("bbbbbbb1", { body: "See [[bbbbbbb2]]" }),
		card("bbbbbbb2", file("Plan.pdf")),
		card("bbbbbbb3", { body: "[[bbbbbbb4]]" }),
		card("bbbbbbb4", { title: "Secret", tags: ["private"] }),
		card("bbbbbbb5", { body: "[[bbbbbbb6]]" }),
		card("bbbbbbb6", { body: "[[bbbbbbb5]]" }),
	];
	assert.equal(label("bbbbbbb1"), "See Plan.pdf");
	assert.equal(label("bbbbbbb3"), "Private card");
	assert.equal(label("bbbbbbb4"), "Private card");
	assert.equal(label("bbbbbbb5"), "…");
});
