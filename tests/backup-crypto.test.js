import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/models/db.js";
import { lockWith, unlock, sealFile, openFile, sealBackup, openBackup, fileVariant, finishBackupMigration } from "../src/services/backup-crypto.js";

test("attachment bytes remain readable through interrupted lock transitions", async () => {
	await db.wipe();
	const original = new Blob(["attachment bytes"]);
	await lockWith("synthetic password A");
	const first = await sealFile(original), firstVariant = await fileVariant();
	await unlock();
	assert.equal(await (await openFile(first, "text/plain")).text(), "attachment bytes");
	assert.equal(await fileVariant(), "plain");
	await lockWith("synthetic password B");
	assert.notEqual(await fileVariant(), firstVariant);
	assert.equal(await (await openFile(first, "text/plain")).text(), "attachment bytes");
	const migrated = await sealFile(original);
	await finishBackupMigration();
	assert.equal(await (await openFile(migrated, "text/plain")).text(), "attachment bytes");
	await assert.rejects(openFile(first, "text/plain"), /locked_file/);
	assert.deepEqual(await db.getSetting("backupKeyHistory"), []);
});

test("parallel crypto initialization never accidentally writes plaintext", async () => {
	const fresh = await import("../src/services/backup-crypto.js?cold=parallel");
	const files = await Promise.all(Array.from({ length: 4 }, () => fresh.sealFile(new Blob(["private"]))));
	for (const file of files) assert.equal(await file.slice(0, 6).text(), "SYENC2");
});

test("manifest encryption preserves the chosen lock while previous files migrate", async () => {
	const text = JSON.stringify({ app: "sincerely-yours", notes: [] });
	const before = await sealBackup(text, "sincerely-yours");
	await lockWith("synthetic password C");
	assert.equal(await openBackup(before), text);
	assert.notEqual(await sealBackup(text, "sincerely-yours"), text);
});

test("a fresh device restores migrated bytes with only the current password", async () => {
	const manifest = await sealBackup(JSON.stringify({ app: "sincerely-yours", notes: [] }), "sincerely-yours");
	const file = await sealFile(new Blob(["fresh device recovery"]));
	await finishBackupMigration(); await db.wipe();
	const fresh = await import("../src/services/backup-crypto.js?device=fresh");
	const envelope = JSON.parse(manifest);
	assert.equal(await fresh.tryPassword(envelope, "incorrect password"), false);
	assert.equal(await fresh.tryPassword(envelope, "synthetic password C"), true);
	assert.equal((JSON.parse(await fresh.openBackup(manifest))).app, "sincerely-yours");
	assert.equal(await (await fresh.openFile(file, "text/plain")).text(), "fresh device recovery");
});

test("an open tab refreshes a backup key changed by another tab", async () => {
	const tab = await import("../src/services/backup-crypto.js?device=fresh");
	const before = await tab.fileVariant();
	await lockWith("synthetic password D");
	await tab.refreshBackupKey();
	assert.notEqual(await tab.fileVariant(), before);
	const file = await tab.sealFile(new Blob(["same-origin transition"]));
	assert.equal(await (await openFile(file, "text/plain")).text(), "same-origin transition");
});
