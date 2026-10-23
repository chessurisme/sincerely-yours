// Settings > Data: the backup, biometric and delete rows.
import { state } from "../../models/state.js";
import { $ } from "../dom.js";

export const toggleDrive = $("#toggle-drive");
const driveStatus = $("#drive-status");
export const importFile = $("#import-file");
export const toggleBiometric = $("#toggle-biometric");
const bioNote = $("#biometric-note");

export function paintData() {
	toggleDrive.setAttribute("aria-checked", String(state.driveBackup));
	const del = $("#row-delete-backup");
	del.setAttribute("aria-disabled", String(!state.googleLinked));
	del.title = state.googleLinked ? "" : "Turn on Google Drive backup first to sign in";
	driveStatus.hidden = !state.driveBackup;
	driveStatus.textContent = state.needsSignIn
		? "Google needs you to sign in again. Go to Profile and tap Log-in/Sign up."
		: state.pendingBackup
		? "Some changes are waiting to back up. They will go up when you are back online."
		: "Syncing with a hidden folder in your Google Drive after every save. Pull down on your notes to get changes from your other devices.";

	toggleBiometric.setAttribute("aria-checked", String(state.biometricEnabled));
	toggleBiometric.disabled = !state.bioSupported;
	bioNote.hidden = state.bioSupported;
}
