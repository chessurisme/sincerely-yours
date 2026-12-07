import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/models/db.js";
import { bootErrorKind, bootErrorWords, errorLine, isResetPhrase, rescueData, rescueFileName, safeSettings } from "../src/models/storage-rescue.js";
import { buildRescue } from "../src/services/storage-rescue.js";
import { readArchive } from "../src/services/backup-archive.js";
import { readZipFiles } from "../src/utils/zip.js";

const err = (name, message = "") => Object.assign(new Error(message), { name });

test("boot errors are sorted into kinds with plain words", () => {
	assert.equal(bootErrorKind(err("QuotaExceededError")), "full");
	assert.equal(bootErrorKind(err("VersionError")), "newer");
	assert.equal(bootErrorKind(new TypeError("Failed to fetch dynamically imported module: /assets/x.js")), "update");
	assert.equal(bootErrorKind(new TypeError("Importing a module script failed.")), "update");
	assert.equal(bootErrorKind(err("InvalidStateError", "A mutation operation was attempted on a database that did not allow mutations.")), "denied");
	assert.equal(bootErrorKind(err("UnknownError", "Internal error opening backing store for indexedDB.open.")), "broken");
	assert.equal(bootErrorKind(new Error("x is undefined")), "other");
	assert.equal(bootErrorKind(undefined), "other");
	for (const kind of ["full", "newer", "update", "denied", "broken", "other", "nope"]) {
		const { title, text } = bootErrorWords(kind);
		assert.ok(title && text);
	}
	assert.equal(errorLine(err("UnknownError", "Internal  error\n here")), "UnknownError: Internal error here");
	assert.equal(errorLine(null), "");
});

test("the reset needs its phrase typed", () => {
	assert.ok(isResetPhrase("  Reset   THIS app "));
	assert.ok(!isResetPhrase("reset"));
	assert.ok(!isResetPhrase(""));
});

test("secrets never go in a rescue download", () => {
	const rows = [{ key: "backupKey", value: { raw: "x" } }, { key: "backupKeyHistory", value: [] }, { key: "biometricCredentialId", value: "y" }, { key: "theme", value: "dark" }];
	assert.deepEqual(safeSettings(rows).map((r) => r.key), ["theme"]);
});

test("raw rows become a backup in the app's own format", () => {
	const data = rescueData({ notes: [{ id: "a" }, null], settings: [{ key: "name", value: "Kyle" }, { key: "boxes", value: [{ id: "b" }] }, { key: "theme", value: "dark" }, { key: "settingsStamps", value: { theme: "2026-01-01T00:00:00.000Z" } }] }, new Date(2026, 11, 7));
	assert.equal(data.app, "sincerely-yours");
	assert.equal(data.name, "Kyle");
	assert.deepEqual(data.notes, [{ id: "a" }]);
	assert.deepEqual(data.boxes, [{ id: "b" }]);
	assert.deepEqual(data.trash, []);
	assert.equal(data.settings.theme.at, "2026-01-01T00:00:00.000Z");
	assert.equal(rescueFileName(new Date(2026, 11, 7)), "sincerely-yours-rescue-2026-12-07.zip");
});

test("the rescue download reads the database straight and Import can take it back", async () => {
	await db.wipe();
	const note = { id: "n1", title: "Kept", body: "Words", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", attachments: [{ id: "f1", name: "a.txt", type: "text/plain", size: 3, kind: "file" }] };
	await db.putNote(note);
	await db.putFile({ id: "f1", name: "a.txt", type: "text/plain", blob: new Blob(["abc"]) });
	await db.setSetting("backupKey", { raw: "secret" });
	await db.setSetting("name", "Kyle");
	const out = await buildRescue();
	assert.equal(out.cards, 1);
	assert.equal(out.files, 1);
	assert.equal(out.missing, 0);
	assert.deepEqual(out.problems, []);
	const entries = await readZipFiles(out.blob);
	assert.ok(entries.has("README.txt"));
	assert.ok(entries.has("rescue/settings.json"));
	assert.doesNotMatch(await entries.get("rescue/settings.json").text(), /secret/);
	assert.doesNotMatch(await entries.get("backup.json").text(), /secret/);
	const archive = await readArchive(out.blob);
	assert.equal(archive.data.notes[0].body, "Words");
	assert.equal(archive.files[0].id, "f1");
});
