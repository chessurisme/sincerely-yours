// The search in one Index: only its own cards, narrowed by kind and tag.
import assert from "node:assert/strict";
import { test } from "node:test";
import { makeIndex } from "../src/models/index-rules.js";
import { asCardsQuery, cardsInside, isFiltering, searchInside } from "../src/models/index-search.js";
import { readCardsFrom } from "../src/models/private-cards.js";

const at = "2026-12-01T00:00:00.000Z";
const card = (id, title, tags = [], more = {}) => ({ id, title, body: `${title}.`, tags, createdAt: at, updatedAt: at, dayKey: "2026-12-01", ...more });
const link = (id, title, tags) => card(id, title, tags, { article: { kind: "article", type: "article", source: "Example", title, url: `https://example.com/${id}` } });
const notes = [
	card("aaaaaaaa-1", "Lisbon food", ["travel", "Road Trips"]),
	link("bbbbbbbb-1", "Lisbon guide", ["travel"]),
	card("cccccccc-1", "Kyoto food", ["travel"]),
	card("dddddddd-1", "Lisbon food diary, on no Index", ["travel"]),
	card("eeeeeeee-1", "Lisbon tiles", [], { parentId: "aaaaaaaa-1", childOrder: 1 }),
	card("ffffffff-1", "Lisbon secret", ["private"]),
];
readCardsFrom(() => notes);
const europe = makeIndex({ id: "europe", name: "Europe", noteIds: ["bbbbbbbb-1"], now: at });
const trips = { ...makeIndex({ id: "trips", name: "Trips", noteIds: ["aaaaaaaa-1", "cccccccc-1", "ffffffff-1", "gone"], indexIds: ["europe"], now: at }), sort: { by: "manual", dir: "asc" } };
const inside = cardsInside(trips, notes, new Map([[trips.id, trips], [europe.id, europe]]));
const ids = (f) => searchInside(inside, f, notes).found.map((e) => e.note.id[0]).sort().join("");

test("it looks through the Index's cards, its sections' and the notes on them, each once", () => {
	assert.equal(inside.map((e) => e.note.id[0]).sort().join(""), "abcef");
	assert.equal(inside.find((e) => e.note.id === "bbbbbbbb-1").owner.id, "europe");
	// The Index doesn't point to a note on a card, so it can't be taken off it.
	assert.equal(inside.find((e) => e.note.id === "eeeeeeee-1").owner, null);
	// A note follows its card.
	assert.equal(inside.findIndex((e) => e.note.id === "eeeeeeee-1"), inside.findIndex((e) => e.note.id === "aaaaaaaa-1") + 1);
});

test("words find only cards in this Index, by the Cards search's rules", () => {
	assert.equal(ids({ text: "lisbon" }), "abe");
	assert.equal(ids({ text: "food lisbon" }), "a");
	assert.equal(ids({ text: "type:article" }), "b");
	assert.equal(ids({ text: "#travel -kyoto" }), "ab");
	assert.equal(ids({ text: "diary" }), "");
	// A slip of the finger is forgiven here too.
	assert.equal(ids({ text: "lisbom" }), "abe");
});

test("an ID finds its card however it was copied", () => {
	for (const text of ["cccccccc", "#cccccccc", "[[cccccccc]]"]) assert.equal(ids({ text }), "c", text);
	assert.equal(ids({ text: "#dddddddd" }), "");
	assert.equal(ids({ text: "#ffffffff" }), "");
});

test("private cards stay out until the search asks for them", () => {
	assert.equal(ids({ text: "secret" }), "");
	assert.equal(ids({ text: "secret is:private" }), "f");
	const { tags } = searchInside(inside, {}, notes);
	assert.ok(!tags.some((t) => t.key === "private"));
});

test("kinds and tags narrow it, and each says how many cards it leaves", () => {
	assert.equal(ids({ text: "lisbon", type: "article" }), "b");
	assert.equal(ids({ type: "note", tags: ["travel"] }), "ac");
	assert.equal(ids({ tags: ["travel", "road-trips"] }), "a");
	const all = searchInside(inside, {}, notes);
	assert.deepEqual(all.types, [{ key: "note", n: 3 }, { key: "article", n: 1 }]);
	assert.deepEqual(all.tags, [{ key: "travel", n: 3 }, { key: "road-trips", n: 1 }]);
	// A picked kind still offers the other kinds; a picked chip stays even with nothing left.
	const one = searchInside(inside, { text: "kyoto", type: "article", tags: ["road-trips"] }, notes);
	assert.equal(one.found.length, 0);
	assert.deepEqual(one.types, [{ key: "article", n: 0 }]);
	assert.deepEqual(one.tags, [{ key: "road-trips", n: 0 }]);
});

test("the same search is written for the Cards box", () => {
	assert.equal(asCardsQuery({ text: " lisbon ", type: "article", tags: ["travel"] }), "type:article #travel lisbon");
	assert.equal(isFiltering({ text: "  ", type: "", tags: [] }), false);
});
