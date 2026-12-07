import assert from "node:assert/strict";
import { test } from "node:test";
import { makeIndex, normalizeIndexes, shelvesToIndexes } from "../src/models/index-rules.js";

const at = "2026-12-01T00:00:00.000Z";
const now = "2026-12-07T00:00:00.000Z";
const card = (id, tags) => ({ id, title: id, body: id, createdAt: at, updatedAt: at, dayKey: "2026-12-01", ...(tags ? { tags } : {}) });
const notes = [card("a"), card("b"), card("c", ["travel"]), card("d", ["travel"])];
const box = (id, name, cards = [], extra = {}) => ({ id, name, cards, createdAt: at, updatedAt: at, ...extra });
const noteIds = (x) => x.entries.filter((e) => e.kind === "note").map((e) => e.id);

test("each shelf becomes an Index with its cards, in the box's order, following the box", () => {
	const boxes = [box("b1", "Recipes", ["b", "a"]), box("b2", "Trips", ["c"], { tag: "travel" })];
	const { changed, made, joined } = shelvesToIndexes({ boxes, indexes: [], notes, now });
	assert.equal(made, 2);
	assert.equal(joined, 0);
	const recipes = changed.find((x) => x.name === "Recipes");
	assert.equal(recipes.id, "box-b1");
	assert.deepEqual(noteIds(recipes), ["b", "a"]);
	assert.deepEqual(recipes.about, { box: "b1" });
	assert.equal(recipes.follow, true);
	assert.deepEqual(recipes.from, ["b1"]);
	const trips = changed.find((x) => x.name === "Trips");
	// A smart box's tag brings its cards, and the Index follows the tag.
	assert.deepEqual(noteIds(trips), ["c", "d"]);
	assert.deepEqual(trips.about, { tag: "travel" });
	// It keeps through a backup.
	assert.deepEqual(normalizeIndexes(changed).find((x) => x.id === "box-b1").from, ["b1"]);
});

test("a shelf with an Index's name joins it, adding only what's missing", () => {
	const mine = makeIndex({ id: "i1", name: "recipes", noteIds: ["a"], now: at });
	const { changed, made, joined } = shelvesToIndexes({ boxes: [box("b1", "Recipes", ["a", "b"])], indexes: [mine], notes, now });
	assert.equal(made, 0);
	assert.equal(joined, 1);
	assert.equal(changed[0].id, "i1");
	assert.deepEqual(noteIds(changed[0]).sort(), ["a", "b"]);
	assert.deepEqual(changed[0].from, ["b1"]);
});

test("it happens once: a merged shelf is never merged again", () => {
	const first = shelvesToIndexes({ boxes: [box("b1", "Recipes", ["a"])], indexes: [], notes, now });
	const again = shelvesToIndexes({ boxes: [box("b1", "Recipes", ["a", "b"])], indexes: first.changed, notes, now });
	assert.deepEqual(again, { changed: [], made: 0, joined: 0 });
});

test("an Index keeps List or Masonry", () => {
	const [x] = normalizeIndexes([{ ...makeIndex({ id: "i", name: "X", now: at }), view: "masonry" }]);
	assert.equal(x.view, "masonry");
	const [y] = normalizeIndexes([{ ...makeIndex({ id: "j", name: "Y", now: at }), view: "grid" }]);
	assert.equal("view" in y, false);
});
