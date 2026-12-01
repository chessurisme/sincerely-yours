// Settings > Security & Data: Lock backup with a password, and the question
// another device asks when it finds the backup locked (services/backup-crypto.js).
import { db } from "../../models/db.js";
import { state } from "../../models/state.js";
import { isLocked, lockWith, tryPassword, unlock } from "../../services/backup-crypto.js";
import { hideSheet, showSheet, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { markDirty } from "../sync.js";

const MIN_LENGTH = 8;
const toggle = $("#toggle-backup-lock");

export async function paintBackupLock() {
	toggle.setAttribute("aria-checked", String(await isLocked()));
	toggle.disabled = !state.driveBackup;
	toggle.title = state.driveBackup ? "" : "Turn on Google Drive backup first";
	// When the backup last went up, and about how big it was.
	const health = $("#backup-health");
	const at = await db.getSetting("lastBackupAt", "");
	const size = await db.getSetting("lastBackupSize", 0);
	health.hidden = !state.driveBackup || !at;
	if (await db.getSetting("backupFileMigration", false)) { health.hidden = false; health.textContent = "Backup lock change is waiting for all files to sync"; return; }
	 if (at) health.textContent = `Last backed up ${agoLabel(at)}${size ? `, about ${sizeLabel(size)}` : ""}.`;
}

function agoLabel(iso) {
	const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
	if (s < 60) return "just now";
	if (s < 3600) return `${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? "" : "s"} ago`;
	if (s < 86400) return `${Math.round(s / 3600)} hour${Math.round(s / 3600) === 1 ? "" : "s"} ago`;
	return `on ${new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric" })}`;
}

function sizeLabel(bytes) {
	if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function passwordField(placeholder, label) {
	const input = document.createElement("input");
	input.className = "name-input";
	input.type = "password";
	input.placeholder = placeholder;
	input.autocomplete = "new-password";
	input.setAttribute("aria-label", label);
	return input;
}

function askNewPassword() {
	const wrap = document.createElement("div");
	wrap.className = "box-name lock-fields";
	const first = passwordField("Password", "New password");
	const again = passwordField("Type it again", "Type the password again");
	wrap.append(first, again);
	showSheet({
		title: "Lock Backup",
		text: `Choose a password of at least ${MIN_LENGTH} characters. If it's forgotten, the backup can't be opened by anyone, us included. Keep the app open until the backup finishes. This protects the Drive backup; this device and downloaded recovery files remain readable without the password.`,
		content: wrap,
		actions: [
			{
				label: "Lock backup",
				style: "dark",
				close: false,
				onClick: async () => {
					if (first.value.length < MIN_LENGTH) return toast(`At least ${MIN_LENGTH} characters, please`);
					if (first.value !== again.value) return toast("The two passwords don't match");
					await lockWith(first.value);
					await db.setSetting("backupUnlockedAt", "");
					hideSheet();
					markDirty({ now: true });
					paintBackupLock();
					toast("Backup lock queued. Keep the app open while its files are protected and uploaded");
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
	setTimeout(() => first.focus(), 50);
}

function confirmUnlock() {
	showSheet({
		title: "Unlock Backup",
		text: "Your backup will go to Google Drive without the password from now on. Your other devices take the lock off too.",
		actions: [
			{
				label: "Unlock",
				style: "dark",
				onClick: async () => {
					await db.setSetting("backupUnlockedAt", await unlock());
					markDirty({ now: true });
					paintBackupLock();
					toast("Backup unlock queued. Keep the app open while its files are migrated");
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
}

let asking = false;
/** The backup on Drive is locked and this device has no key: ask for the password once. */
export function askBackupPassword(envelope, then) {
	if (asking) return;
	asking = true;
	const wrap = document.createElement("div");
	wrap.className = "box-name lock-fields";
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

export function initBackupLock() {
	toggle.addEventListener("click", async () => {
		if (!state.driveBackup) return toast("Turn on Google Drive backup first");
		if (await isLocked()) confirmUnlock();
		else askNewPassword();
	});
	paintBackupLock();
	window.addEventListener("sy-backup-done", paintBackupLock);
}
