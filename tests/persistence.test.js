import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/models/db.js";
import { saveNoteChange } from "../src/models/note-commands.js";
import { state } from "../src/models/state.js";
import { moveToTrash, restoreFromTrash } from "../src/models/trash.js";
import { hasPendingWrites } from "../src/models/persistence.js";
import { combineSharedDraft } from "../src/models/shared-draft.js";

const note = (id) => ({ id, title: "Original", body: "Original body", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", dayKey: "2026-01-01" });

test("an aborted multi-store save preserves the old note and settings", async () => {
	await db.wipe();
	await db.putNote(note("atomic"));
	await db.setSetting("draft", { body: "still writing" });
	await assert.rejects(db.commit({ put: [{ ...note("atomic"), body: "changed" }], settings: [["draft", null]], files: [{ id: "bad", blob: () => {} }] }));
	assert.equal((await db.getNote("atomic")).body, "Original body");
	assert.equal((await db.getSetting("draft")).body, "still writing");
	assert.equal(hasPendingWrites(), false);
});

test("a stale title edit keeps a newer body from another editor", async () => {
	await db.wipe();
	const base = note("edit"); await db.putNote(base);
	state.notes = [base];
	await saveNoteChange({ ...base, body: "Body from A", updatedAt: "2026-01-02T00:00:00.000Z" }, { base });
	await saveNoteChange({ ...base, title: "Title from B", updatedAt: "2026-01-03T00:00:00.000Z" }, { base });
	const saved = await db.getNote(base.id);
	assert.equal(saved.body, "Body from A"); assert.equal(saved.title, "Title from B");
});

test("concurrent body edits retain a recoverable earlier version", async () => {
	const base = await db.getNote("edit");
	await saveNoteChange({ ...base, body: "First edit", updatedAt: "2026-01-04T00:00:00.000Z" }, { base });
	await saveNoteChange({ ...base, body: "Second edit", updatedAt: "2026-01-05T00:00:00.000Z" }, { base });
	const saved = await db.getNote(base.id);
	assert.equal(saved.body, "Second edit"); assert.ok(saved.versions.some((v) => v.body === "First edit"));
});

test("Trash and restore commit note, tombstone and recovery entry together", async () => {
	await db.wipe(); const n = note("trash"); await db.putNote(n);
	state.notes = [n]; state.deleted = {}; state.trash = [];
	await moveToTrash([n]);
	assert.equal(await db.getNote(n.id), undefined);
	assert.equal((await db.getSetting("trash"))[0].note.id, n.id);
	assert.ok((await db.getSetting("deleted"))[n.id]);
	await restoreFromTrash([n.id]);
	assert.equal((await db.getNote(n.id)).body, n.body);
	assert.deepEqual(await db.getSetting("trash"), []);
	assert.equal((await db.getSetting("deleted"))[n.id], undefined);
});

test("stale Trash restores never overwrite a card already restored and edited elsewhere", async () => {
	await db.wipe(); const n = note("stale-restore"); await db.putNote(n);
	state.notes = [n]; state.deleted = {}; state.trash = [];
	await moveToTrash([n]);
	const staleTrash = state.trash, staleDeleted = state.deleted;
	await restoreFromTrash([n.id]);
	await db.putNote({ ...n, body: "New writing after restore" });
	state.notes = []; state.trash = staleTrash; state.deleted = staleDeleted;
	await assert.rejects(restoreFromTrash([n.id]), /Trash changed/);
	assert.equal((await db.getNote(n.id)).body, "New writing after restore");
	assert.deepEqual(await db.getSetting("trash"), []);
});

test("stale notes-pad edits preserve independent pages and both texts of a conflict", async () => {
	await db.wipe(); const base = { ...note("pages"), annotationPages: [{ id: "p1", body: "Original", createdAt: "2026-01-01T00:00:00.000Z" }] };
	await db.putNote(base);
	await saveNoteChange({ ...base, annotationPages: [{ ...base.annotationPages[0], body: "Page A" }, { id: "p2", body: "Another page" }] }, { base });
	await saveNoteChange({ ...base, annotationPages: [{ ...base.annotationPages[0], body: "Page B" }] }, { base });
	const saved = await db.getNote(base.id);
	assert.equal(saved.annotationPages.length, 2);
	assert.match(saved.annotationPages[0].body, /Page A/); assert.match(saved.annotationPages[0].body, /Page B/);
});

test("file cleanup uses durable reachability and a staging grace period", async () => {
	await db.wipe(); state.notes = []; state.trash = [];
	await db.putFile({ id: "referenced", blob: new Blob(["Keep"]) });
	await db.putFile({ id: "staged", blob: new Blob(["Staged"]) });
	await db.putNote({ ...note("durable"), attachments: [{ id: "referenced", name: "keep.txt" }] });
	assert.deepEqual(await db.collectFiles(), []);
	const original = Date.now, later = original() + 86400001;
	Date.now = () => later;
	try {
		assert.deepEqual(await db.collectFiles(), ["staged"]);
		assert.ok(await db.getFile("referenced"));
	} finally { Date.now = original; }
});

test("concurrent incoming shares keep an older unanswered share and both new texts", async () => {
	await db.wipe();
	await db.setSetting("sharedDraft", { at: 1, title: "", text: "Still waiting", files: [] });
	await Promise.all(["Incoming A", "Incoming B"].map((text) => db.commit({ settings: [["sharedDraft", { at: Date.now(), title: "", text, files: [] }, null, undefined, combineSharedDraft]] })));
	const shared = await db.getSetting("sharedDraft");
	for (const text of ["Still waiting", "Incoming A", "Incoming B"]) assert.ok(shared.text.includes(text));
});
