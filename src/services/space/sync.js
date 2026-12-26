// Same Space's connections on Drive: one small file of their own
// (SPACE_FILE_NAME) next to the notes backup, so a new device gets Same Space
// straight away, before its model is downloaded. Only the lists of nearest
// cards go (short IDs and scores), never the AI's numbers, which each device
// makes for itself.
//
//   - Sent at most every SPACE_SYNC_EVERY_MS, and when the app goes to the
//     background; only when the lists changed since the last time.
//   - Gzipped, and locked with the backup's password when the backup is.
//   - Read after a sync of the notes (at most as often), only when Drive's
//     copy changed; each card's newer list wins (models/space-cache.js).
import { noted } from "../../models/problems.js";
import { SPACE_FILE_NAME, SPACE_SYNC_EVERY_MS } from "../../config/constants.js";
import { db } from "../../models/db.js";
import { cacheSize, flushCache, loadCache, mergeLists, rowFor, cachedIds } from "../../models/space-cache.js";
import { packSpace, SPACE_SIGNATURE as SIGNATURE, unpackSpace } from "../../models/space-pack.js";
import { state } from "../../models/state.js";
import { openBackup, sealBackup } from "../backup-crypto.js";
import { isSignedIn } from "../google/auth.js";
import * as drive from "../google/drive.js";

const SOON_MS = 2 * 60 * 1000; // going to the background sends sooner, but not more than this often

let running = null;

const canSync = () => state.driveBackup && !state.offline && navigator.onLine && !state.needsSignIn && isSignedIn();

async function pull() {
	const file = await drive.findAppFile(SPACE_FILE_NAME);
	if (!file || file.modifiedTime === (await db.getSetting("spaceSeen", ""))) return 0;
	const text = await openBackup(await drive.downloadAppFile(file.id));
	let data = null;
	try {
		data = JSON.parse(text);
	} catch (_) {
		return 0;
	}
	await loadCache();
	const n = mergeLists(unpackSpace(data));
	await db.setSetting("spaceSeen", file.modifiedTime || "");
	return n;
}

async function push() {
	await flushCache();
	if (!(await db.getSetting("spaceDirty", false)) || !cacheSize()) return false;
	await loadCache();
	const text = await sealBackup(JSON.stringify(packSpace(cachedIds(), rowFor)), SIGNATURE);
	const saved = await drive.uploadAppFile(SPACE_FILE_NAME, text);
	await db.setSetting("spaceDirty", false);
	await db.setSetting("spacePushedAt", Date.now());
	// What's on Drive now is ours: no need to read it back.
	if (saved && saved.modifiedTime) await db.setSetting("spaceSeen", saved.modifiedTime);
	return true;
}

/**
 * Reads Drive's copy (when it changed) and sends this device's (when it
 * changed), at most every SPACE_SYNC_EVERY_MS; `soon` (the app going to the
 * background) allows it after SOON_MS.
 */
export function syncSpace({ soon = false } = {}) {
	if (running || !canSync()) return running || Promise.resolve(false);
	running = (async () => {
		const last = (await db.getSetting("spacePushedAt", 0)) || 0;
		const pulledAt = (await db.getSetting("spacePulledAt", 0)) || 0;
		const wait = soon ? SOON_MS : SPACE_SYNC_EVERY_MS;
		// The first time on a device (no lists yet), read straight away.
		if (Date.now() - pulledAt >= wait || !cacheSize()) {
			await pull();
			await db.setSetting("spacePulledAt", Date.now());
		}
		if (Date.now() - last >= wait) await push();
		return true;
	})()
		.catch(noted("The connections could not sync with Google Drive", { part: "Same Space" }, false)) // tried again next time
		.finally(() => {
			running = null;
		});
	return running;
}
