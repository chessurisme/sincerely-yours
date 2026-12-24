// Settings > Data: the backup, biometric and delete rows.
import { state } from "../../models/state.js";
import { $ } from "../dom.js";

export const toggleDrive = $("#toggle-drive");
export const importFile = $("#import-file");
export const toggleBiometric = $("#toggle-biometric");
const bioNote = $("#biometric-note");

export function paintData() {
	toggleDrive.setAttribute("aria-checked", String(state.driveBackup));
	const del = $("#row-delete-backup");
	del.setAttribute("aria-disabled", String(!state.googleLinked));
	del.title = state.googleLinked ? "" : "Turn on Google Drive backup first to sign in";
	toggleBiometric.setAttribute("aria-checked", String(state.biometricEnabled));
	toggleBiometric.disabled = !state.bioSupported;
	bioNote.hidden = state.bioSupported;
}
