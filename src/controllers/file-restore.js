// Bringing files down from Drive.
//
// A device coming back may need hundreds of files. They come down six at a
// time: the newest notes first (attachmentIndex follows the thread's order),
// and any card that scrolls near the screen jumps the queue. Each card fills
// in place as its file lands. Every file is saved as soon as it's in, so if
// the app closes midway the next sync just asks for what's still missing.
import { noted, report } from "../models/problems.js";
import { openFile } from "../services/backup-crypto.js";
import * as attView from "../views/attachments.js";
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import { isNeedsSignIn } from "../services/drive-sync.js";
import * as drive from "../services/google/drive.js";
import { toast } from "../views/components/sheet.js";
import { showSignInNeeded } from "./sign-in-needed.js";

const FILE_WORKERS = 6;
const fileQueue = new Map(); // attachment id -> { driveId, meta }
const fileSoon = new Set(); // ids whose cards are near the screen
let fileWorkers = 0;
let fileRun = { done: 0, total: 0, failed: 0 };

export function fetchFiles(missing) {
	const fresh = missing.filter(([id]) => !fileQueue.has(id));
	if (!fresh.length) return;
	if (!fileWorkers) fileRun = { done: 0, total: 0, failed: 0 };
	for (const [id, job] of fresh) fileQueue.set(id, job);
	fileRun.total += fresh.length;
	attView.expect(fresh.map(([id]) => id));
	while (fileWorkers < FILE_WORKERS && fileWorkers < fileQueue.size) fileWorker();
}

function nextFile() {
	for (const id of fileSoon) {
		fileSoon.delete(id);
		if (fileQueue.has(id)) return id;
	}
	return fileQueue.keys().next().value;
}

async function fileWorker() {
	fileWorkers++;
	try {
		while (fileQueue.size && !state.offline && state.driveBackup) {
			const id = nextFile();
			const { driveId, meta } = fileQueue.get(id);
			fileQueue.delete(id);
			let ok = false;
			try {
				// Opened again if it went up scrambled (a locked backup).
				const blob = await openFile(await drive.downloadAttachmentFile(driveId), meta.type);
				await db.putFile({ id, name: meta.name, type: meta.type, size: meta.size, blob });
				ok = true;
				if (state.homeBackgroundId === id) {
					import("./home-backgrounds.js").then((m) => m.refreshBackground()).catch(noted("The Home background that came back could not be shown", { part: "Home background" }));
				}
			} catch (e) {
				fileRun.failed++;
				report("A picture or file could not come down from Google Drive", e, { part: "Restore" });
				if (isNeedsSignIn(e)) {
					showSignInNeeded();
					for (const left of fileQueue.keys()) attView.landed(left, false);
					fileQueue.clear();
				}
			}
			attView.landed(id, ok);
			fileRun.done++;
			fileProgress();
		}
	} finally {
		fileWorkers--;
		// Stopped early (offline, backup off): the cards stop saying "Fetching…".
		if (!fileWorkers) {
			if (fileQueue.size && fileRun.total >= 5) toast("The rest of your files will come back when you're online.", 4000);
			for (const left of fileQueue.keys()) attView.landed(left, false);
			fileQueue.clear();
			fileSoon.clear();
		}
	}
}

// Only a real restore (a handful of files or more) says how it's going.
function fileProgress() {
	const { done, total, failed } = fileRun;
	if (total < 5) return;
	if (done < total) toast(`Bringing back ${done} of ${total} files…`, 60000);
	else if (failed) toast(`${total - failed} of ${total} files are back. The rest will try again on the next sync. Type /debug in the search to see why.`, 6000);
	else toast("All your notes are home.", 2500);
}

export function initFileRestore() {
	attView.onWantSoon((id) => {
		if (fileQueue.has(id)) fileSoon.add(id);
	});
}
