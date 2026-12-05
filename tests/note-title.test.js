// A new untitled note takes its H1 as the card's title. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { firstHeading, titleFromHeading } from "../src/models/note-title.js";

test("an opening H1 becomes the title and leaves the words", () => {
	assert.deepEqual(titleFromHeading({ title: "", body: "# Groceries\n\n- [ ] milk" }), { title: "Groceries", body: "- [ ] milk" });
});

test("an H1 further down becomes the title and stays in the words", () => {
	const body = "Some thoughts.\n\n# Big idea\n\nMore.";
	assert.deepEqual(titleFromHeading({ title: "", body }), { title: "Big idea", body });
});

test("a title already given wins", () => {
	assert.deepEqual(titleFromHeading({ title: "Mine", body: "# Theirs\n\nx" }), { title: "Mine", body: "# Theirs\n\nx" });
});

test("no H1, no title: the first line only stands in where a name shows", () => {
	assert.deepEqual(titleFromHeading({ title: "", body: "## Smaller\n\nwords" }), { title: "", body: "## Smaller\n\nwords" });
});

test("a heading inside code is not a heading", () => {
	assert.equal(firstHeading("```\n# comment\n```\n\nplain"), null);
});

test("a note of only a heading keeps its words", () => {
	assert.deepEqual(titleFromHeading({ title: "", body: "# Alone" }), { title: "Alone", body: "# Alone" });
});
