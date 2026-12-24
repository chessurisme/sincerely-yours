// Indexes: lists that point to cards. Suggested only, made only on a yes,
// kept up by the Smart Indexer only once approved, and corrected by hand.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	addEntry,
	depthUnder,
	indexesWith,
	makeIndex,
	moveEntry,
	normalizeIndexes,
	orderedEntries,
	removeEntry,
	smartIndex,
	suggestIndexes,
	togglePinned,
	setSort,
	sortOf,
	cleanSort,
	sortIndexes,
	tooDeep,
	wouldLoop,
} from "../src/models/index-rules.js";
import { mergeIndexLists } from "../src/models/index-merge.js";

const day = (d) => `2026-01-${String(d).padStart(2, "0")}T00:00:00.000Z`;
const note = (id, tags = [], d = 1) => ({ id, title: id, body: "", tags, createdAt: day(d), updatedAt: day(d), dayKey: "2026-01-01" });
const many = (n, tags, from = 1) => Array.from({ length: n }, (_, i) => note(`n${from + i}`, tags, from + i));
// An Index the person made by hand, holding card n1: suggestions follow its lead.
const mine = [makeIndex({ id: "mine", name: "Mine", noteIds: ["n1"], now: day(20) })];

test("nothing is suggested before the first Index, nor a topic that shares no card with one", () => {
	const notes = many(8, ["travel"]);
	assert.deepEqual(suggestIndexes({ notes }), []);
	assert.deepEqual(suggestIndexes({ notes, indexes: [makeIndex({ id: "e", name: "Empty", now: day(20) })] }), []);
	assert.deepEqual(suggestIndexes({ notes, indexes: [makeIndex({ id: "o", name: "Other", noteIds: ["elsewhere"], now: day(20) })] }), []);
	assert.equal(suggestIndexes({ notes, indexes: mine }).length, 1);
});

test("a tag on 8 cards is suggested, 7 is not, and nothing is made", () => {
	const seven = many(7, ["travel"]);
	assert.deepEqual(suggestIndexes({ notes: seven, indexes: mine }), []);
	const eight = many(8, ["travel"]);
	const [s] = suggestIndexes({ notes: eight, indexes: mine });
	assert.equal(s.key, "tag:travel");
	assert.equal(s.name, "Travel");
	assert.equal(s.noteIds.length, 8);
	// Newest card first.
	assert.equal(s.noteIds[0], "n8");
});

test("private cards and private tags never count toward a suggestion", () => {
	const notes = [...many(7, ["travel"]), note("p", ["travel", "private"])];
	assert.deepEqual(suggestIndexes({ notes, indexes: mine }), []);
	assert.deepEqual(suggestIndexes({ notes: many(9, ["nsfw"]), indexes: mine }), []);
});

test("a dismissed or already made topic is not suggested again", () => {
	const notes = many(8, ["travel"]);
	assert.deepEqual(suggestIndexes({ notes, indexes: mine, dismissed: { "tag:travel": day(1) } }), []);
	const made = makeIndex({ id: "x", name: "Trips", about: { tag: "travel" }, noteIds: ["n1"], now: day(9) });
	assert.deepEqual(suggestIndexes({ notes, indexes: [made] }), []);
});

test("a topic an Index already covers is not suggested: its name spelled another way, a section, or most of its cards", () => {
	const notes = many(10, ["case-study"]);
	const section = makeIndex({ id: "s", name: "Case Study", now: day(9) });
	const top = makeIndex({ id: "t", name: "Work", noteIds: ["n1"], indexIds: ["s"], now: day(9) });
	assert.deepEqual(suggestIndexes({ notes, indexes: [top, section] }), []);
	// Under another name, but its section lists 7 of the 10 cards.
	const covers = { ...section, name: "Research", entries: makeIndex({ id: "s", name: "s", noteIds: notes.slice(0, 7).map((n) => n.id), now: day(9) }).entries };
	assert.deepEqual(suggestIndexes({ notes, indexes: [top, covers] }), []);
	assert.equal(suggestIndexes({ notes, indexes: [top, { ...covers, entries: covers.entries.slice(0, 3) }] }).length, 1);
});

