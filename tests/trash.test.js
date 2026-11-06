import { test } from "node:test";
import assert from "node:assert/strict";
import { daysLeft, mergeTrash, sameTrash, TRASH_DAYS } from "../src/models/trash.js";

const note = (id) => ({ id, title: "", body: "x", createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z" });
const T1 = "2026-11-01T00:00:00.000Z";
const T2 = "2026-11-02T00:00:00.000Z";

test("a card trashed on another device shows up in this trash", () => {
	const out = mergeTrash([], [{ trashedAt: T1, note: note("a") }], { a: T1 }, new Set());
	assert.deepEqual(out.map((e) => e.note.id), ["a"]);
});

test("deleted forever elsewhere (a newer tombstone) drops it", () => {
	const out = mergeTrash([{ trashedAt: T1, note: note("a") }], [], { a: T2 }, new Set());
	assert.equal(out.length, 0);
});

test("restored elsewhere (the note is alive) drops it", () => {
	const out = mergeTrash([], [{ trashedAt: T1, note: note("a") }], { a: T1 }, new Set(["a"]));
	assert.equal(out.length, 0);
});

test("the later trashing wins and lists compare by id and time", () => {
	const out = mergeTrash([{ trashedAt: T1, note: note("a") }], [{ trashedAt: T2, note: note("a") }], { a: T2 }, new Set());
	assert.equal(out[0].trashedAt, T2);
	assert.ok(sameTrash(out, [{ trashedAt: T2, note: note("a") }]));
	assert.ok(!sameTrash(out, [{ trashedAt: T1, note: note("a") }]));
});

test("days left counts down to zero", () => {
	const at = Date.parse(T1);
	assert.equal(daysLeft({ trashedAt: T1 }, at), TRASH_DAYS);
	assert.equal(daysLeft({ trashedAt: T1 }, at + 29.5 * 864e5), 1);
	assert.equal(daysLeft({ trashedAt: T1 }, at + 31 * 864e5), 0);
});
