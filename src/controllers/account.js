// Google account: signing in (to link the account and back up to Drive),
// the profile picture it brings, and the Log-in/Sign up button.
import { report } from "../models/problems.js";
import { payload } from "../models/backup.js";
import { composer } from "../models/composer-session.js";
import { db } from "../models/db.js";
import { mergeRemote } from "../models/merge.js";
import { state } from "../models/state.js";
import { log } from "../models/telemetry.js";
import { LockedBackupError } from "../services/backup-crypto.js";
import { isNeedsSignIn, isNetworkError, pullRemote, pushBackup, seenRemote } from "../services/drive-sync.js";
import { finishGoogleSignIn, isSignedIn, signOutGoogle, startGoogleSignIn } from "../services/google/auth.js";
import { readServerTime } from "../services/clock.js";
import * as drive from "../services/google/drive.js";
import { setAvatar } from "../views/avatar.js";
import { toast } from "../views/components/sheet.js";
import { editor, editorBody, editorTitle } from "../views/composer/elements.js";
import { avatarImgs, avatarLetters } from "../views/elements.js";
import { toggleDrive } from "../views/settings/data.js";
import { profileLogin, renderProfile } from "../views/settings/profile.js";
import { renderThread } from "../views/thread/thread.js";
import { saveNote } from "./composer/composer.js";
import { showProblem } from "./problem-sheet.js";
import { go } from "./route.js";
import { renderData } from "./settings/data-page.js";
import { askBackupPassword } from "./settings/backup-password.js";
import { confirmLoss, keepPart, sync } from "./sync.js";

export async function setAvatarSource(src) {
	state.avatar = src || "";
	await db.setSetting("avatar", state.avatar);
	setAvatar();
}

export async function setGoogleLinked(on) {
	state.googleLinked = on;
	state.needsSignIn = false;
	await db.setSetting("googleLinked", on);
	if (!on) await setAvatarSource("");
	renderProfile();
	renderData();
}

// ---- Drive sign-in --------------------------------------------------------
//
// The app has no separate account system: "signed in" means linked to
// Google with Drive backup on. This flow is shared by the Data page's
// backup toggle and the Profile page's "Log-in/Sign up" button.
//
// Sign-in is a full-page trip to Google and back, so anything unsaved is
// kept first: an open note is saved, and the unsent draft is parked in
// sessionStorage and put back when the page returns.

const DRAFT_KEY = "sy:draft-before-sign-in";

export async function signInWithGoogle() {
	// Sign-in leaves the page for Google, which would strand the app on an error page.
	if (state.offline) {
		toast("Connect to the internet to sign in");
		return false;
	}
	// Already signed in on this device (e.g. backup switched off and on
	// again): no need to leave the page.
	if (state.googleLinked && !state.needsSignIn && isSignedIn()) return connectDrive();
	// Signing in is signing up: no one under 13 (COPPA, controllers/age-check.js).
	try {
		const { mayGoogleSignIn } = await import("./age-check.js");
		if (!(await mayGoogleSignIn())) return false;
	} catch (e) {
		report("The sign-in could not start", e, { part: "Sign-in" });
		toast("Connect to the internet to sign in");
		return false;
	}
	try {
		if (editor.classList.contains("editor--open")) {
			if (!state.editing) state.draft = { title: editorTitle.value, body: editorBody.getMarkdown(), files: composer.files.slice() };
			await saveNote();
		}
		if (state.draft.title.trim() || state.draft.body.trim()) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(state.draft));
		await startGoogleSignIn(); // the page leaves for Google here
	} catch (e) {
		showProblem(report("The Google sign-in page could not open", e, { part: "Sign-in" }));
	}
	return false;
}

/** Signs this device out of Google: backup off, the account unlinked. The notes stay. */
export async function unlinkGoogle() {
	await signOutGoogle();
	state.driveBackup = false;
	await db.setSetting("driveBackup", false);
	await seenRemote("");
	await setGoogleLinked(false);
}

export function restoreDraft() {
	try {
		const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
		sessionStorage.removeItem(DRAFT_KEY);
		if (saved && !state.draft.title && !state.draft.body) state.draft = { ...state.draft, title: saved.title || "", body: saved.body || "" };
	} catch (e) {
		report("The draft you had before signing in could not be put back", e, { part: "Sign-in" });
	}
}

/** Runs on page load. Returns true when this load is the way back from
 *  Google's sign-in (finished or not), false otherwise. */
export async function resumeGoogleSignIn() {
	let back;
	try {
		back = await finishGoogleSignIn();
	} catch (e) {
		const cancelled = /cancelled/.test(e?.message || "");
		const p = report("Google sign-in did not finish", e, { part: "Sign-in", level: cancelled ? "info" : "error" });
		if (cancelled) toast(e.message);
		else showProblem(p);
		return true;
	}
	if (!back) return false;
	await connectDrive();
	renderProfile();
	renderData();
	return true;
}

/** The name and picture from the Google profile (optional: failures are ignored). */
async function loadProfile() {
	try {
		const prof = await drive.fetchProfile();
		if (!prof) return;
		if (!state.name && prof.given_name) {
			state.name = prof.given_name;
			await db.setSetting("name", state.name);
		}
		if (prof.picture) await setAvatarSource(await drive.fetchAvatar(prof.picture));
	} catch (e) {
		report("Your name and picture from Google did not load", e, { level: "warn", part: "Sign-in" });
		/* profile is optional */
	}
}

