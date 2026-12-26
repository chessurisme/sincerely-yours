// How the Google Drive backup is doing, in words. The one place that decides
// it, so Security & Data and Recovery always say the same thing
// (controllers/settings/backup-status.js paints both).

/** `short` goes on a row, `text` under the rows. Takes the app's state (models/state.js). */
export function backupStatus({ driveBackup, needsSignIn, syncing, offline, syncWaits, syncStuck, pendingBackup, cardsToCome = 0 }) {
	if (!driveBackup) return { short: "Off", text: "Google Drive backup is off. Your cards are only on this device." };
	if (needsSignIn) return { short: "Sign in needed", text: "Google needs you to sign in again. Go to Profile and tap Log-in/Sign up." };
	if (syncing) return { short: "Syncing…", text: "Syncing with Google Drive now." };
	if (offline)
		return {
			short: "Offline",
			text: pendingBackup ? "You're offline. Some changes are waiting to back up. They will go up when you are back online." : "You're offline. Syncing starts again when you are back online.",
		};
	if (syncWaits === "loss") return { short: "Waiting for you", text: "Syncing is waiting for your answer about deleted cards. Tap Sync now in Recovery to see the question again." };
	if (syncWaits === "locked") return { short: "Locked", text: "The backup is locked. Tap Sync now in Recovery and type its password." };
	if (syncStuck && cardsToCome) return { short: `${cardsToCome} to come`, text: `${cardsToCome} card${cardsToCome === 1 ? " is" : "s are"} still on Google Drive and not here yet. Nothing is lost. The app tries again every minute while it is open.` };
	if (syncStuck) return { short: "Couldn't sync", text: "The last sync didn't finish. The app will try again soon." };
	if (pendingBackup) return { short: "Changes waiting", text: "Some changes are waiting to back up. They will go up with the next sync." };
	return { short: "Up to date", text: "Everything is backed up. The app syncs with a hidden folder in your Google Drive after every save." };
}

const some = (n, word) => `${n} ${word}${n === 1 ? "" : "s"} ago`;

function ago(iso, now) {
	const s = Math.max(0, (now - Date.parse(iso)) / 1000);
	if (s < 60) return "just now";
	if (s < 3570) return some(Math.round(s / 60), "minute");
	if (s < 84600) return some(Math.round(s / 3600), "hour");
	return `on ${new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric" })}`;
}

const size = (bytes) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** When the backup last went up and about how big its cards are, or "" when there is nothing to say. */
export function backupHealth({ driveBackup, migrating = false, at = "", bytes = 0, now = Date.now() }) {
	if (migrating) return "Backup lock change is waiting for all files to sync.";
	if (!driveBackup || !at) return "";
	// Pictures and files are kept beside the backup, so they aren't in its size.
	return `Last backed up ${ago(at, now)}${bytes ? `, about ${size(bytes)} without pictures and files` : ""}.`;
}