test("an Index holds ids only, and a card can be in many at once", () => {
	const a = makeIndex({ id: "a", name: "A", noteIds: ["n1", "n2"], now: day(5) });
	const b = makeIndex({ id: "b", name: "B", noteIds: ["n1"], now: day(5) });
	assert.deepEqual(a.entries.map((e) => [e.kind, e.id]), [["note", "n1"], ["note", "n2"]]);
	assert.ok(a.entries.every((e) => Object.keys(e).sort().join() === "addedAt,by,id,kind"));
	assert.deepEqual(indexesWith([a, b], "note", "n1").map((x) => x.id), ["a", "b"]);
	assert.deepEqual(indexesWith([a, b], "note", "n9"), []);
	// The order given is kept as "most recently added first".
	assert.deepEqual(orderedEntries(a).map((e) => e.id), ["n1", "n2"]);
});

test("the Smart Indexer adds only new cards, only to an approved Index that follows", () => {
	const old = many(8, ["travel"]);
	const index = makeIndex({ id: "x", name: "Travel", about: { tag: "travel" }, follow: true, noteIds: old.map((n) => n.id), now: day(10) });
	const later = note("new", ["travel"], 12);
	const before = note("before", ["travel"], 9);
	const other = note("other", ["food"], 12);
	const next = smartIndex(index, [later, before, other, ...old], [], day(13));
	assert.deepEqual(next.entries.filter((e) => e.by === "indexer").map((e) => e.id), ["new"]);
	// Not following, or never approved: untouched.
	const { follow: _f, ...still } = index;
	assert.equal(smartIndex(still, [later], [], day(13)), still);
	const { approvedAt: _a, ...unapproved } = index;
	assert.equal(smartIndex(unapproved, [later], [], day(13)), unapproved);
	// Nothing new: the same object, so nothing is saved.
	assert.equal(smartIndex(next, [later], [], day(14)), next);
});

test("taking a card out is one pointer gone, and the indexer leaves it out", () => {
	const index = makeIndex({ id: "x", name: "Travel", about: { tag: "travel" }, follow: true, noteIds: ["n1"], now: day(1) });
	const added = smartIndex(index, [note("n2", ["travel"], 3)], [], day(4));
	const out = removeEntry(added, "note", "n2", day(5));
	assert.deepEqual(out.entries.map((e) => e.id), ["n1"]);
	assert.deepEqual(out.skip, ["n2"]);
	assert.equal(smartIndex(out, [note("n2", ["travel"], 3)], [], day(6)), out);
	// Put back by hand, it is no longer skipped.
	const back = addEntry(out, "note", "n2", day(7));
	assert.equal("skip" in back, false);
	assert.equal(back.entries[0].id, "n2");
});

test("Indexes nest, never inside themselves, with a soft depth warning only", () => {
	const a = makeIndex({ id: "a", name: "A", indexIds: ["b"], now: day(1) });
	const b = makeIndex({ id: "b", name: "B", indexIds: ["c"], now: day(1) });
	const c = makeIndex({ id: "c", name: "C", now: day(1) });
	const all = [a, b, c];
	assert.equal(wouldLoop(all, "c", "a"), true);
	assert.equal(wouldLoop(all, "a", "a"), true);
	assert.equal(wouldLoop(all, "a", "c"), false);
	assert.equal(depthUnder(all, "a"), 2);
	const d = makeIndex({ id: "d", name: "D", now: day(1) });
	// a > b > c is three levels; d under c would be four: allowed, but past the soft cap.
	assert.equal(tooDeep([...all, d], "c", "d"), true);
	assert.equal(tooDeep([...all, d], "a", "d"), false);
	assert.equal(addEntry(c, "index", "c"), c);
	assert.equal(normalizeIndexes([{ ...a, entries: [{ kind: "index", id: "a" }] }])[0].entries.length, 0);
});

