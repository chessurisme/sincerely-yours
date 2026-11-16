import { test } from "node:test";
import assert from "node:assert/strict";
import { copyItem, pasteSource } from "../src/models/copied.js";

const notes = [{ id: "n1" }];
const boxes = [{ id: "b1" }];

test("nothing copied: nothing to paste", () => {
	assert.equal(pasteSource({ item: null, notes, boxes }), null);
});

test("a copied card or box is offered while it still exists", () => {
	assert.deepEqual(pasteSource({ item: { kind: "card", id: "n1", at: 1 }, notes, boxes }), { kind: "card", id: "n1" });
	assert.deepEqual(pasteSource({ item: { kind: "box", id: "b1", at: 1 }, notes, boxes }), { kind: "box", id: "b1" });
	assert.equal(pasteSource({ item: { kind: "card", id: "gone", at: 1 }, notes, boxes }), null);
});

test("the newer of the canvas's own copy and the card wins", () => {
	const item = { kind: "card", id: "n1", at: 10 };
	assert.deepEqual(pasteSource({ clip: { at: 5 }, item, notes, boxes }), { kind: "card", id: "n1" });
	assert.deepEqual(pasteSource({ clip: { at: 20 }, item, notes, boxes }), { kind: "elements" });
	assert.deepEqual(pasteSource({ clip: { at: 5 }, item: { kind: "card", id: "gone", at: 10 }, notes, boxes }), { kind: "elements" });
});

test("copyItem remembers the last one", () => {
	copyItem("box", "b1", "Box");
	assert.deepEqual(pasteSource({ notes, boxes }), { kind: "box", id: "b1" });
});
