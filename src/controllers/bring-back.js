// Bring back deleted cards: from this device's daily copies
// (models/daily-copies.js), or from the old files still on Google Drive
// (services/drive-download.js: rescueDriveArchive). Opened from Settings >
// Data, the Trash and the Developer page; loaded on first use.
//
// Cards brought back get a fresh updatedAt (boxes too), so they are newer
// than the delete markers on Drive and on other devices, and the next sync
// keeps them everywhere instead of deleting them again.
import { listCopies, missingFrom } from "../models/daily-copies.js";
import { afterMarks } from "../models/merge-guard.js";
import { restoreBackup } from "../models/restore.js";
import { state } from "../models/state.js";
import { LockedBackupError } from "../services/backup-crypto.js";
import { isSignedIn } from "../services/google/auth.js";
import { dayKey } from "../utils/dates.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function saveZip(blob, name) {
	const url = URL.createObjectURL(blob);
	const a = Object.assign(document.createElement("a"), { href: url, download: name });
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function afterRestore(result, where) {
	renderThread();
	markDirty({ now: true });
	window.dispatchEvent(new CustomEvent("sy-settings-synced", { detail: result.settings }));
	showSheet({
		title: `${plural(result.added, "card")} ${result.added === 1 ? "is" : "are"} back`,
		text: `From ${where}. ${state.driveBackup ? "They go up to Google Drive with the next sync, and back to your other devices." : "Turn Google Drive backup on again (Settings > Data) so they are saved there too."}`,
		actions: [{ label: "OK", style: "dark" }],
	});
}

/** Puts back a daily copy's missing cards. */
async function fromCopy(copy) {
	try {
		const { notes, boxes } = await missingFrom(copy.id);
		if (!notes.length && !boxes.length) {
			toast("Every card in that copy is here already");
			return;
		}
		const now = afterMarks(state.deleted);
		const data = { notes: notes.map((n) => ({ ...n, updatedAt: now })), boxes: boxes.map((b) => ({ ...b, updatedAt: now })), deleted: {}, trash: [], settings: {}, name: "" };
		afterRestore(await restoreBackup({ data, files: [] }), `the copy of ${when(copy.at)}`);
	} catch (e) {
		showSheet({ title: "They weren't brought back", text: e.message || "Something went wrong. Nothing was changed.", actions: [{ label: "OK", style: "dark" }] });
	}
}

const when = (at) => new Date(at).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The sheet: one row per daily copy, and Google Drive. */
export async function openBringBack() {
	const copies = await listCopies().catch(() => []);
	const content = document.createElement("div");
	content.className = "bring-back";
	const list = document.createElement("ul");
	list.className = "rows";
	for (const copy of copies) {
		const li = document.createElement("li");
		const b = document.createElement("button");
		b.type = "button";
		b.className = "row";
		const label = Object.assign(document.createElement("span"), { className: "row__label", textContent: when(copy.at) });
		const value = Object.assign(document.createElement("span"), { className: "row__value", textContent: `${plural(copy.cards, "card")}${copy.trash ? ` · ${copy.trash} in Trash` : ""}` });
		b.append(label, value);
		b.addEventListener("click", () => {
			hideSheet(false, true);
			fromCopy(copy);
		});
		li.append(b);
		list.append(li);
	}
	const drive = document.createElement("button");
	drive.type = "button";
	drive.className = "btn btn--outline";
	drive.textContent = "Look on Google Drive";
	drive.addEventListener("click", () => {
		hideSheet(false, true);
		rescueFromDrive();
	});
	if (copies.length) content.append(list);
	content.append(drive);
	showSheet({
		title: "Bring back deleted cards",
		text: copies.length
			? "This device keeps a copy of your cards each day, for a week. Pick one: the cards in it that aren't here now come back. Nothing here is removed. Or look in the old files on Google Drive, which are kept 30 days after cards leave."
			: "This device has no daily copies yet. Look in the old files on Google Drive, which are kept 30 days after cards leave.",
		content,
	});
}

let rescuing = false;

/**
 * Gathers the deleted cards still on Drive, saves them as a recovery ZIP
 * first, so they are safe on the computer whatever happens next, then offers
 * to bring them back here.
 */
export async function rescueFromDrive() {
	if (rescuing) return;
	if (!isSignedIn()) return toast("Sign in with Google first (Profile > Log-in/Sign up)", 4000);
	if (!navigator.onLine) return toast("You're offline");
	rescuing = true;
	const ui = showSheet({ title: "Looking for your cards", text: "Reading Google Drive…", progress: true, dismissible: false });
	let found;
	try {
		const { rescueDriveArchive } = await import("../services/drive-download.js");
		found = await rescueDriveArchive((step, done, total) => {
			if (!total) return;
			ui.setProgress(step === "cards" ? (done / total) * 0.3 : 0.3 + (done / total) * 0.7);
			ui.update(step === "cards" ? `Reading cards: ${done} of ${total} files` : `Pictures and files: ${done} of ${total}`);
		});
	} catch (e) {
		const why = e instanceof LockedBackupError ? "The backup is locked. Turn Drive backup on once and type its password, then try again." : e?.message === "needs_sign_in" ? "Google needs you to sign in again (Profile > Log-in/Sign up)." : "Google Drive couldn't be read just now. Nothing was changed. Try again in a moment.";
		showSheet({ title: "The search stopped", text: why, actions: [{ label: "OK", style: "dark" }] });
		return;
	} finally {
		rescuing = false;
	}
	if (!found.cards) {
		showSheet({ title: "No cards were found", text: "Google Drive has no old cards left to bring back.", actions: [{ label: "OK", style: "dark" }] });
		return;
	}
	saveZip(found.blob, `sincerely-yours-rescue-${dayKey(new Date())}.zip`);
	const what = `${plural(found.cards, "card")} and ${plural(found.files, "file")}`;
	const lost = [found.missing ? `${plural(found.missing, "file")} ${found.missing === 1 ? "was" : "were"} already gone, so this can't be brought back here; keep the download.` : "", found.unread ? `${plural(found.unread, "old file")} couldn't be opened.` : ""].filter(Boolean).join(" ");
	showSheet({
		title: `Found ${what}`,
		text: `They are saved in your Downloads as a recovery file. ${lost || "Bring them back now? Cards here now stay as they are."}`,
		actions: found.missing
			? [{ label: "OK", style: "dark" }]
			: [
					{ label: "Bring them back", style: "dark", onClick: () => fromZip(found.blob) },
					{ label: "Not now", style: "white" },
				],
	});
}

async function fromZip(blob) {
	const ui = showSheet({ title: "Bringing your cards back", text: "Keep this page open.", progress: true, dismissible: false });
	try {
		const { readArchive } = await import("../services/backup-archive.js");
		const archive = await readArchive(new File([blob], "rescue.zip"));
		// Only what isn't here: a card still here keeps its own (newer) writing,
		// which an old copy with a fresh time would otherwise replace.
		const live = new Set(state.notes.map((n) => n.id));
		archive.data = { ...archive.data, notes: archive.data.notes.filter((n) => !live.has(n.id)) };
		if (!archive.data.notes.length) {
			hideSheet();
			toast("Every card found is here already");
			return;
		}
		const result = await restoreBackup(archive);
		ui.setProgress(1);
		afterRestore(result, "Google Drive");
	} catch (e) {
		showSheet({ title: "They weren't brought back", text: `${e.message || "Something went wrong."} The recovery file in your Downloads still has them: Settings > Data > Import.`, actions: [{ label: "OK", style: "dark" }] });
	}
}
