// Sync to Drive on every save (when online); queue when offline.
//
// Each sync pulls the Drive copy, merges it (latest change per note wins) and
// pushes the result back if Drive is behind. That way two devices saving to
// the same backup never overwrite each other's notes.
import { report } from "../models/problems.js";
import { payload } from "../models/backup.js";
import { db, onSyncedSettingChange } from "../models/db.js";
import { mergeRemote, takePart } from "../models/merge.js";
import { state } from "../models/state.js";
import { log, metric, startTrace } from "../models/telemetry.js";
import { recordSynced, syncSnapshot } from "../models/sync-status.js";
import { heldSince, letGo, stillTheirs } from "../models/live-held.js";
import { LAZY_KEYS, LAZY_MS, dirtyTracker, driveDiffers } from "../models/sync-plan.js";
import { collectBackupFiles, driveMoved, isNeedsSignIn, isNetworkError, listAhead, pullRemote, pushBackup, pushFiles, remoteVersion, seenRemote } from "../services/drive-sync.js";
import { LockedBackupError, finishBackupMigration } from "../services/backup-crypto.js";
import { askBackupPassword } from "./settings/backup-password.js";
import { isSignedIn } from "../services/google/auth.js";
import { toast } from "../views/components/sheet.js";
import { paintSyncMarks } from "../views/offline.js";
import { renderThread } from "../views/thread/thread.js";
import { markArriving } from "../views/thread/arrivals.js";
import { hideIncoming, showIncoming } from "../views/incoming.js";
import { fetchFiles } from "./file-restore.js";
import { setOffline } from "./network.js";
import { readServerTime } from "../services/clock.js";
import { warmNewestCards } from "./offline-cards.js";
import { explainDashes } from "./offline-notice.js";
import { paintBackupStatus } from "./settings/backup-status.js";
import { renderData } from "./settings/data-page.js";
import { showSignInNeeded } from "./sign-in-needed.js";

const RETRY_MS = 60 * 1000;
// A sync that finds Drive changed under it runs again, this many times at most (then the next save or pull does).
const MAX_RUNS = 3;
// Coming back to the app syncs at most this often (switching tabs fires it again and again).
const FOREGROUND_GAP_MS = 30 * 1000;
// While the app is open and in front, Drive is asked this often whether another device saved something
// (two small listings, no download), so new cards come in without a reload.
const WATCH_MS = 60 * 1000;
// While the live line to the other devices is open (controllers/live-sync.js), they say when
// they saved: Drive is only looked at this often, in case a ping went missing.
const LIVE_WATCH_MS = 5 * 60 * 1000;
let lastStartedAt = 0;
// controllers/live-sync.js, once loaded (startLiveSync).
let live = null;

export let syncTimer = 0;
let syncTimerAt = 0;
// Counts every local change, so a sync only clears "pending" for what it uploaded (models/sync-plan.js).
const dirty = dirtyTracker();
export let syncRun = null;
let syncAgain = false;

/** Queue local changes for Drive. Saves, deletes, date changes and
 *  checkbox ticks sync right away ({ now: true }); a change that lands
 *  mid-sync just makes that sync run once more. A `lazy` change (where
 *  you are in a PDF) waits for the next sync, or LAZY_MS at most, and never
 *  makes a running sync go round again. */
export async function markDirty({ now = false, lazy = false } = {}) {
	dirty.mark({ lazy });
	if (!state.pendingBackup) {
		state.pendingBackup = true;
		await db.setSetting("pendingBackup", true);
		paintBackupStatus();
	}
	scheduleSync(lazy ? LAZY_MS : now ? 0 : 1200, { soonest: lazy });
	// The other open devices get it at once (a lazy change waits for the sync).
	if (!lazy) live?.changed();
	paintSyncMarks();
	explainDashes();
}

/** A sync in `ms`. `soonest`: only if none is due sooner (a lazy change never puts one off). */
function scheduleSync(ms, { soonest = false } = {}) {
	const at = Date.now() + ms;
	if (soonest && syncTimer && syncTimerAt <= at) return;
	clearTimeout(syncTimer);
	syncTimerAt = at;
	syncTimer = setTimeout(() => {
		syncTimer = 0;
		sync();
	}, ms);
}

/** Resolves to { ok, changed }, with the `problem` (models/problems.js) when it failed. Runs one at a time; a call that arrives
 *  mid-sync waits for it and then runs once more. */
