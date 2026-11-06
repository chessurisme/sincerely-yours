// The safety net for what people write on a card (models/note-guard.js):
// a sync or import never drops pages unless they were deleted on purpose, and
// an earlier copy comes back without replacing anything. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FIRST_PAGE, notePages, withoutPage, withPageBody } from "../src/models/annotation-pages.js";
import { combineNotes } from "../src/models/note-combine.js";
import { keepWriting, lostWriting, withCopyBack } from "../src/models/note-guard.js";
import { normalizeNotes } from "../src/models/note-schema.js";

const at = (d) => `2026-01-${String(d).padStart(2, "0")}T00:00:00.000Z`;
const page = (id, body, d) => ({ id, body, createdAt: at(d), updatedAt: at(d) });
const note = (extra) => ({ id: "n1", title: "t", body: "b", createdAt: at(1), updatedAt: at(1), dayKey: "2026-01-01", ...extra });
const ids = (n) => notePages(n).map((p) => p.id);

test("a newer copy without the pages keeps them, and goes up to repair Drive", () => {
	const mine = note({ annotation: "one", annotationPages: [page("p2", "two", 2), page("p3", "three", 3)], updatedAt: at(3) });
	const theirs = note({ annotation: "one", updatedAt: at(5) }); // e.g. an older device that never had them
	const out = keepWriting(theirs, mine);
	assert.deepEqual(ids(out), [FIRST_PAGE, "p2", "p3"]);
	assert.ok(out.updatedAt > theirs.updatedAt, "newer than both, so it's uploaded");
});

test("pages deleted on purpose stay deleted, on either side", () => {
	const before = note({ annotationPages: [page("p2", "two", 2)], updatedAt: at(2) });
	const deleted = { ...withoutPage(before, "p2", at(4)), updatedAt: at(4) };
	assert.deepEqual(ids(keepWriting(deleted, before)), [FIRST_PAGE]);
	assert.deepEqual(ids(keepWriting(before, deleted)), [FIRST_PAGE]);
});

test("a first page emptied without the mark keeps its text; one cleared by hand stays clear", () => {
	const mine = note({ annotation: "my notes", updatedAt: at(2) });
	assert.equal(keepWriting(note({ updatedAt: at(5) }), mine).annotation, "my notes");
	const cleared = { ...withPageBody(mine, FIRST_PAGE, "", at(6)), updatedAt: at(6) };
	assert.equal(keepWriting(cleared, mine).annotation, undefined);
});

test("keeping writing twice changes nothing more", () => {
	const mine = note({ annotationPages: [page("p2", "two", 2)], updatedAt: at(2) });
	const once = keepWriting(note({ updatedAt: at(5) }), mine);
	assert.equal(keepWriting(once, mine), once);
});

test("merging both copies, then guarding, keeps every page", () => {
	const a = note({ annotationPages: [page("p2", "two", 2)], updatedAt: at(3) });
	const b = note({ annotationPages: [page("p3", "three", 3)], updatedAt: at(4) });
	assert.deepEqual(ids(keepWriting(combineNotes(a, b), a)), [FIRST_PAGE, "p2", "p3"]);
});

test("a save that removes writing without a mark is caught", () => {
	const before = note({ annotation: "one", annotationPages: [page("p2", "two", 2), page("p3", "", 3)] });
	assert.deepEqual(lostWriting(before, note({ annotation: "one" })), { pages: ["p2"], firstPage: false, any: true });
	assert.equal(lostWriting(before, withoutPage(before, "p2")).any, false, "deleted on purpose");
	assert.equal(lostWriting(note({ annotation: "one" }), note({})).firstPage, true);
});

test("an earlier copy comes back without replacing anything", () => {
	const now = note({ annotation: "rewritten", annotationPages: [page("p2", "two, edited", 2)] });
	const copy = { annotation: "first draft", pages: [{ id: "p2", body: "two" }, { id: "p3", body: "three" }] };
	let k = 0;
	const { note: back, added } = withCopyBack(now, copy, at(9), () => `new${++k}`);
	assert.equal(added, 3);
	assert.equal(back.annotation, "rewritten");
	assert.deepEqual(back.annotationPages.map((p) => p.body), ["two, edited", "first draft", "two", "three"]);
	assert.equal(withCopyBack(back, copy, at(10), () => "x").added, 0, "already all there");
});

test("bringing a deleted page back takes away its deleted mark", () => {
	const gone = withoutPage(note({ annotationPages: [page("p2", "two", 2)] }), "p2", at(3));
	const { note: back } = withCopyBack(gone, { annotation: "", pages: [{ id: "p2", body: "two" }] }, at(4), () => "x");
	assert.deepEqual(ids(back), [FIRST_PAGE, "p2"]);
	assert.equal(back.pagesDeleted, undefined);
});

test("the marks survive a round trip through Drive", () => {
	const n = { ...withoutPage(note({ annotation: "a", annotationPages: [page("p2", "two", 2)] }), "p2", at(3)), annotationClearedAt: at(4) };
	const [back] = normalizeNotes([JSON.parse(JSON.stringify(n))]);
	assert.deepEqual(back.pagesDeleted, { p2: at(3) });
	assert.equal(back.annotationClearedAt, at(4));
});
