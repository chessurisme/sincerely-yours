import assert from "node:assert/strict";
import { test } from "node:test";
import { HAS_NOTES, IS_NOTE, SAME_CARD, canCopyInto, canMoveInto, childNumber, childPlace, childrenOf, copyIntoCard, hasChildren, intoCard, keepPlace, outOfCard, parentOf, reorderChildren, withoutChildren } from "../src/models/child-cards.js";
import { isPrivate, readCardsFrom, shownCards } from "../src/models/private-cards.js";
import { normalizeNotes } from "../src/models/note-schema.js";
import { applyOps, normalizeOp } from "../src/models/api-ops.js";
import { notesMatching, searchNotes } from "../src/models/search.js";

const at = (d) => `2026-01-${String(d).padStart(2, "0")}T00:00:00.000Z`;
const card = (id, body, extra = {}) => ({ id, title: "", body, createdAt: at(1), updatedAt: at(1), dayKey: "2026-01-01", ...extra });
const ids = (list) => list.map((n) => n.id);
const now = at(20);

// A trip card with two notes, a card of its own, and a note whose card is gone.
const trip = card("trip", "Trip to Hawaii", { title: "Trip to Hawaii" });
const beach = card("beach", "beach day", { parentId: "trip", childOrder: 2 });
const food = card("food", "poke places", { parentId: "trip", childOrder: 1 });
const alone = card("alone", "groceries");
const lost = card("lost", "left behind", { parentId: "gone" });
const notes = [trip, beach, food, alone, lost];

test("a card's notes come in their order, and each knows its card and number", () => {
	assert.deepEqual(ids(childrenOf(notes, "trip")), ["food", "beach"]);
	assert.equal(parentOf(notes, beach).id, "trip");
	assert.equal(childNumber(notes, beach), 2);
	assert.equal(childNumber(notes, alone), 0);
	assert.equal(hasChildren(notes, "trip"), true);
	assert.equal(childPlace("Trip to Hawaii", 1), "Trip to Hawaii - Card #1");
});

test("notes stay out of the cards; a note whose card is gone shows as its own card", () => {
	assert.deepEqual(ids(withoutChildren(notes)), ["trip", "alone", "lost"]);
	assert.equal(parentOf(notes, lost), null);
	// The cards with nothing typed leave notes on their card; a search finds them.
	assert.deepEqual(ids(searchNotes(notes, "")), ["trip", "alone", "lost"]);
	assert.deepEqual(ids(searchNotes(notes, "poke")), ["food"]);
	assert.deepEqual(ids(notesMatching(notes, "")), ["trip", "alone", "lost"]);
});

test("one level only: a card with notes can't go in, and a note can't hold notes", () => {
	assert.deepEqual(canMoveInto(notes, "alone", "trip"), { ok: true });
	assert.deepEqual(canMoveInto(notes, "trip", "alone"), { ok: false, why: HAS_NOTES });
	assert.equal(HAS_NOTES, "This card has notes. Move them out first.");
	assert.deepEqual(canMoveInto(notes, "alone", "food"), { ok: false, why: IS_NOTE });
	assert.deepEqual(canMoveInto(notes, "alone", "alone"), { ok: false, why: SAME_CARD });
	assert.equal(canMoveInto(notes, "alone", "nowhere").ok, false);
	// A copy leaves its own notes behind, so even a card with notes can be copied in.
	assert.equal(canCopyInto(notes, "alone").ok, true);
	assert.equal(canCopyInto(notes, "food").ok, false);
});

test("moving in goes to the end; taking out and copying in", () => {
	const moved = intoCard(notes, alone, "trip", now);
	assert.equal(moved.parentId, "trip");
	assert.equal(moved.childOrder, 3);
	assert.equal(moved.updatedAt, now);
	const out = outOfCard(beach, now);
	assert.equal("parentId" in out, false);
	assert.equal("childOrder" in out, false);
	const copy = copyIntoCard(notes, { ...alone, pinnedAt: at(2), versions: [] }, "trip", "copy1", now);
	assert.equal(copy.id, "copy1");
	assert.equal(copy.parentId, "trip");
	assert.equal(copy.body, "groceries");
	assert.equal("pinnedAt" in copy, false);
	assert.equal("versions" in copy, false);
});

test("dragging a note to a new place numbers them again, and only what moved changes", () => {
	const changed = reorderChildren(notes, "trip", "beach", 0, now);
	assert.deepEqual(changed.map((c) => [c.id, c.childOrder]), [["beach", 1], ["food", 2]]);
	assert.deepEqual(reorderChildren(notes, "trip", "food", 0, now), []);
	assert.deepEqual(reorderChildren(notes, "trip", "nope", 0, now), []);
});

