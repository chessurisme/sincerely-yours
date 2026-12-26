// Settings > Recovery: what to reach for when something looks wrong. Restart
// the app, sync now, download what Google Drive holds, the Trash, upload
// every volume again, lay the cards out again. (Bringing deleted cards back
// is a Developer tool: controllers/developer.js.) Only
// the route is in the app's first load (controllers/router.js); this file
// comes down the first time the page opens.
import { report } from "../models/problems.js";
import { payload } from "../models/backup.js";
import { state } from "../models/state.js";
import { pushBackup, seenRemote } from "../services/drive-sync.js";
import { downloadDriveArchive } from "../services/drive-download.js";
import { isSignedIn } from "../services/google/auth.js";
import { dayKey } from "../utils/dates.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { scheduleLayout } from "../views/thread/masonry.js";
import { renderThread } from "../views/thread/thread.js";
import { showProblem } from "./problem-sheet.js";
import { paintBackupStatus } from "./settings/backup-status.js";
import { sync } from "./sync.js";

/** Signed in to Google and online; says why not when it isn't. */
function driveReady() {
	if (!isSignedIn()) toast("Sign in with Google first (Profile > Log-in/Sign up)", 4000);
	else if (!navigator.onLine) toast("You're offline");
	else return true;
	return false;
}

function saveZip(blob, name) {
	const url = URL.createObjectURL(blob);
	const a = Object.assign(document.createElement("a"), { href: url, download: name });
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// The Developer page lists the volumes; it follows a sync or an upload made here.
const backupChanged = () => window.dispatchEvent(new Event("sy-backup-done"));

// Wired the first time the page opens: this file comes down then, not with the app.
let wired = false;

/** The router's: shows how the backup is doing, and wires the page the first time. */
export function renderRecoveryPage() {
	paintBackupStatus();
	if (wired) return;
	wired = true;

	// Restart: app.js saves what's waiting first, then loads the page again.
	$("#dev-restart").addEventListener("click", () => document.dispatchEvent(new Event("sy-restart")));

	$("#dev-sync").addEventListener("click", async () => {
		if (!state.driveBackup) {
			toast("Google Drive backup is off");
			return;
		}
		// The word beside the button follows the backup itself (settings/backup-status.js);
		// what this one sync did is said once, in a toast.
		const { ok, changed, problem } = await sync();
		if (ok) toast(changed ? `Synced: ${changed} change${changed === 1 ? "" : "s"} came in` : "Synced: everything is up to date");
		else if (problem) showProblem(problem, { retry: () => $("#dev-sync").click() });
		else toast(navigator.onLine ? "The sync has not finished. Try again in a moment" : "You're offline");
	});

	$("#dev-drive-download").addEventListener("click", async () => {
		const value = $("#dev-drive-download-value");
		// Signed in is enough: with backup off, Drive is read and never written.
		if (!driveReady() || value.textContent) return;
		value.textContent = "Downloading…";
		try {
			const copy = await downloadDriveArchive((done, total) => {
				if (total) value.textContent = `${done} of ${total} files…`;
			});
			if (!copy) {
				toast("There is no backup on Google Drive yet");
				return;
			}
			value.textContent = "Saving…";
			saveZip(copy.blob, `sincerely-yours-drive-${dayKey(new Date())}.zip`);
			const cards = `${copy.cards} card${copy.cards === 1 ? "" : "s"} and ${copy.files} file${copy.files === 1 ? "" : "s"}`;
			if (copy.missing)
				showSheet({
					title: "Some files weren't there",
					text: `Downloaded ${cards} from Google Drive. ${copy.missing} file${copy.missing === 1 ? " is" : "s are"} not on Drive or on this device, so the download can be kept as a copy but can't be imported as a whole.`,
					actions: [{ label: "OK", style: "dark" }],
				});
			else toast(`Downloaded ${cards} from Google Drive`, 4000);
		} catch (e) {
			showProblem(report("The backup on Google Drive could not be downloaded", e, { part: "Recovery" }), { retry: () => $("#dev-drive-download").click() });
		} finally {
			value.textContent = "";
		}
	});

	$("#dev-resplit").addEventListener("click", () => {
		if (!state.driveBackup || !navigator.onLine) {
			toast(state.driveBackup ? "You're offline" : "Google Drive backup is off");
			return;
		}
		showSheet({
			title: "Upload every volume again?",
			text: "Every volume and the prerequisites are written to Google Drive again from this device, changed or not. Sync first, so nothing another device saved is missed.",
			actions: [
				{
					label: "Sync, then upload",
					style: "dark",
					onClick: async () => {
						const first = await sync();
						if (!first.ok) {
							if (first.problem) showProblem(first.problem, { note: "Nothing was uploaded.", retry: () => $("#dev-resplit").click() });
							else toast("Couldn't sync first, so nothing was uploaded");
							return;
						}
						try {
							const saved = await pushBackup(payload(), { all: true });
							await seenRemote(saved && saved.modifiedTime);
							toast("Every volume uploaded");
						} catch (e) {
							report("Your cards could not all go up to Google Drive again", e, { part: "Recovery" });
							toast("The upload didn't finish. Sync will try again");
						}
						backupChanged();
					},
				},
				{ label: "Cancel", style: "white" },
			],
		});
	});

	$("#dev-relayout").addEventListener("click", () => {
		renderThread({ keepScroll: true });
		scheduleLayout();
		toast("Cards laid out again");
	});
}
