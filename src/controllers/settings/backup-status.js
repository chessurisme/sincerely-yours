// The backup's status on Security & Data and on Recovery: both pages are
// painted together, from one place, so they can never disagree.
import { backupHealth, backupStatus } from "../../models/backup-status.js";
import { db } from "../../models/db.js";
import { state } from "../../models/state.js";

const fill = (selector, text) => {
	for (const el of document.querySelectorAll(selector)) {
		el.textContent = text;
		el.hidden = !text;
	}
};

export async function paintBackupStatus() {
	const [migrating, at, bytes] = await Promise.all([db.getSetting("backupFileMigration", false), db.getSetting("lastBackupAt", ""), db.getSetting("lastBackupSize", 0)]);
	// Read after the waits: the newest state is what shows.
	const { short, text } = backupStatus(state);
	fill("[data-backup-short]", short);
	fill("[data-backup-status]", text);
	fill("[data-backup-health]", backupHealth({ driveBackup: state.driveBackup, migrating, at, bytes }));
}