test("only an Index in My order can be reordered by hand", () => {
	const index = makeIndex({ id: "x", name: "X", noteIds: ["n1", "n2", "n3"], now: day(1) });
	assert.equal(moveEntry(index, 0, 2), index);
	const mine = setSort(index, { by: "manual" }, null, day(2));
	const moved = moveEntry(mine, 0, 2, day(3));
	assert.deepEqual(orderedEntries(moved).map((e) => e.id), ["n2", "n3", "n1"]);
	// Back to newest first, it goes by when things were added.
	assert.deepEqual(orderedEntries(setSort(moved, { by: "added" }, null, day(4))).map((e) => e.id), ["n1", "n2", "n3"]);
});

test("pinning puts an Index at the top and leaves its sort alone", () => {
	const a = makeIndex({ id: "a", name: "A", noteIds: ["n1", "n2"], now: day(1) });
	const b = makeIndex({ id: "b", name: "B", now: day(2) });
	const pinned = togglePinned(a, day(3));
	assert.deepEqual(sortIndexes([b, pinned]).map((x) => x.id), ["a", "b"]);
	assert.deepEqual(sortOf(pinned), { by: "added", dir: "desc" });
	assert.equal(moveEntry(pinned, 0, 1), pinned);
	// Saved and read back, a new pin is still not "my order".
	assert.deepEqual(normalizeIndexes([pinned])[0].sort, { by: "added", dir: "desc" });
	// An older pinned Index (pinning once meant "my order") keeps its hand-made order.
	const { sort: _s, ...old } = pinned;
	assert.deepEqual(normalizeIndexes([old])[0].sort, { by: "manual", dir: "asc" });
	assert.equal(togglePinned(pinned, day(4)).pinnedAt, undefined);
});

test("an Index sorts by name, change, kind or when added, either way", () => {
	const index = makeIndex({ id: "x", name: "X", now: day(1) });
	const withAll = ["b", "a", "c"].reduce((x, id, i) => addEntry(x, "note", id, day(2 + i)), index);
	const facts = {
		name: (e) => ({ a: "apple", b: "Banana", c: "cherry" })[e.id],
		modified: (e) => ({ a: day(9), b: day(7), c: day(8) })[e.id],
		type: (e) => ({ a: "Note", b: "Article", c: "Note" })[e.id],
	};
	const ids = (sort) => orderedEntries(setSort(withAll, sort, facts, day(10)), facts).map((e) => e.id);
	assert.deepEqual(ids({ by: "added" }), ["c", "a", "b"]);
	assert.deepEqual(ids({ by: "added", dir: "asc" }), ["b", "a", "c"]);
	assert.deepEqual(ids({ by: "name" }), ["a", "b", "c"]);
	assert.deepEqual(ids({ by: "name", dir: "desc" }), ["c", "b", "a"]);
	assert.deepEqual(ids({ by: "modified" }), ["a", "c", "b"]);
	assert.deepEqual(ids({ by: "type" }), ["b", "a", "c"]);
	// Turned to My order, it keeps the order it showed, then stays put.
	const byName = setSort(withAll, { by: "name" }, facts, day(10));
	assert.deepEqual(orderedEntries(setSort(byName, { by: "manual" }, facts, day(11))).map((e) => e.id), ["a", "b", "c"]);
	assert.equal(cleanSort({ by: "nope" }), null);
});

test("Indexes merge per Index, and a newer delete removes one", () => {
	const a = makeIndex({ id: "a", name: "A", now: day(1) });
	const a2 = { ...a, name: "A two", updatedAt: day(3) };
	const b = makeIndex({ id: "b", name: "B", now: day(2) });
	const r = mergeIndexLists([a, b], [a2], { b: day(5) });
	assert.deepEqual(r.list.map((x) => x.name), ["A two"]);
	assert.equal(r.changed, 2);
	assert.equal(r.stale, false);
	assert.equal(mergeIndexLists([a], [], {}).stale, true);
});

test("a backup's Indexes are cleaned: bad rows dropped, entries kept as pointers", () => {
	const list = normalizeIndexes([
		{ id: "a", name: "  Trips  ", createdAt: day(1), entries: [{ kind: "note", id: "n1", addedAt: day(2) }, { kind: "note", id: "n1" }, { kind: "box", id: "z" }], about: { tag: "#Travel" }, follow: true },
		{ id: "b", name: "", createdAt: day(1) },
		{ name: "No id", createdAt: day(1) },
	]);
	assert.equal(list.length, 1);
	assert.equal(list[0].name, "Trips");
	assert.deepEqual(list[0].about, { tag: "travel" });
	assert.equal(list[0].follow, true);
	assert.equal(list[0].approvedAt, day(1));
	assert.deepEqual(list[0].entries, [{ kind: "note", id: "n1", addedAt: day(2), by: "you" }]);
});

