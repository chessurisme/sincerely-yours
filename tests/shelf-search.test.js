import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { searchNotes } from "../src/models/search.js";
import { boxesMatching } from "../src/models/shelf.js";
import { state } from "../src/models/state.js";

const AT = "2026-01-01T00:00:00.000Z";
const note = (id, body, extra = {}) => ({ id, title: "", body, createdAt: AT, updatedAt: AT, dayKey: "2026-01-01", tags: [], ...extra });
const box = (id, name, cards) => ({ id, name, cards, createdAt: AT, updatedAt: AT });

function shelf() {
	state.notes = [note("a", "Grandma's lemon recipe"), note("b", "A walk by the river", { tags: ["walks"] }), note("c", "Meeting notes")];
	state.boxes = [box("k", "Kitchen", ["a"]), box("o", "Outside", ["b"]), box("w", "Work", ["c"])];
}

test("the Shelf finds a box's cards by the Cards search's rules", () => {
	shelf();
	for (const q of ["lemon", "#walks", "LEMON"]) {
		const cards = new Set(searchNotes(state.notes, q).map((n) => n.id));
		const boxes = boxesMatching(q).filter((r) => r.found).map((r) => r.box.id);
		assert.deepEqual(boxes, state.boxes.filter((b) => b.cards.some((id) => cards.has(id))).map((b) => b.id), q);
	}
});

test("a spelling slip is forgiven on the Shelf as on Cards", () => {
	shelf();
	assert.ok(searchNotes(state.notes, "recipie").length, "Cards forgives it");
	assert.deepEqual(boxesMatching("recipie").map((r) => r.box.id), ["k"]);
});

test("a box's own name still finds it", () => {
	shelf();
	assert.deepEqual(boxesMatching("kitch").map((r) => r.box.id), ["k"]);
});
