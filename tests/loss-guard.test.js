import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/models/db.js";
import { afterMarks, isBigLoss, keepLoss, lossOf } from "../src/models/merge-guard.js";
import { mergeRemote } from "../src/models/merge.js";
import { state } from "../src/models/state.js";

const OLD = "2026-01-01T00:00:00.000Z";
const note = (id, at = OLD) => ({ id, title: "", body: `Body ${id}`, createdAt: OLD, updatedAt: at, dayKey: "2026-01-01" });
const many = (n, prefix = "c") => Array.from({ length: n }, (_, i) => note(`${prefix}${i}`));
const marks = (notes, at) => Object.fromEntries(notes.map((n) => [n.id, at]));
const remoteOf = (over = {}) => ({ notes: [], boxes: [], deleted: {}, trash: [], settings: {}, ...over });

async function device(notes, trash = [], deleted = {}) {
	await db.wipe();
	await db.putNotes(notes);
	await db.setSetting("trash", trash);
	await db.setSetting("deleted", deleted);
	state.notes = await db.allNotes();
	state.trash = trash;
	state.deleted = deleted;
	state.boxes = [];
}

test("cards deleted for good elsewhere count as lost; ones that land in the Trash do not", () => {
	const notes = many(30);
	const now = new Date().toISOString();
	const deleted = marks(notes, now);
	const gone = lossOf({ notes, trash: [], deleted });
	assert.equal(gone.cards.length, 30);
	assert.ok(isBigLoss(gone));
	// Delete All Cards now moves them to the Trash: they still come along here.
	const trashed = lossOf({ notes, trash: [], deleted, remoteTrash: notes.map((n) => ({ trashedAt: now, note: n })) });
	assert.equal(trashed.cards.length, 0);
	// A card edited elsewhere after the delete is not lost.
	const edited = lossOf({ notes, trash: [], deleted, remoteNotes: [{ ...notes[0], updatedAt: "2999-01-01T00:00:00.000Z" }] });
	assert.equal(edited.cards.length, 29);
});

test("Trash emptied elsewhere counts, but not entries whose 30 days are over", () => {
	const fresh = new Date().toISOString();
	const trash = [...many(4, "t").map((n) => ({ trashedAt: fresh, note: n })), ...many(3, "o").map((n) => ({ trashedAt: OLD, note: n }))];
	const later = new Date(Date.now() + 1000).toISOString();
	const deleted = marks(trash.map((e) => e.note), later);
	const loss = lossOf({ notes: [], trash, deleted });
	assert.deepEqual(loss.trash.sort(), ["t0", "t1", "t2", "t3"]);
});

test("only a big loss is asked about", () => {
	assert.ok(isBigLoss({ cards: Array(20).fill("x"), trash: [], total: 1000 }));
	assert.ok(!isBigLoss({ cards: Array(19).fill("x"), trash: [], total: 1000 }));
	assert.ok(isBigLoss({ cards: Array(5).fill("x"), trash: [], total: 12 }));
	assert.ok(!isBigLoss({ cards: Array(4).fill("x"), trash: [], total: 4 }));
	assert.ok(!isBigLoss({ cards: [], trash: [], total: 0 }));
});

test("keeping them makes them newer than the delete", () => {
	const notes = many(2);
	const trash = [{ trashedAt: OLD, note: note("t") }];
	const deleted = { c0: "2026-06-01T00:00:00.000Z", c1: "2026-06-01T00:00:00.000Z", t: "2026-06-01T00:00:00.000Z" };
	const now = "2026-07-01T00:00:00.000Z";
	const kept = keepLoss({ notes, trash, deleted }, { cards: ["c0"], trash: ["t"] }, now);
	assert.equal(kept.notes[0].updatedAt, now);
	assert.equal(kept.notes[1].updatedAt, OLD);
	assert.equal(kept.deleted.c0, undefined);
	assert.equal(kept.deleted.t, now);
	assert.equal(kept.trash[0].trashedAt, now);
	assert.equal(notes[0].updatedAt, OLD, "the inputs are left as they were");
});

test("a sync that would delete many cards asks; later writes nothing", async () => {
	const notes = many(25);
	await device(notes);
	const remote = remoteOf({ deleted: marks(notes, new Date().toISOString()) });
	let asked = null;
	await assert.rejects(mergeRemote(remote, { confirmLoss: async (loss) => ((asked = loss), "later") }), (e) => e.code === "LOSS_PAUSED");
	assert.equal(asked.cards.length, 25);
	assert.equal((await db.allNotes()).length, 25);
	assert.deepEqual(await db.getSetting("deleted", {}), {});
});

test("keep them: they stay, and the sync sends them back to Drive", async () => {
	const notes = many(25);
	await device(notes);
	const remote = remoteOf({ deleted: marks(notes, new Date().toISOString()) });
	const out = await mergeRemote(remote, { confirmLoss: async () => "keep" });
	assert.equal(state.notes.length, 25);
	assert.ok(out.remoteStale);
	// The next sync with the same Drive copy keeps them without asking.
	let asked = false;
	await mergeRemote(remote, { confirmLoss: async () => ((asked = true), "delete") });
	assert.equal(asked, false);
	assert.equal(state.notes.length, 25);
});

test("delete them here too: they go, as before", async () => {
	const notes = many(25);
	await device(notes);
	await mergeRemote(remoteOf({ deleted: marks(notes, new Date().toISOString()) }), { confirmLoss: async () => "delete" });
	assert.equal(state.notes.length, 0);
});

test("a few deletes sync without a question", async () => {
	const notes = many(40);
	await device(notes);
	let asked = false;
	await mergeRemote(remoteOf({ notes: notes.slice(3), deleted: marks(notes.slice(0, 3), new Date().toISOString()) }), { confirmLoss: async () => ((asked = true), "later") });
	assert.equal(asked, false);
	assert.equal(state.notes.length, 37);
});

test("brought-back cards are stamped after every delete, but not past a broken clock", () => {
	const now = Date.parse("2026-11-23T12:00:00.000Z");
	assert.equal(afterMarks({}, now), "2026-11-23T12:00:00.000Z");
	assert.equal(afterMarks({ a: "2026-11-23T12:05:00.000Z" }, now), "2026-11-23T12:05:00.001Z");
	assert.equal(afterMarks({ a: "2099-01-01T00:00:00.000Z" }, now), "2026-11-24T12:00:00.000Z");
});
