// Start-up: loads what's saved, shows the notes, picks up a share or a
// return from Google's sign-in, and starts syncing.
import { noted, report } from "../models/problems.js";
import { hasPendingWrites, isWriteFailure } from "../models/persistence.js";
import { cv } from "../models/canvas-session.js";
import { parkedEdits } from "../models/composer-session.js";
import { log } from "../models/telemetry.js";
import { startReminderClock } from "./reminder-clock.js";
import { loadDrafts } from "../models/drafts.js";
import { registerSW } from "virtual:pwa-register";
import * as att from "../models/attachments.js";
import { db } from "../models/db.js";
import { childDrafts, session } from "../models/reader-session.js";
import * as rem from "../models/reminders.js";
import { normalizeBoxes } from "../models/shelf.js";
import { normalizeIndexes } from "../models/index-rules.js";
import { state } from "../models/state.js";
import { normalizeTrash } from "../models/trash.js";
import * as bio from "../services/biometric.js";
import { hasRefreshToken, isSignInReturn } from "../services/google/auth.js";
import { firecrawlSince } from "../services/link-cards/firecrawl.js";
import { setAvatar } from "../views/avatar.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { refreshCollapsedHint } from "../views/composer/composer.js";
import { editor } from "../views/composer/elements.js";
import { lockWall } from "../views/elements.js";
import { renderProfile } from "../views/settings/profile.js";
import { renderThread } from "../views/thread/thread.js";
import { restoreDraft, resumeGoogleSignIn } from "./account.js";
import { resolvePendingArticles } from "./link-cards.js";
import { BIO_UNLOCKED_KEY } from "./lock.js";
import { warmNewestCards } from "./offline-cards.js";
import { refreshFromDrive } from "./pull-to-sync.js";
import { renderRoute } from "./route.js";
import { saveSharedNote } from "./share-target.js";
import { loadSyncedSettings } from "../models/synced-settings.js";
import { applyDisplay, readDisplaySettings } from "./settings-sync.js";
import { sync, syncRun } from "./sync.js";
import { setPhrase } from "../views/door.js";
import { showStorageError } from "./storage-error.js";

async function loadState() {
	await db.packHistories().then((count) => count && log("Storage", `Old versions of ${count} card${count === 1 ? "" : "s"} made smaller`), noted("Old versions of your cards could not be made smaller", { part: "Storage" }));
	// The notes, and one read for every setting, side by side.
	const [notes, settings] = await Promise.all([db.allNotes(), db.allSettings()]);
	const setting = (key, fallback) => (settings.has(key) ? settings.get(key) : fallback);
	state.notes = notes;
	loadSyncedSettings(settings);
	state.deleted = setting("deleted", {});
	state.trash = normalizeTrash(setting("trash", []), { check: false });
	state.boxes = normalizeBoxes(setting("boxes", []));
	state.indexes = normalizeIndexes(setting("indexes", []));
	state.indexDismissed = setting("indexDismissed", {}) || {};
	state.name = setting("name", "");
	state.driveBackup = setting("driveBackup", false);
	state.pendingBackup = setting("pendingBackup", false);
	state.synced = setting("synced", null);
	state.dashNoticeSeen = setting("dashNoticeSeen", false);
	state.googleLinked = setting("googleLinked", false);
	state.remoteSeen = setting("remoteSeen", "");
	state.biometricEnabled = setting("biometricEnabled", false);
	readDisplaySettings(setting);
	state.draft.files = att.normalizeAttachments(setting("draftFiles", []));
	loadDrafts(setting);
	state.usageByDevice = setting("usageByDevice", {}) || {};
	state.bioSupported = await bio.isSupported();
	await rem.loadReminders();
	await import("./home-backgrounds.js").then((m) => m.startBackgroundSession());
	applyDisplay();
}

/** No autosave or sync is in flight, so a reload loses nothing. */
const isSaved = () => !session.annotationTimer && !session.annotationFailed && !session.commentFailed && !cv.unsaved && !parkedEdits.size && !childDrafts.size && !hasPendingWrites();
// A sync running is no reason to stop a reload: what it sends is already kept on the
// device and goes up on the next open. Only the quiet update waits for it.
const isSettled = () => isSaved() && !syncRun;
/** A new version reloads the page, so on its own it waits until nobody's looking and nothing is unsaved. */
const isQuiet = () => document.hidden && !editor.classList.contains("editor--open") && isSettled();

// Developer > Recovery's Restart (an "sy-restart" event): the page loads again
// once nothing is left unsaved, as an update does. Never over the editor:
// what's typed there doesn't survive a reload. A save that takes too long
// leaves the app as it is.
document.addEventListener("sy-restart", async () => {
	if (editor.classList.contains("editor--open")) {
		toast("Close the note you're writing first");
		return;
	}
	document.dispatchEvent(new Event("sy-flush-editors"));
	const until = Date.now() + 5000;
	while (!isSaved()) {
		if (Date.now() > until) {
			toast("Still saving. Try again in a moment");
			return;
		}
		await new Promise((done) => setTimeout(done, 200));
	}
	location.reload();
});

const UPDATE_CHECK_MS = 30 * 60 * 1000;