export function sync() {
	if (syncRun) {
		syncAgain = true;
		return syncRun;
	}
	const run = async () => {
		let result;
		let runs = 0;
		do {
			syncAgain = false;
			result = await syncOnce();
			runs++;
		} while (syncAgain && runs < MAX_RUNS);
		return result;
	};
	syncRun = (navigator.locks ? navigator.locks.request("sincerely-yours-sync", run) : run()).finally(() => {
		syncRun = null;
		state.syncing = false;
		paintBackupStatus();
	});
	// Security & Data and Recovery say so while it runs. Off or offline, nothing runs.
	state.syncing = state.driveBackup && navigator.onLine;
	paintBackupStatus();
	return syncRun;
}

async function syncOnce() {
	if (!state.driveBackup || !navigator.onLine) {
		renderData();
		return { ok: false, changed: 0 };
	}
	lastStartedAt = Date.now();
	let changed = 0;
	const dashed = paintSyncMarks();
	// One trace per sync for the Debug page; its correlation id ties its logs together.
	const trace = startTrace("Sync", { tag: "Synchronizer" });
	const tlog = (msg, level = "info") => log("Synchronizer", msg, { cid: trace.cid, level });
	try {
		tlog(`Checking changes since ${state.remoteSeen ? Date.parse(state.remoteSeen) * 1e6 : "the start"}`, "routine");
		// This runs unattended and never shows Google's UI: tokens renew
		// quietly through /api/google-token. If that is no longer possible it
		// throws "needs_sign_in" and local changes stay queued until sign-in.
		let endSpan = trace.span("Pull from Drive");
		// Cards made on another device show as a fetching card while they download (views/incoming.js).
		const remote = await pullRemote({ onIncoming: (ids) => showIncoming(ids.length) });
		endSpan();
		const ahead = listAhead({ volumes: state.pendingBackup });
		let remoteStale = true;
		if (remote === "same") remoteStale = false;
		else if (remote) {
			endSpan = trace.span("Merge");
			// Cards saved on another device since the last sync: each shows first as a
			// faux card where it lands (views/thread/arrivals.js). Not a first restore.
			const had = new Set(state.notes.map((n) => n.id));
			// The server's time first: no delete marker may be later than it (models/clock.js).
			await readServerTime();
			const merged = await mergeRemote(remote, { confirmLoss });
				({ changed, remoteStale } = merged);
				if (merged.settingsKeys.length) window.dispatchEvent(new CustomEvent("sy-settings-synced", { detail: merged.settingsKeys }));
			if (had.size) markArriving(state.notes.filter((n) => !had.has(n.id)).map((n) => n.id));
			// A backup with its cards still in one file: send it up again, in volumes.
			if (remote.legacy || remote.unpacked) remoteStale = true;
			endSpan();
		}
		// What was asked for through the Extensions API waits on Drive: made here
		// now, and sent up with the backup below (controllers/api-inbox.js).
		let inbox = null;
		try {
			// Loaded here, not with the app: it is only needed once a sync runs.
			const { takeInApiChanges } = await import("./api-inbox.js");
			inbox = await takeInApiChanges({ listing: ahead.ops });
		} catch (e) {
			if (isNeedsSignIn(e)) throw e;
			report("Changes sent by apps or agents could not be read", e, { level: "warn", part: "Sync", cid: trace.cid });
		}
		if (inbox && inbox.changed) {
			changed += inbox.changed;
			remoteStale = true;
			markArriving(inbox.arrived);
		}
		tlog(changed ? `${changed} change${changed === 1 ? "" : "s"} came in` : "No changes", changed ? "info" : "routine");
		// Notes first: show what came in before any file moves.
		if (changed) {
			renderThread({ keepScroll: true });
			// An open Index page shows what came in too, cards and Indexes (controllers/indexes.js).
			window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added: 0 } }));
		}
		hideIncoming();
		// Files go up before the notes that point at them, so another device
		// never sees a note whose file isn't on Drive for longer than a sync.
		// Read before the cards are: one that comes in live after this waits for the next sync.
		const held = await heldSince();
		const backupData = payload();
		const backupGen = dirty.snapshot();
		let missing = [];
		let filesUp = true;
		let uploaded = false;
		const endFiles = trace.span("Upload files");
		try {
			missing = await pushFiles(backupData, { listing: inbox ? null : ahead.files });
			filesUp = missing.complete !== false;
			endFiles();
		} catch (e) {
			endFiles(false);
			if (isNeedsSignIn(e)) throw e;
			/* the notes still sync; files are tried again next time */
			filesUp = false;
			report("Your pictures and files could not go up to Google Drive", e, { part: "Sync", cid: trace.cid });
		}
		let snapshot;
		if (!filesUp && await db.getSetting("backupFileMigration", false)) throw new Error("The backup lock change is waiting for all attachment files. Restore the missing files and retry.");
		// Sent up for a local change, files that went up, a first backup, an old one-file
		// backup or Extensions API changes (their files go once the backup holds them).
		let upload = !!(state.pendingBackup || missing.changed || !remote || remote.legacy || remote.unpacked || (inbox && inbox.changed));
		// Cards another device sent live: it puts them on Drive itself. Drive still lacks them
		// after two minutes (it was closed, say): this device does (models/live-held.js).
		// An API change sent live: no other device puts that up, and its file goes once Drive has it.
		const theirs = !inbox && stillTheirs(held);
		if (held && (inbox || (!theirs && remote === "same"))) upload = true;
		let driveHasAll = remote !== "same" && !remoteStale;
		// Only the merge asks: Drive is checked first, in the merge's own terms, so
		// a difference in how something is written doesn't send the backup every sync.
		if (!upload && remoteStale && !theirs) {
			const behind = remote === "same" ? "cards" : driveDiffers(backupData, remote);
			if (behind) {
				upload = true;
				tlog(`Drive is behind on its ${behind}`, "routine");
			} else {
				driveHasAll = true;
				tlog("Drive already holds all of this; nothing sent", "routine");
			}
		}
		if (upload) {
			// Another device may have uploaded since this sync pulled: pushBackup checks that just
			// before it writes (412 below). With no backup there yet, there is no tag to check.
			if (!remote && (await remoteVersion()) !== null) {
				tlog("Drive changed during this sync; syncing again", "warn");
				syncAgain = true;
				trace.end(false, "Drive changed; syncing again");
				renderData();
				return { ok: false, changed };
			}
			// The snapshot and the upload are taken at the same moment, so they match.
			snapshot = syncSnapshot(backupData.notes);
			const endPush = trace.span("Upload backup");
			const saved = await pushBackup(backupData, {
				fileRefs: missing.refs,
				volumeFiles: ahead.volumes,
				// The other open devices fetch it now. API changes still have their files on Drive:
				// another device would make them again, so then "ready" waits for the clean-up.
				onSaved: () => {
					if (!inbox) live?.ready();
				},
			});
			endPush();
			uploaded = true;
			tlog("Backup uploaded", "routine");
			await seenRemote(saved && saved.modifiedTime);
			if (filesUp) dirty.uploaded(backupGen);
			if (dirty.since(backupGen).clean && filesUp) {
				state.pendingBackup = false;
				await db.setSetting("pendingBackup", false);
			}
		} else {
			// Nothing was waiting: Drive holds every change made before this sync began.
			dirty.uploaded(backupGen);
			snapshot = syncSnapshot(backupData.notes);
			if (remote && remote !== "same") await seenRemote(remote.modifiedTime);
		}
		if (filesUp) { await collectBackupFiles(); await finishBackupMigration(); }
		// The backup holds them now: the waiting files can go.
		if (inbox) {
			await inbox.clear();
			if (uploaded) live?.ready();
			// A link that came in alone becomes a card (controllers/link-cards.js).
			if (inbox.arrived.length) import("./link-cards.js").then((m) => m.resolvePendingArticles());
		}
		// A change that came in while this ran: an urgent one goes up now, a lazy one keeps its timer.
		if (dirty.since(backupGen).again) syncAgain = true;
		if (uploaded || driveHasAll) await letGo(held);
		await recordSynced(snapshot, { keepFiles: !filesUp });
		state.syncStuck = !filesUp;
		state.syncWaits = "";
		state.cardsToCome = 0;
		setOffline(false);
		if (dashed && !paintSyncMarks()) toast("Everything you saved offline is on Google Drive now");
		// Files this device lacks come down in the background; the next sync
		// (a save, say) doesn't wait for them.
		fetchFiles(missing);
		warmNewestCards();
		// For Security & Data: when the backup last went up.
		if (filesUp) await db.setSetting("lastBackupAt", new Date().toISOString());
		window.dispatchEvent(new Event("sy-backup-done"));
		live?.synced();
		renderData();
		metric("Sync ok", filesUp ? 1 : 0);
			metric("Notes sync ok", 1);
			metric("Files sync ok", filesUp ? 1 : 0);
		trace.end(true, `${changed} in`, { quiet: !changed });
		return { ok: filesUp, changed };
	} catch (e) {
		hideIncoming();
		// Waiting for the person to say whether many deleted cards should go here too: nothing was written.
		if (e?.code === "LOSS_PAUSED") {
			state.syncWaits = "loss";
			tlog("Waiting for an answer before cards are removed from this device", "warn");
			trace.end(false, "Waiting for an answer");
			renderData();
			return { ok: false, changed };
		}
		// Another device wrote first: not a failure, this sync just runs again and merges it.
		if (e?.code === 412) {
			syncAgain = true;
			state.pendingBackup = true;
			tlog("Drive changed during this sync; syncing again", "warn");
			trace.end(false, "Drive changed; syncing again");
			renderData();
			return { ok: false, changed };
		}
		changed += await keepPart(e);
		// Stay pending; we'll try again when back online, on the next save or pull.
		if (isNeedsSignIn(e)) showSignInNeeded();
		// Locked with a password on another device: ask for it, then sync again.
		else if (e instanceof LockedBackupError) {
			state.syncWaits = "locked";
			askBackupPassword(e.envelope, () => sync());
		}
		else if (isNetworkError(e)) setOffline(true);
		else state.syncStuck = true;
		const problem = report("The sync with Google Drive did not finish", e, { part: "Sync", cid: trace.cid });
		metric("Sync ok", 0);
		trace.end(false, problem.why);
		paintSyncMarks();
		renderData();
		return { ok: false, changed, problem };
	}
}
/** Puts in the cards that came down before a pull failed, and shows them. Resolves how many. */
export async function keepPart(e) {
	if (!e?.part) return 0;
	state.cardsToCome = e.part.left;
	let added = 0;
	try {
		const taken = await takePart(e.part);
		added = taken.added;
		state.cardsToCome += taken.held;
	} catch (error) {
		// Nothing is lost: the next sync brings them again.
		report("The cards that came in could not be saved on this device", error, { part: "Restore" });
	}
	if (added) {
		state.loadingNotes = false;
		renderThread({ keepScroll: true });
		log("Synchronizer", `${added} cards came in before the sync stopped; ${state.cardsToCome} still to come`, { level: "warn" });
	}
	return added;
}