test("a note is private when its card is", () => {
	const secret = card("secret", "diary", { tags: ["private"] });
	const page = card("page", "a page", { parentId: "secret" });
	const list = [secret, page, alone];
	readCardsFrom(() => list);
	try {
		assert.equal(isPrivate(page), true);
		assert.equal(isPrivate(alone), false);
		assert.deepEqual(ids(shownCards(list)), ["alone"]);
		// Even a search that finds it leaves it out, unless the search asks for private cards.
		assert.deepEqual(ids(searchNotes(list, "page")), []);
		assert.deepEqual(ids(searchNotes(list, "page is:private")), ["page"]);
	} finally {
		readCardsFrom(() => null);
	}
});

test("parentId and childOrder are kept through a backup", () => {
	const [kept] = normalizeNotes([{ ...beach }]);
	assert.equal(kept.parentId, "trip");
	assert.equal(kept.childOrder, 2);
	const [self] = normalizeNotes([card("x", "x", { parentId: "x", childOrder: 1 })]);
	assert.equal("parentId" in self, false);
});

test("the API's ops follow the same rules", () => {
	const op = (n, type, rest) => ({ id: `op${n}`, at: at(n + 1), by: "k", type, ...rest });
	const mind = { notes, boxes: [], trash: [], deleted: {} };
	const out = applyOps(mind, [
		op(1, "create", { note: { id: "new", title: "", body: "snorkel", tags: [], parentId: "trip" } }),
		op(2, "create", { note: { id: "deep", title: "", body: "too deep", tags: [], parentId: "food" } }),
		op(3, "move", { noteId: "alone", parentId: "trip" }),
		op(4, "move", { noteId: "trip", parentId: "alone" }),
		op(5, "move", { noteId: "beach", parentId: "" }),
	]);
	const by = new Map(out.notes.map((n) => [n.id, n]));
	assert.equal(by.get("new").parentId, "trip");
	assert.equal(by.get("deep").parentId, undefined, "a note can't hold notes: made as its own card");
	assert.equal(by.get("alone").parentId, "trip");
	assert.equal(by.get("trip").parentId, undefined, "a card with notes can't go inside another");
	assert.equal(by.get("beach").parentId, undefined);
	assert.equal(normalizeOp(op(6, "move", { noteId: "a", parentId: "bad id!" })), null);
	// Deleting a card leaves its notes as cards of their own.
	const gone = applyOps(mind, [op(7, "delete", { noteId: "trip" })]);
	assert.equal(gone.notes.find((n) => n.id === "food").parentId, undefined);
});

test("a note stays on its card when a copy that never saw the move is newer", () => {
	// Moved onto the trip card on the computer; then the phone, which never saw that, added a tag.
	const moved = intoCard(notes, alone, "trip", at(10));
	const phone = { ...alone, tags: ["food"], updatedAt: at(12) };
	const kept = keepPlace(phone, moved);
	assert.equal(kept.parentId, "trip");
	assert.equal(kept.childOrder, moved.childOrder);
	assert.equal(kept.placedAt, at(10));
	assert.deepEqual(kept.tags, ["food"], "the newer copy's own change stays");
	assert.ok(kept.updatedAt > phone.updatedAt, "newer than both, so it goes back up");
	assert.deepEqual(keepPlace(kept, moved), kept, "doing it again changes nothing");
	assert.equal(keepPlace(moved, phone), moved, "the copy that holds the move keeps it");
});

test("a note saved before placedAt existed stays on its card too", () => {
	const old = card("old", "a note from before", { parentId: "trip", childOrder: 3, updatedAt: at(5) });
	const stale = card("old", "a note from before", { updatedAt: at(9), tags: ["x"] });
	assert.equal(keepPlace(stale, old).parentId, "trip");
});

test("taking a card out, or moving it on, still wins when it came last", () => {
	const inTrip = intoCard(notes, alone, "trip", at(10));
	const out = outOfCard(inTrip, at(11));
	const edited = { ...inTrip, body: "edited", updatedAt: at(12) };
	const kept = keepPlace(edited, out);
	assert.equal(kept.parentId, undefined, "taken out stays out");
	assert.equal(kept.body, "edited");
	const other = card("other", "another card");
	const moved = intoCard([...notes, other], inTrip, "other", at(13));
	assert.equal(keepPlace({ ...inTrip, updatedAt: at(14) }, moved).parentId, "other");
});

test("placedAt is kept in the backup and set by every move", () => {
	assert.equal(normalizeNotes([intoCard(notes, alone, "trip", now)])[0].placedAt, now);
	assert.equal(outOfCard(beach, now).placedAt, now);
	assert.equal(copyIntoCard(notes, alone, "trip", "c2", now).placedAt, now);
	assert.ok(reorderChildren(notes, "trip", "beach", 0, now).every((c) => c.placedAt === now));
	const { notes: made } = applyOps({ notes: [trip], boxes: [], trash: [], deleted: {} }, [normalizeOp({ id: "op-a", at: now, type: "create", note: { id: "made1", title: "", body: "on the trip", parentId: "trip" } })]);
	assert.equal(made.find((n) => n.id === "made1").placedAt, now);
});