/** After sign-in: link the account, load the profile picture, merge with the
 *  Drive copy and switch backup on. The notes come first: the profile loads
 *  alongside them, and placeholder cards show while an empty thread waits. */
async function connectDrive() {
	if (!state.notes.length && !state.loadingNotes) {
		state.loadingNotes = true;
		renderThread();
	}
	try {
		await setGoogleLinked(true);
		const profile = loadProfile();
		const remote = await pullRemote({ always: true });
		let remoteStale = true;
		const hadCards = state.notes.length;
		if (!remote)
			report("Google Drive has no backup for this Google account", null, {
				part: "Restore",
				level: hadCards ? "info" : "warn",
				why: "This is normal the first time. If you had cards before, this may be a different Google account, or the backup was deleted.",
				next: hadCards ? "Nothing to do. The cards on this device go up now." : "If cards are missing, sign out and sign in with the Google account you used before. Do not erase your other devices.",
			});
		if (remote) {
			let changed;
			await readServerTime();
			({ changed, remoteStale } = await mergeRemote(remote, { confirmLoss }));
			if (changed) {
				state.loadingNotes = false;
				renderThread();
				toast(`Restored ${changed} note${changed === 1 ? "" : "s"} from Google Drive`);
			}
		}
		stopLoadingNotes();
		await profile;
		if (remote && !state.name && remote.name) {
			state.name = remote.name;
			await db.setSetting("name", state.name);
			setAvatar();
		}
		state.driveBackup = true;
		await db.setSetting("driveBackup", true);
		// Drive already has everything this device has: no need to send it all back.
		if (remoteStale || !remote || remote.legacy || remote.name !== state.name) await seenRemote((await pushBackup(payload()))?.modifiedTime);
		else await seenRemote(remote.modifiedTime);
		state.pendingBackup = false;
		await db.setSetting("pendingBackup", false);
		log("Restore", `Signed in. Google Drive had ${remote ? remote.notes.length : 0} cards; this device had ${hadCards} and now has ${state.notes.length}, with ${state.trash.length} in the Trash`);
		state.syncStuck = false;
		state.cardsToCome = 0;
		// A cleared device that finds nothing: most often the other Google account.
		if (!remote && !state.notes.length) toast("This Google account has no backup yet. If you expected your cards, sign in with your other account", 9000);
		else toast("Backed up to Google Drive");
		// Pictures and other files come down now, not on the next save.
		sync();
		return true;
	} catch (e) {
		const added = await keepPart(e);
		if (!state.name && e?.part?.name) {
			state.name = e.part.name;
			await db.setSetting("name", state.name);
			setAvatar();
		}
		stopLoadingNotes();
		// The sign-in worked and only the download didn't finish: backup stays on, so
		// syncing carries on from here (sync.js: RETRY_MS). A sync sends nothing up
		// until it has read the whole backup, so what is on Drive is safe.
		if (!isNeedsSignIn(e) && e?.code !== "LOSS_PAUSED") {
			await keepTrying(e, added);
			return true;
		}
		state.driveBackup = false;
		await db.setSetting("driveBackup", false);
		showProblem(report("Google Drive could not connect, so your cards were not brought back", e, { part: "Restore" }), { note: "Google Drive backup is off for now. To try again, turn it on in Settings > Data." });
		return false;
	}
}

/** Connecting stopped partway: says so in plain words, and leaves the rest to the next syncs. */
async function keepTrying(e, added) {
	state.driveBackup = true;
	state.pendingBackup = true;
	await db.setSetting("driveBackup", true);
	await db.setSetting("pendingBackup", true);
	report("Your cards are not all back from Google Drive yet", e, {
		part: "Restore",
		next: e instanceof LockedBackupError ? "Type the backup's password when the app asks for it." : "Keep the app open. It tries again by itself, and keeps the cards that already came.",
	});
	if (e instanceof LockedBackupError) {
		state.syncWaits = "locked";
		askBackupPassword(e.envelope, () => sync());
		return;
	}
	state.syncStuck = true;
	const came = added ? `${added} card${added === 1 ? " is" : "s are"} back${state.cardsToCome ? `, ${state.cardsToCome} to come` : ""}. ` : "";
	toast(`${came}${isNetworkError(e) ? "The internet dropped" : "Google Drive stopped partway"}. Your cards are safe. Keep the app open and it tries again`, 9000);
}

/** The placeholder cards give way to the notes (or to the empty thread if there are none). */
function stopLoadingNotes() {
	if (!state.loadingNotes) return;
	state.loadingNotes = false;
	renderThread();
}

export function initAccount() {
	avatarImgs.forEach((img, i) =>
		img.addEventListener("error", () => {
			img.hidden = true;
			avatarLetters[i].hidden = false;
		}),
	);

	toggleDrive.addEventListener("click", async () => {
		if (state.driveBackup) {
			state.driveBackup = false;
			await db.setSetting("driveBackup", false);
			renderData();
			return;
		}
		toggleDrive.disabled = true;
		await signInWithGoogle();
		toggleDrive.disabled = false;
		renderData();
	});
	profileLogin.addEventListener("click", async () => {
		if (state.googleLinked && !state.needsSignIn) {
			go("profile/logout");
			return;
		}
		profileLogin.disabled = true;
		await signInWithGoogle();
		profileLogin.disabled = false;
		renderProfile();
		renderData();
	});
}
