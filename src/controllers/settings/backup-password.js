// The backup's password: whether it is on, its field, and the question another
// device asks when it finds the backup locked (services/backup-crypto.js).
import { state } from "../../models/state.js";
import { isLocked, tryPassword } from "../../services/backup-crypto.js";
import { hideSheet, showSheet, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";

const toggle = $("#toggle-backup-lock");

export async function paintBackupLock() {
	toggle.setAttribute("aria-checked", String(await isLocked()));
	toggle.disabled = !state.driveBackup;
	toggle.title = state.driveBackup ? "" : "Turn on Google Drive backup first";
}

export function passwordField(placeholder, label) {
	const input = document.createElement("input");
	input.className = "name-input";
	input.type = "password";
	input.placeholder = placeholder;
	input.autocomplete = "new-password";
	input.setAttribute("aria-label", label);
	return input;
}

let asking = false;
/** The backup on Drive is locked and this device has no key: ask for the password once. */
export function askBackupPassword(envelope, then) {
	if (asking) return;
	asking = true;
	const wrap = document.createElement("div");
	wrap.className = "ask-name lock-fields";
	const input = passwordField("Password", "Backup password");
	input.autocomplete = "current-password";
	wrap.append(input);
	const done = () => (asking = false);
	showSheet({
		title: "Your Backup Is Locked",
		text: "It was locked with a password on another device. Type it here to sync this one. Nothing goes up until then.",
		content: wrap,
		onDismiss: done,
		actions: [
			{
				label: "Unlock",
				style: "dark",
				close: false,
				onClick: async () => {
					if (!(await tryPassword(envelope, input.value))) return toast("That password doesn't open it");
					done();
					hideSheet();
					paintBackupLock();
					toast("Unlocked. Syncing now");
					then && then();
				},
			},
			{ label: "Not now", style: "white", onClick: done },
		],
	});
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") document.querySelector("#sheet .btn--dark")?.click();
	});
	setTimeout(() => input.focus(), 50);
}
