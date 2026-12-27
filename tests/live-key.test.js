// The key that locks changes on the live line (services/live-key.js), kept in the
// person's own Drive: made once, shared by their devices, and never made twice for long.
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_KEY_FILE } from "../src/config/constants.js";
import { db } from "../src/models/db.js";
import { lockWith } from "../src/services/backup-crypto.js";
import * as drive from "../src/services/google/drive.js";
import { openChange, sealChange } from "../src/services/live-seal.js";
import { fakeDrive } from "./helpers/drive.js";

const google = fakeDrive();
const before = { fetch: globalThis.fetch, localStorage: globalThis.localStorage };
globalThis.fetch = google.fetch;
globalThis.localStorage = { getItem: () => JSON.stringify({ refresh_token: "synthetic", access_token: "synthetic", expires_at: Date.now() + 3600e3 }), setItem() {}, removeItem() {} };
test.after(() => Object.assign(globalThis, before));

const keyFiles = () => [...google.files.values()].filter((f) => f.name === LIVE_KEY_FILE);
let n = 0;
/** Another device: nothing kept yet, the same Drive. */
async function device() {
	await db.setSetting("liveKey", null);
	return import(`../src/services/live-key.js?device=${++n}`);
}

test("live key: looked for, then made once, and the same on the next device", async () => {
	const a = await device();
	assert.equal(await a.askForKey(), null);
	assert.equal(keyFiles().length, 0, "only looking never makes one");
	const mine = await a.askForKey({ make: true });
	assert.equal(keyFiles().length, 1);
	const b = await device();
	const theirs = await b.askForKey({ make: true });
	assert.equal(theirs.id, mine.id);
	assert.equal(keyFiles().length, 1);
	assert.deepEqual(await openChange(theirs.cryptoKey, await sealChange(mine.cryptoKey, { id: "x" })), { id: "x" });
	// Kept on the device: the next visit needs no Drive for it.
	const asked = google.requests.length;
	assert.equal((await b.keyNamed(mine.id)).id, mine.id);
	assert.equal(google.requests.length, asked);
	assert.equal(await b.keyNamed("another"), null);
	assert.equal(google.requests.length, asked, "just asked: not again within a minute");
});

test("live key: two devices that each made one agree on the first", async () => {
	const first = keyFiles()[0];
	await drive.createAppFile(LIVE_KEY_FILE, JSON.stringify({ id: "second", key: Buffer.alloc(32, 1).toString("base64") }));
	const c = await device();
	assert.equal((await c.askForKey({ make: true })).fileId, first.id);
});

test("live key: with a backup password it is made anew, and locked with it", async () => {
	const d = await device();
	const old = await d.askForKey();
	await lockWith("synthetic password");
	assert.equal(await d.currentKey(), null, "the open one is not used any more");
	const next = await d.askForKey({ make: true });
	assert.notEqual(next.id, old.id);
	assert.equal(keyFiles().length, 1, "the open ones are gone");
	const text = await drive.downloadAppFile(keyFiles()[0].id);
	assert.equal(JSON.parse(text).locked, 1);
	assert.ok(!text.includes(next.raw));
	const e = await device();
	assert.equal((await e.askForKey()).id, next.id);
});

test("live key: deleting the backup deletes it too", async () => {
	await drive.deleteBackups();
	assert.equal(keyFiles().length, 0);
});
