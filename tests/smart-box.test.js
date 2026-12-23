// A smart box from before boxes became Indexes: cards with its tag are in it
// without being put there, and the Index it becomes takes them all.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boxNotes, normalizeBoxes } from "../src/models/shelf.js";
import { state } from "../src/models/state.js";

const at = "2026-01-01T00:00:00.000Z";
const note = (id, tags = []) => ({ id, title: id, body: "", tags, createdAt: at, updatedAt: at, dayKey: "2026-01-01" });

test("a box keeps its tag through a backup, cleaned", () => {
	const [b] = normalizeBoxes([{ id: "x", name: "Trips", cards: ["a"], createdAt: at, tag: "#Travel ", skip: ["c", "c", 4] }]);
	assert.equal(b.tag, "travel");
	assert.deepEqual(b.skip, ["c"]);
	// A plain box has neither.
	const [plain] = normalizeBoxes([{ id: "y", name: "Plain", cards: [], createdAt: at, skip: ["c"] }]);
	assert.equal("tag" in plain, false);
	assert.equal("skip" in plain, false);
});

test("cards with the tag are in the box, after the ones put there", () => {
	state.notes = [note("a"), note("b", ["travel"]), note("c", ["travel"]), note("d", ["food"])];
	state.boxes = normalizeBoxes([{ id: "x", name: "Trips", cards: ["a"], createdAt: at, tag: "travel", skip: ["c"] }]);
	const box = state.boxes[0];
	assert.deepEqual(boxNotes(box).map((n) => n.id), ["a", "b"]);
	state.notes = [];
	state.boxes = [];
});
