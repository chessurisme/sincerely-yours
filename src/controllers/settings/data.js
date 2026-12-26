// Settings > Data: Google Drive backup, biometric lock and deleting the backup.
import { report } from "../../models/problems.js";
import { initBackupLock } from "./backup-lock.js";
import { db } from "../../models/db.js";
import { state } from "../../models/state.js";
import * as bio from "../../services/biometric.js";
import { isNeedsSignIn } from "../../services/drive-sync.js";
import * as drive from "../../services/google/drive.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { toggleBiometric } from "../../views/settings/data.js";
import { showSignInNeeded } from "../sign-in-needed.js";
import { renderData } from "./data-page.js";

export function initSettingsData() {
	initBackupLock();

	// Delete all cards: the sheet and the wipe load on first tap.
	$("#row-delete-cards").addEventListener("click", () => import("./delete-cards.js").then((m) => m.confirmDeleteAllCards()));
	$("#row-bring-back").addEventListener("click", () => import("../bring-back.js").then((m) => m.openBringBack()));

	// Biometric toggle
	toggleBiometric.addEventListener("click", async () => {
		if (state.biometricEnabled) {
			await bio.disable();
			state.biometricEnabled = false;
			renderData();
			toast("Biometric credentials turned off.");
			return;
		}
		toggleBiometric.disabled = true;
		try {
			await bio.enable();
			state.biometricEnabled = true;
			toast("Biometric credentials turned on.");
		} catch (e) {
			report("The finger or face lock could not be set up", e, { level: "warn", part: "Lock" });
			toast(e.name === "NotAllowedError" ? "Biometric setup was cancelled." : "Could not set up biometric credentials.");
		}
		renderData();
	});

	// Delete backup
	$("#row-delete-backup").addEventListener("click", () => {
		if (state.offline) {
			toast("Connect to the internet to delete the backup");
			return;
		}
		showSheet({
			tone: "danger",
			title: "Delete Backup",
			text: "This permanently deletes the hidden Sincerely Yours backup files from Google Drive.",
			actions: [
				{
					label: "Yes, delete backup",
					style: "ghost",
					onClick: async () => {
						try {
							const n = await drive.deleteBackups();
							state.driveBackup = false;
							await db.setSetting("driveBackup", false);
							renderData();
							toast(n ? "Backup deleted. Automatic backup is now off." : "There was no backup to delete.");
						} catch (e) {
							report("The backup on Google Drive could not be deleted", e, { part: "Google Drive" });
							if (isNeedsSignIn(e)) {
								showSignInNeeded();
								toast("Sign in with Google again (Profile > Log-in/Sign up) to delete the backup.");
							} else toast(e.message || "Could not reach Google Drive");
						}
					},
				},
				{ label: "Cancel", style: "white" },
			],
		});
	});
}