function startServiceWorker() {
	let waiting = false;
	let dismissed = false;
	const bar = document.getElementById("update-bar");
	const go = document.getElementById("update-go");
	// Never over the editor: what's typed there doesn't survive a reload.
	const showBar = () => (bar.hidden = !waiting || dismissed || editor.classList.contains("editor--open"));
	const update = registerSW({
		immediate: true,
		onNeedRefresh: () => {
			waiting = true;
			showBar();
		},
		// An app left open for days still hears about new versions.
		onRegisteredSW: (_url, reg) => {
			if (!reg) return;
			const check = () => navigator.onLine && reg.update().catch(noted("The app could not look for a new version of itself", { part: "Update" }));
			setInterval(check, UPDATE_CHECK_MS);
			document.addEventListener("visibilitychange", () => !document.hidden && check());
		},
	});
	// The plugin only reloads when this page was already controlled at load
	// (not on a first visit), so reload ourselves once the new version takes over.
	const apply = () => {
		navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
		update();
	};
	new MutationObserver(showBar).observe(editor, { attributes: true, attributeFilter: ["class"] });
	go.addEventListener("click", () => {
		go.disabled = true;
		go.textContent = "Saving first…";
 document.dispatchEvent(new Event("sy-flush-editors"));
		// Let an autosave or sync finish, but never wait more than a few seconds.
		const until = Date.now() + 5000;
		const run = () => {
 if (isSettled()) return apply();
 if (Date.now() > until) { go.disabled = false; go.textContent = "Try refresh again"; return; }
 setTimeout(run, 200);
 };
		run();
	});
	document.getElementById("update-x").addEventListener("click", () => {
		dismissed = true;
		showBar();
	});
	document.addEventListener("visibilitychange", () => {
		if (waiting && isQuiet()) apply();
	});
}

export async function boot() {
	await loadState();
	// Links saved from now on may use Firecrawl; older ones never do.
	await firecrawlSince();
	// Linked before, but no refresh token on this device (e.g. signed in with
	// the old 1-hour flow): getAccessToken() would throw needs_sign_in.
	state.needsSignIn = state.googleLinked && !hasRefreshToken();
	restoreDraft(); // a draft parked before the trip to Google's sign-in
	setAvatar();
	setPhrase(); // the doorway's words, now that the name is known
	refreshCollapsedHint();
	renderProfile();
	// Nothing here yet but notes are coming from Drive: placeholder cards, not "Start writing".
	const signInReturn = isSignInReturn();
	state.loadingNotes = !state.notes.length && navigator.onLine && (signInReturn || state.driveBackup);
	renderThread();
	state.ready = true;
	await renderRoute();
	saveSharedNote();
	resolvePendingArticles();
	startReminderClock();
	// Coming back from Google's sign-in syncs as part of connecting; any
	// other fresh open refreshes from Drive (with the pull-to-sync spinner)
	// to pick up what was saved on other devices.
	resumeGoogleSignIn()
		.then((wasSignIn) => {
			if (wasSignIn) return;
			if (state.driveBackup && navigator.onLine) return refreshFromDrive({ onOpen: true });
			return sync();
		})
		.catch((e) => { report("The first sync after opening the app did not finish", e, { part: "Sync" }); state.syncStuck = true; }).finally(stopLoadingNotes);
	startServiceWorker();
	// Ask the browser not to clear this site's storage when space runs low.
	if (state.notes.length) navigator.storage?.persist?.().catch(noted("The browser did not answer about keeping your cards safe from its clean-up", { part: "Storage" }));
	warmNewestCards();
	const alreadyUnlocked = sessionStorage.getItem(BIO_UNLOCKED_KEY) === "1";
	if (state.biometricEnabled && state.bioSupported && !alreadyUnlocked) lockWall.hidden = false;
}

function stopLoadingNotes() {
	if (!state.loadingNotes) return;
	state.loadingNotes = false;
	if (!state.notes.length) renderThread();
}

/** The app couldn't open: say why and offer a way out (controllers/storage-error.js). */
export function showBootError(err) {
	report("The app could not open your cards", err, { part: "Opening the app" });
	showStorageError(err);
}

export function initApp() {
 window.addEventListener("unhandledrejection", (event) => {
  if (!isWriteFailure(event.reason)) return;
  event.preventDefault(); report("A change could not be saved", event.reason, { part: "Saving" }); toast("That change wasn't saved. Please try it again");
 });
 window.addEventListener("beforeunload", (e) => { if (!isSaved()) { e.preventDefault(); e.returnValue = ""; } });
	// The database is upgrading (models/db.js) but another open copy of the app on the
	// old version is holding it; nothing can load or save until that copy closes.
	window.addEventListener("sy-db-blocked", () => {
		report("The app is waiting to update where it keeps your cards", null, { level: "warn", part: "Storage", why: "It is still open in another tab or window.", next: "Close the other tabs, then reload." });
		showSheet({
			title: "Close your other tabs",
			text: "Sincerely Yours is updating, and it is still open in another tab or window. Close the others, then reload this one.",
			actions: [{ label: "Reload", style: "white", onClick: () => location.reload() }],
		});
	});
}
