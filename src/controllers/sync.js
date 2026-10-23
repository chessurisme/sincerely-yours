// Sync to Drive on every save (when online); queue when offline.
//
// Each sync pulls the Drive copy, merges it (latest change per note wins) and
// pushes the result back if Drive is behind. That way two devices saving to
// the same backup never overwrite each other's notes.
import { payload } from "../models/backup.js";
import { db } from "../models/db.js";
import { mergeRemote } from "../models/merge.js";
import { state } from "../models/state.js";
import { isNeedsSignIn, pullRemote, pushFiles, seenRemote } from "../services/drive-sync.js";
import { isSignedIn } from "../services/google/auth.js";
import * as drive from "../services/google/drive.js";
import { renderProfile } from "../views/settings/profile.js";
import { renderThread } from "../views/thread/thread.js";
import { fetchFiles } from "./file-restore.js";
import { renderData } from "./settings/data.js";

export let syncTimer = 0;
let dirtyGen = 0; // bumps on every local change, so a sync only clears "pending" for what it uploaded
export let syncRun = null;
let syncAgain = false;

/** Queue local changes for Drive. Saves, deletes, date changes and
 *  checkbox ticks sync right away ({ now: true }); a change that lands
 *  mid-sync just makes that sync run once more. */
export async function markDirty({ now = false } = {}) {
	dirtyGen++;
	state.pendingBackup = true;
	await db.setSetting("pendingBackup", true);
	clearTimeout(syncTimer);
	syncTimer = setTimeout(sync, now ? 0 : 1200);
}

/** Resolves to { ok, changed }. Runs one at a time; a call that arrives
 *  mid-sync waits for it and then runs once more. */
export function sync() {
	if (syncRun) {
		syncAgain = true;
		return syncRun;
	}
	syncRun = (async () => {
		let result;
		do {
			syncAgain = false;
			result = await syncOnce();
		} while (syncAgain);
		return result;
	})().finally(() => {
		syncRun = null;
	});
	return syncRun;
}

async function syncOnce() {
	if (!state.driveBackup || !navigator.onLine) {
		renderData();
		return { ok: false, changed: 0 };
	}
	let changed = 0;
	try {
		// This runs unattended and never shows Google's UI: tokens renew
		// quietly through /api/google-token. If that is no longer possible it
		// throws "needs_sign_in" and local changes stay queued until sign-in.
		const remote = await pullRemote();
		let remoteStale = true;
		if (remote === "same") remoteStale = false;
		else if (remote) ({ changed, remoteStale } = await mergeRemote(remote));
		// Notes first: show what came in before any file moves.
		if (changed) renderThread({ keepScroll: true });
		// Files go up before the notes that point at them, so another device
		// never sees a note whose file isn't on Drive for longer than a sync.
		let missing = [];
		try {
			missing = await pushFiles();
		} catch (e) {
			if (isNeedsSignIn(e)) throw e;
			/* the notes still sync; files are tried again next time */
		}
		if (remoteStale || state.pendingBackup) {
			const gen = dirtyGen;
			const saved = await drive.uploadBackup(payload());
			await seenRemote(saved && saved.modifiedTime);
			if (gen === dirtyGen) {
				state.pendingBackup = false;
				await db.setSetting("pendingBackup", false);
			}
		} else if (remote && remote !== "same") await seenRemote(remote.modifiedTime);
		// Files this device lacks come down in the background; the next sync
		// (a save, say) doesn't wait for them.
		fetchFiles(missing);
		renderData();
		return { ok: true, changed };
	} catch (e) {
		// Stay pending; we'll try again when back online, on the next save or pull.
		if (isNeedsSignIn(e)) showSignInNeeded();
		renderData();
		return { ok: false, changed };
	}
}
// Google can no longer renew access quietly (revoked, or signed in with the
// old 1-hour flow): bring back the sign-in button. Only shown in this case.
export function showSignInNeeded() {
	if (!state.googleLinked || state.needsSignIn) return;
	state.needsSignIn = true;
	renderProfile();
}

export function initSync() {
	window.addEventListener("online", sync);
	// Coming back to the app (switching tabs, reopening the PWA) picks up changes
	// made on other devices.
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible" && isSignedIn()) sync();
	});
}
