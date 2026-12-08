// Round 4 of Indexes: the Smart Indexer reads a tag or a pattern over tags,
// a count reaches every nested card, a deleted shelf Index stays deleted, and
// a pinned section sits at the top of its Index.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cardsUnder, fitsAbout, makeIndex, readAbout, shelvesToIndexes, tagPattern, treeEntries } from "../src/models/index-rules.js";

const at = "2026-12-01T00:00:00.000Z";
const now = "2026-12-08T00:00:00.000Z";
const card = (id, tags = []) => ({ id, title: id, body: id, tags, createdAt: at, updatedAt: at, dayKey: "2026-12-01" });

test("a plain word follows that tag; anything else is read as a pattern", () => {
	assert.deepEqual(readAbout("#travel"), { about: { tag: "travel" } });
	assert.deepEqual(readAbout("^trip-|vacation"), { about: { pattern: "^trip-|vacation" } });
	assert.ok(readAbout("(oops").error);
	assert.ok(readAbout("").error);
	assert.ok(tagPattern("/Trip/").test("trip-japan"));
});

test("a pattern matches tags, case aside, but never the private tags", () => {
	const about = { pattern: "^trip-|vacation" };
	assert.equal(fitsAbout(about, card("a", ["Trip-Japan"])), true);
	assert.equal(fitsAbout(about, card("b", ["summer-vacation"])), true);
	assert.equal(fitsAbout(about, card("c", ["food"])), false);
	assert.equal(fitsAbout({ pattern: "priv" }, card("d", ["private"])), false);
});

test("an Index counts every card it reaches, in nested sections too, each once", () => {
	const inner = makeIndex({ id: "in", name: "Inner", noteIds: ["b", "c"], now });
	const outer = makeIndex({ id: "out", name: "Outer", noteIds: ["a", "b"], indexIds: ["in"], now });
	assert.equal(cardsUnder([outer, inner], "out", new Set(["a", "b", "c"])).size, 3);
	// A card that is gone isn't counted.
	assert.equal(cardsUnder([outer, inner], "out", new Set(["a", "b"])).size, 2);
});

test("a deleted shelf Index is not made again from its box", () => {
	const box = { id: "b1", name: "Recipes", cards: ["a"], createdAt: at, updatedAt: at };
	const { changed } = shelvesToIndexes({ boxes: [box], indexes: [], notes: [card("a")], now, deleted: { "box-b1": now } });
	assert.equal(changed.length, 0);
});

test("a pinned section leads its Index, in any sort", () => {
	const a = makeIndex({ id: "a", name: "A", now });
	const b = { ...makeIndex({ id: "b", name: "B", now }), pinnedAt: now };
	const top = { ...makeIndex({ id: "top", name: "Top", noteIds: ["n"], indexIds: ["a", "b"], now }), sort: { by: "manual", dir: "asc" } };
	const notes = new Map([["n", card("n")]]);
	const indexes = new Map([a, b, top].map((x) => [x.id, x]));
	assert.equal(treeEntries(top, notes, indexes)[0].id, "b");
	assert.equal(treeEntries({ ...top, sort: { by: "added", dir: "desc" } }, notes, indexes)[0].id, "b");
});
