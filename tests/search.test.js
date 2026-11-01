import assert from "node:assert/strict";
import { test } from "node:test";
import { editDistance, lastSearchWasClose, searchNotes } from "../src/models/search.js";

const at = "2026-01-01T00:00:00.000Z";
const note = (id, body, extra = {}) => ({ id, body, title: "", createdAt: at, updatedAt: at, dayKey: "2026-01-01", ...extra });
const notes = [note("a", "My grandmother's apple pie recipe"), note("b", "Trip to the mountains", { comments: [{ id: "c", quote: "Trip", text: "lovely", createdAt: at }] }), note("c", "Groceries: milk, eggs")];
const ids = (list) => list.map((n) => n.id);

test("each word is found on its own", () => {
	assert.deepEqual(ids(searchNotes(notes, "pie apple")), ["a"]);
	assert.equal(lastSearchWasClose(), false);
});

test("a spelling slip still finds the note", () => {
	assert.deepEqual(ids(searchNotes(notes, "recipie")), ["a"]);
	assert.equal(lastSearchWasClose(), true);
	assert.deepEqual(ids(searchNotes(notes, "montains")), ["b"]);
});

test("short words must match exactly", () => {
	assert.deepEqual(ids(searchNotes(notes, "pye")), []);
});

test("has: finds cards with comments", () => {
	assert.deepEqual(ids(searchNotes(notes, "has:comment")), ["b"]);
});

test("edit distance counts swaps as one", () => {
	assert.equal(editDistance("recieve", "receive"), 1);
	assert.equal(editDistance("cat", "dog", 2), 3);
});