/** Asks before a merge takes many cards off this device (controllers/loss-guard.js, loaded when needed). */
export async function confirmLoss(loss) {
	const { askAboutLoss } = await import("./loss-guard.js");
	return askAboutLoss(loss);
}

/** Syncs when Drive has moved on: a card saved on another device comes in while the app stays open. */
async function watchDrive() {
	if (!state.driveBackup || !navigator.onLine || document.hidden || !isSignedIn() || syncRun) return;
	if (Date.now() - lastStartedAt < WATCH_MS / 2) return;
	if (live?.liveOpen() && Date.now() - lastStartedAt < LIVE_WATCH_MS) return;
	try {
		if (await driveMoved(await db.getSetting("apiOpsDone", []))) sync();
	} catch (e) {
		report("The app could not check Google Drive for new cards", e, { level: "warn", part: "Sync" });
		// No network or no sign-in: the next save, the retry timer or coming back tries again.
	}
}

/** Opens the live line to the person's other devices (controllers/live-sync.js). After boot: not needed to open the app. */
export function startLiveSync() {
	if (live) return;
	import("./live-sync.js")
		.then((m) => {
			live = m;
			return m.startLive({ sync });
		})
		.catch((e) => {
			report("Live sync between your devices did not start", e, { level: "warn", part: "Sync" });
			/* no live line: the minute's look at Drive still runs */
		});
}

export function initSync() {
	// A setting that syncs (callout presets, Canvas components, the theme…) changed here: send it up.
	onSyncedSettingChange((key) => markDirty({ lazy: LAZY_KEYS.has(key) }));
	window.addEventListener("online", sync);
	window.addEventListener("sy-network", () => {
		paintSyncMarks();
		renderData();
	});
	// Wi-Fi with no internet behind it never says when it's back: keep asking
	// while something is waiting.
	setInterval(() => {
		if (state.driveBackup && navigator.onLine && !document.hidden && isSignedIn() && (state.offline || state.syncStuck || (state.pendingBackup && dirty.urgentWaiting()))) sync();
	}, RETRY_MS);
	setInterval(watchDrive, WATCH_MS);
	// Coming back to the app (switching tabs, reopening the PWA) picks up changes
	// made on other devices.
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible" && isSignedIn() && Date.now() - lastStartedAt > FOREGROUND_GAP_MS) sync();
	});
}
