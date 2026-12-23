import { test } from "node:test";
import assert from "node:assert/strict";
import { copyItem, pasteSource } from "../src/models/copied.js";

const notes = [{ id: "n1" }];

test("nothing copied: nothing to paste", () => {
	assert.equal(pasteSource({ item: null, notes }), null);
});

test("a copied card is offered while it still exists", () => {
	assert.deepEqual(pasteSource({ item: { kind: "card", id: "n1", at: 1 }, notes }), { kind: "card", id: "n1" });
	assert.equal(pasteSource({ item: { kind: "box", id: "n1", at: 1 }, notes }), null);
	assert.equal(pasteSource({ item: { kind: "card", id: "gone", at: 1 }, notes }), null);
});

test("the newer of the canvas's own copy and the card wins", () => {
	const item = { kind: "card", id: "n1", at: 10 };
	assert.deepEqual(pasteSource({ clip: { at: 5 }, item, notes }), { kind: "card", id: "n1" });
	assert.deepEqual(pasteSource({ clip: { at: 20 }, item, notes }), { kind: "elements" });
	assert.deepEqual(pasteSource({ clip: { at: 5 }, item: { kind: "card", id: "gone", at: 10 }, notes }), { kind: "elements" });
});

test("copyItem remembers the last one", () => {
	copyItem("card", "n1", "Card");
	assert.deepEqual(pasteSource({ notes }), { kind: "card", id: "n1" });
});
