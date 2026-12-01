import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/models/db.js";
import { state } from "../src/models/state.js";
import { loadSyncedSettings } from "../src/models/synced-settings.js";
import { exportArchive, readArchive } from "../src/services/backup-archive.js";
import { restoreBackup } from "../src/models/restore.js";
import { parseBackup } from "../src/models/backup.js";

test("a self-contained archive restores files, Trash and settings to an empty database", async () => {
	await db.wipe();
	const note = { id: "n1", title: "Archive", body: "Saved", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", attachments: [{ id: "f1", name: "sample.txt", type: "text/plain", size: 7, kind: "file" }] };
	state.notes = [note]; state.trash = []; state.boxes = []; state.deleted = {}; state.homeBackgrounds = []; state.draft = { title: "", body: "", files: [] };
	await db.putNote(note); await db.putFile({ id: "f1", name: "sample.txt", blob: new Blob(["payload"]) });
	await db.setSetting("theme", "dark");
	const zip = await exportArchive(); const archive = await readArchive(zip);
	await db.wipe(); loadSyncedSettings(new Map()); state.notes = []; state.trash = []; state.deleted = {}; state.boxes = [];
	await restoreBackup(archive);
	assert.equal((await db.getNote("n1")).body, "Saved");
	assert.equal(await (await db.getFile("f1")).blob.text(), "payload");
	assert.equal(await db.getSetting("theme"), "dark");
});

test("corrupt archives do not silently import partial data", async () => {
	const zip = await exportArchive(); const bytes = new Uint8Array(await zip.arrayBuffer());
	bytes[50] ^= 1;
	await assert.rejects(readArchive(new Blob([bytes])));
});

test("future versions and invalid timestamps are refused or reported", () => {
	assert.equal(parseBackup({ app: "sincerely-yours", version: 999, notes: [] }), null);
	const result = parseBackup({ app: "sincerely-yours", version: 1, notes: [{ id: "bad", body: "x", createdAt: "not-a-date" }], deleted: { x: "not-a-date" } });
	assert.equal(result.rejected, 1); assert.deepEqual(result.deleted, {});
});

test("restoring a colliding attachment id refuses different bytes without writing notes", async () => {
	await db.wipe(); state.notes = []; state.trash = []; state.boxes = []; state.deleted = {};
	await db.putFile({ id: "immutable", blob: new Blob(["original bytes"]) });
	const data = parseBackup({ app: "sincerely-yours", version: 1, notes: [{ id: "new-note", body: "New", createdAt: "2026-01-01T00:00:00.000Z" }] });
	await assert.rejects(restoreBackup({ data, files: [{ id: "immutable", bytes: new TextEncoder().encode("different bytes").buffer }] }), /different data/);
	assert.equal(await db.getNote("new-note"), undefined);
	assert.equal(await (await db.getFile("immutable")).blob.text(), "original bytes");
});

test("Drive index JSON cannot masquerade as a complete local recovery file", async () => {
	await assert.rejects(readArchive(new Blob([JSON.stringify({ app: "sincerely-yours", version: 2, notes: [], volumes: [{ n: 1, ids: ["n1"], rev: "r" }] })])), /Drive index/);
});
