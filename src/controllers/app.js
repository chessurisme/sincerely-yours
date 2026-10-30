// Start-up: loads what's saved, shows the notes, picks up a share or a
// return from Google's sign-in, and starts syncing.
import { registerSW } from "virtual:pwa-register";
import * as att from "../models/attachments.js";
import { db } from "../models/db.js";
import { normalizeTextSize } from "../models/display.js";
import { session } from "../models/reader-session.js";
import * as rem from "../models/reminders.js";
import { normalizeBoxes } from "../models/shelf.js";
import { state } from "../models/state.js";
import * as bio from "../services/biometric.js";
import { hasRefreshToken } from "../services/google/auth.js";
import { firecrawlSince } from "../services/link-cards/firecrawl.js";
import { setAvatar } from "../views/avatar.js";
import { showSheet } from "../views/components/sheet.js";
import { refreshCollapsedHint } from "../views/composer/composer.js";
import { editor } from "../views/composer/elements.js";
import { lockWall } from "../views/elements.js";
import { applyBlocks, applyTextSize, applyTheme } from "../views/settings/display.js";
import { renderProfile } from "../views/settings/profile.js";
import { renderThread } from "../views/thread/thread.js";
import { restoreDraft, resumeGoogleSignIn } from "./account.js";
import { resolvePendingArticles } from "./link-cards.js";
import { BIO_UNLOCKED_KEY } from "./lock.js";
import { warmNewestCards } from "./offline-cards.js";
import { refreshFromDrive } from "./pull-to-sync.js";
import { renderRoute } from "./router.js";
import { saveSharedNote } from "./share-target.js";
import { sync, syncRun } from "./sync.js";

async function loadState() {
	state.notes = await db.allNotes();
	state.deleted = await db.getSetting("deleted", {});
	state.boxes = normalizeBoxes(await db.getSetting("boxes", []));
	state.name = await db.getSetting("name", "");
	state.driveBackup = await db.getSetting("driveBackup", false);
	state.pendingBackup = await db.getSetting("pendingBackup", false);
	state.synced = await db.getSetting("synced", null);
	state.dashNoticeSeen = await db.getSetting("dashNoticeSeen", false);
	state.googleLinked = await db.getSetting("googleLinked", false);
	state.remoteSeen = await db.getSetting("remoteSeen", "");
	state.avatar = await db.getSetting("avatar", "");
	state.biometricEnabled = await db.getSetting("biometricEnabled", false);
	state.theme = await db.getSetting("theme", "system");
	state.textSize = normalizeTextSize(await db.getSetting("textSize", "1"));
	state.showDates = await db.getSetting("showDates", true);
	state.boardHidden = (await db.getSetting("boardHidden", false)) === true;
	// Pins start hidden; the eye beside them shows them.
	state.pinsHidden = (await db.getSetting("pinsHidden", true)) !== false;
	state.readerNotesHidden = await db.getSetting("readerNotesHidden", false);
	state.wrap = await db.getSetting("wrap", false);
	const columns = await db.getSetting("columns", 3);
	state.columns = [3, 4, 5].includes(columns) ? columns : 3;
	state.draft.files = att.normalizeAttachments(await db.getSetting("draftFiles", []));
	state.bioSupported = await bio.isSupported();
	await rem.loadReminders();
	applyTheme();
	applyTextSize();
	applyBlocks();
}

/** A new version reloads the page, so it waits until nobody's looking and nothing is unsaved. */
const isQuiet = () => document.hidden && !editor.classList.contains("editor--open") && !session.annotationTimer && !session.editTimer && !syncRun;

function startServiceWorker() {
	let waiting = false;
	const update = registerSW({ immediate: true, onNeedRefresh: () => (waiting = true) });
	document.addEventListener("visibilitychange", () => {
		if (waiting && isQuiet()) update();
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
	refreshCollapsedHint();
	renderProfile();
	renderThread();
	renderRoute();
	saveSharedNote();
	resolvePendingArticles();
	rem.startClock();
	// Coming back from Google's sign-in syncs as part of connecting; any
	// other fresh open refreshes from Drive (with the pull-to-sync spinner)
	// to pick up what was saved on other devices.
	resumeGoogleSignIn().then((wasSignIn) => {
		if (wasSignIn) return;
		if (state.driveBackup && navigator.onLine) refreshFromDrive({ onOpen: true });
		else sync();
	});
	startServiceWorker();
	// Ask the browser not to clear this site's storage when space runs low.
	if (state.notes.length) navigator.storage?.persist?.().catch(() => {});
	warmNewestCards();
	const alreadyUnlocked = sessionStorage.getItem(BIO_UNLOCKED_KEY) === "1";
	if (state.biometricEnabled && state.bioSupported && !alreadyUnlocked) lockWall.hidden = false;
}

export function initApp() {
	// The database is upgrading (models/db.js) but another open copy of the app on the
	// old version is holding it; nothing can load or save until that copy closes.
	window.addEventListener("sy-db-blocked", () => {
		showSheet({
			title: "Close your other tabs",
			text: "Sincerely Yours is updating, and it is still open in another tab or window. Close the others, then reload this one.",
			actions: [{ label: "Reload", style: "white", onClick: () => location.reload() }],
		});
	});
}
