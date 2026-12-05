// A note the person wrote keeps the summary its Send to AI brought (or one
// they wrote over it), and the search finds the note by it. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeNotes } from "../src/models/note-schema.js";
import { notesMatching } from "../src/models/search.js";

const note = (extra = {}) => ({ id: "n1", title: "Plans", body: "Pack the tent, call the ranger, buy fuel.", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", dayKey: "2026-12-01", tags: [], ...extra });

test("a note keeps its summary and whether it was written by hand", () => {
	const [n] = normalizeNotes([note({ summary: "  A camping checklist.  ", summaryByHand: true })]);
	assert.equal(n.summary, "A camping checklist.");
	assert.equal(n.summaryByHand, true);
});

test("an empty summary is dropped, and so is its by-hand mark", () => {
	const [n] = normalizeNotes([note({ summary: "  ", summaryByHand: true })]);
	assert.equal(n.summary, undefined);
	assert.equal(n.summaryByHand, undefined);
});

test("a link card keeps its summary in its article, not on the note", () => {
	const [n] = normalizeNotes([note({ summary: "stray", article: { type: "article", url: "https://example.com/a", title: "A", summary: "The real one" } })]);
	assert.equal(n.summary, undefined);
});

test("the search finds a note by its summary", () => {
	assert.equal(notesMatching([note({ summary: "A camping checklist." })], "camping").length, 1);
});
