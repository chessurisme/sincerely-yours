// What Same Space says and finds: why a card is near, surprises, and lost cards.
import assert from "node:assert/strict";
import { test } from "node:test";
import { lostIds } from "../src/models/lost-cards.js";
import { notesMatching, searchNotes } from "../src/models/search.js";
import { setLists } from "../src/models/space-cache.js";
import { entry, NONE, quantize, surprisesOf } from "../src/models/space-score.js";
import { surpriseWords, whyWords } from "../src/models/space-why.js";
import { state } from "../src/models/state.js";

const note = (id, more = {}) => ({ id, title: id, body: "", createdAt: "2026-01-01T00:00:00.000Z", dayKey: "2026-01-01", tags: [], ...more });
const parts = (more = {}) => ["meaning", "look", "color", "tags", "box", "links", "time", "mood"].map((k) => more[k] ?? (["look", "color", "mood"].includes(k) ? NONE : 0));

test("why a card is near names the tag and the Index, never a private tag", () => {
	const a = note("a", { tags: ["private", "tea"] });
	const b = note("b", { tags: ["private", "tea"] });
	state.indexes = [{ id: "x", name: "Trips", entries: ["a", "b"].map((id) => ({ kind: "note", id })) }];
	assert.equal(whyWords(entry("b", parts({ tags: 1 })), a, b), "Both tagged tea");
	assert.equal(whyWords(entry("b", parts({ box: 0.6 })), a, b), "Both in Trips");
	assert.equal(whyWords(entry("b", parts({ meaning: 0.8, links: 1 })), a, b), "Linked · Similar ideas");
	assert.equal(whyWords(entry("b", parts({ meaning: 0.3 })), a, b), "Loosely related");
	assert.equal(whyWords(entry("b", parts({ tags: 1 })), note("a", { tags: ["private"] }), note("b", { tags: ["private"] })), "Shared tags");
});

test("a surprise is close in idea, far in time or of another kind, and joined by nothing else", () => {
	const t = quantize([1, 0.2]);
	const a = { id: "a", t, day: 1000, kind: "note", tags: ["tea"] };
	const cards = [
		a,
		{ id: "old", t, day: 100, kind: "note" },
		{ id: "song", t, day: 1000, kind: "music" },
		{ id: "same", t, day: 1000, kind: "note" },
		{ id: "tagged", t, day: 100, kind: "note", tags: ["tea"] },
		{ id: "unlike", t: quantize([-0.2, 1]), day: 100, kind: "music" },
		{ id: "gone", t, day: 100, kind: "note", gone: true },
	];
	assert.deepEqual(surprisesOf(a, cards, new Map()).map((e) => e.to), ["old", "song"]);
	assert.deepEqual(surprisesOf(a, cards, new Map(), { skip: ["old"] }).map((e) => e.to), ["song"]);
});

test("a surprise says how far apart, or that it is another kind", () => {
	const day = (dayKey) => note("x", { dayKey });
	assert.equal(surpriseWords(day("2026-01-01"), day("2024-01-01")), "Surprise · Similar idea, 2 years apart");
	assert.equal(surpriseWords(day("2026-01-01"), day("2025-05-01")), "Surprise · Similar idea, 8 months apart");
	assert.match(surpriseWords(day("2026-01-01"), day("2025-12-01")), /different kind/);
});

test("lost cards: placed, like nothing, and nothing leads to them", () => {
	const near = [{ to: "other", s: 60, parts: parts({ meaning: 0.9 }).map((p) => (p === NONE ? p : p * 100)) }];
	const ids = ["lostaaaa", "likedaaa", "listedaa", "linkeraa", "linkedaa", "pinnedaa", "unplaced", "hiddenaa", "holderaa", "childaaa"];
	state.notes = [...ids.map((id) => note(id)), ...Array.from({ length: 50 }, (_, i) => note(`filler${String(i).padStart(2, "0")}`))];
	const set = (id, more) => (state.notes = state.notes.map((n) => (n.id === id ? { ...n, ...more } : n)));
	set("linkeraa", { body: "see [[linkedaa]]" });
	set("pinnedaa", { pinnedAt: "2026-01-02T00:00:00.000Z" });
	set("hiddenaa", { tags: ["private"] });
	set("childaaa", { parentId: "holderaa" });
	state.indexes = [{ id: "x", name: "Trips", entries: [{ kind: "note", id: "listedaa" }] }];
	for (const n of state.notes) if (n.id !== "unplaced") setLists(n.id, { all: n.id === "likedaaa" || n.id.startsWith("filler") ? near : [] }, { v: 2 });
	assert.deepEqual([...lostIds()].sort(), ["hiddenaa", "lostaaaa"]);
	assert.deepEqual(notesMatching(state.notes, "is:lost").map((n) => n.id), ["lostaaaa"], "a private one waits for a search that asks for it");
	assert.deepEqual(searchNotes(state.notes, "is:lost").map((n) => n.id), ["lostaaaa"]);
	setLists("unplaced", { all: [] }, { v: 2 });
	assert.deepEqual(searchNotes(state.notes, "is:lost").map((n) => n.id), ["lostaaaa", "unplaced"], "found as soon as Same Space places it, with the same list of cards");
});