test("the tree starts at the Indexes nobody points to, and shows sections before cards", async () => {
	const { rootIndexes, treeEntries } = await import("../src/models/index-rules.js");
	const kyle = makeIndex({ id: "kyle", name: "Kyle", indexIds: ["spiritual", "wish"], now: day(3) });
	const spiritual = makeIndex({ id: "spiritual", name: "Spiritual", now: day(2) });
	const wish = { ...makeIndex({ id: "wish", name: "Wishlist", noteIds: ["n1"], now: day(2) }) };
	const shibani = makeIndex({ id: "shibani", name: "Shibani", now: day(4) });
	assert.deepEqual(rootIndexes([kyle, spiritual, wish, shibani]).map((x) => x.id), ["shibani", "kyle"]);
	// Two Indexes inside each other, with nothing above: one of them still shows.
	const a = makeIndex({ id: "a", name: "A", indexIds: ["b"], now: day(1) });
	const b = makeIndex({ id: "b", name: "B", now: day(2) });
	b.entries.push({ kind: "index", id: "a", addedAt: day(2), by: "you" });
	assert.deepEqual(rootIndexes([a, b]).map((x) => x.id), ["a"]);
	// Cards first by time, but sections lead.
	const mixed = addEntry(makeIndex({ id: "m", name: "M", indexIds: ["wish"], now: day(1) }), "note", "n1", day(5));
	const notes = new Map([["n1", note("n1")]]);
	const all = new Map([["wish", wish]]);
	assert.deepEqual(treeEntries(mixed, notes, all).map((e) => e.id), ["wish", "n1"]);
	// Turned to My order, nothing jumps: the sections still lead. Then it is exactly as placed by hand.
	const mine = setSort(mixed, { by: "manual" }, null, day(6));
	assert.deepEqual(treeEntries(mine, notes, all).map((e) => e.id), ["wish", "n1"]);
	assert.deepEqual(treeEntries(moveEntry(mine, 1, 0, day(7)), notes, all).map((e) => e.id), ["n1", "wish"]);
});

test("Masonry shows every card an Index reaches, once, in the Index's own sort", async () => {
	const { wallEntries } = await import("../src/models/index-rules.js");
	const entry = (kind, id, d) => ({ kind, id, addedAt: day(d), by: "me" });
	const top = { ...makeIndex({ id: "top", name: "Top", now: day(1) }), entries: [entry("note", "a", 3), entry("index", "sub", 1), entry("index", "none", 1)] };
	const sub = { ...makeIndex({ id: "sub", name: "Sub", now: day(1) }), entries: [entry("note", "b", 5), entry("note", "a", 2), entry("index", "deep", 1)] };
	// A loop back to the top is followed once, and a gone card is left out.
	const deep = { ...makeIndex({ id: "deep", name: "Deep", now: day(1) }), entries: [entry("note", "c", 4), entry("note", "gone", 6), entry("index", "top", 1)] };
	const none = makeIndex({ id: "none", name: "None", now: day(1) });
	const notes = new Map(["a", "b", "c"].map((id) => [id, { id }]));
	const byId = new Map([top, sub, deep, none].map((x) => [x.id, x]));
	const ids = (index) => wallEntries(index, notes, byId).map((e) => e.id);
	assert.deepEqual(ids({ ...top, sort: { by: "added", dir: "desc" } }), ["b", "c", "a"]);
	// My order reads as the page does: this Index's entries by hand, each section's cards where it sits.
	assert.deepEqual(ids({ ...top, sort: { by: "manual", dir: "asc" } }), ["a", "c", "b"]);
	const c = wallEntries(top, notes, byId).find((e) => e.id === "c");
	assert.equal(c.owner.id, "deep");
	assert.equal(c.path, "top/sub/deep");
	assert.deepEqual(ids(none), []);
});
