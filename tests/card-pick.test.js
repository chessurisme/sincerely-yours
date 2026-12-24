import assert from "node:assert/strict";
import { test } from "node:test";
import { pickMatches } from "../src/models/card-pick.js";
import { notesMatching } from "../src/models/search.js";

const at = "2026-12-24T06:00:00.000Z";
const note = { id: "46e3bfa2-0b1c-4d5e-8f90-123456789abc", title: "Beach Day", body: "Sand.", tags: ["Travel"], createdAt: at, updatedAt: at, dayKey: "2026-12-24" };

test("a card to pick is found by its ID, however it was copied", () => {
	for (const q of ["46e3bfa2", "46E3", " #46e3bfa2 ", "[[46e3bfa2]]", note.id]) assert.ok(pickMatches(note, q), q);
	for (const q of ["bfa2", "46e3bfa3", "#", "[[]]", "-"]) assert.ok(!pickMatches(note, q), q);
});

test("and by its name or a tag; nothing typed shows every card", () => {
	for (const q of ["", "  ", "beach", "travel", "#trav"]) assert.ok(pickMatches(note, q), q);
	assert.ok(!pickMatches(note, "mountain"));
});

test("the search behind Cards, the Search pop-up and Canvas finds an ID too", () => {
	assert.deepEqual(notesMatching([note, { ...note, id: "aaaaaaaa-1", title: "Other" }], "46e3bfa2").map((n) => n.id), [note.id]);
});
