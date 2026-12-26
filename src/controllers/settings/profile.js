// Settings > Profile: name, picture, log out and delete account.
import { report } from "../../models/problems.js";
import { db } from "../../models/db.js";
import { articleInFlight } from "../../models/link-fetches.js";
import { state } from "../../models/state.js";
import { isSignedIn, signOutGoogle } from "../../services/google/auth.js";
import * as drive from "../../services/google/drive.js";
import { fileToDataURL } from "../../utils/image-compress.js";
import { setAvatar } from "../../views/avatar.js";
import { tell, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { logoutYes, pictureFrameImg, pictureFrameLetter } from "../../views/settings/profile.js";
import { setAvatarSource, unlinkGoogle } from "../account.js";
import { go } from "../route.js";
import { markDirty, sync, syncRun, syncTimer } from "../sync.js";
import { exportData } from "./import-export.js";

let pendingAvatar = null; // null = no pending change; "" = pending removal; dataURL = pending new image

export function renderPicturePage() {
	pendingAvatar = null;
	showPicturePreview(state.avatar);
}
function showPicturePreview(src) {
	const has = !!src;
	pictureFrameImg.hidden = !has;
	pictureFrameLetter.hidden = has;
	if (has) pictureFrameImg.src = src;
}

async function handlePictureFile(e) {
	const file = e.target.files[0];
	e.target.value = "";
	if (!file) return;
	pendingAvatar = await fileToDataURL(file);
	showPicturePreview(pendingAvatar);
}
let logoutAnyway = false;

// Deleting an account cannot be undone, so the button stays locked until
// this phrase is typed. Case and extra spaces don't matter.
const DELETE_PHRASE = "delete my all data";
const typedDeletePhrase = () => $("#delete-confirm-input").value.trim().replace(/\s+/g, " ").toLowerCase() === DELETE_PHRASE;

export function resetDeleteConfirm() {
	$("#delete-confirm-input").value = "";
	$("#delete-account").disabled = true;
}

export function resetLogout() {
	logoutAnyway = false;
	logoutYes.disabled = false;
	logoutYes.textContent = "Yes, log out";
}

/** Waits for link cards still loading (up to 20s), then syncs. True once nothing is left to back up. */
async function backUpBeforeLogout() {
	const until = Date.now() + 20000;
	while (articleInFlight.size && !state.offline && Date.now() < until) await new Promise((r) => setTimeout(r, 250));
	clearTimeout(syncTimer);
	await sync();
	return !state.pendingBackup;
}

export function initSettingsProfile() {
	$("#name-done").addEventListener("click", async () => {
		state.name = $("#name-input").value.trim();
		await db.setSetting("name", state.name);
		setAvatar();
		markDirty();
		history.back();
	});
	$("#name-input").addEventListener("keydown", (e) => {
		if (e.key === "Enter") $("#name-done").click();
	});

	$("#picture-camera-btn").addEventListener("click", () => $("#picture-camera-input").click());
	$("#picture-gallery-btn").addEventListener("click", () => $("#picture-gallery-input").click());
	$("#picture-camera-input").addEventListener("change", handlePictureFile);
	$("#picture-gallery-input").addEventListener("change", handlePictureFile);

	$("#picture-delete-btn").addEventListener("click", () => {
		pendingAvatar = "";
		showPicturePreview("");
	});

	$("#picture-save").addEventListener("click", async () => {
		if (pendingAvatar !== null) await setAvatarSource(pendingAvatar);
		history.back();
	});

	logoutYes.addEventListener("click", async () => {
		if (!logoutAnyway && state.driveBackup && (state.pendingBackup || syncRun || articleInFlight.size)) {
			logoutYes.disabled = true;
			logoutYes.textContent = "Tucking your notes in…";
			const saved = await backUpBeforeLogout();
			logoutYes.disabled = false;
			if (!saved) {
				logoutAnyway = true;
				logoutYes.textContent = "Log out anyway";
				tell({
					title: "Some notes aren't backed up yet",
					text: "They haven't reached Google Drive. If you log out now, they stay only on this device.",
					cta: "Stay logged in",
					onCta: resetLogout,
					other: "Log out anyway",
					onOther: () => logoutYes.click(),
				});
				return;
			}
		}
		await unlinkGoogle();
		resetLogout();
		go("home");
		toast("Logged out. Your notes are still on this device.");
	});

	$("#delete-backup-first").addEventListener("click", () => exportData());

	$("#delete-confirm-input").addEventListener("input", () => {
		$("#delete-account").disabled = !typedDeletePhrase();
	});
	$("#delete-confirm-input").addEventListener("keydown", (e) => {
		if (e.key === "Enter" && typedDeletePhrase()) $("#delete-account").click();
	});

	$("#delete-account").addEventListener("click", async () => {
		const btn = $("#delete-account");
		if (!typedDeletePhrase()) return;
		// Offline, the Drive backup would stay behind while this device was wiped.
		if (state.offline && isSignedIn()) {
			toast("Connect to the internet first, so your Drive backup is deleted too.", 4000);
			return;
		}
		btn.disabled = true;
		try {
			if (isSignedIn()) {
				await drive.deleteBackups();
			}
			await signOutGoogle();
			await db.wipe();
			localStorage.clear();
			sessionStorage.clear();
			if (navigator.serviceWorker) {
				const reg = await navigator.serviceWorker.getRegistration();
				if (reg) {
					const keys = await caches.keys();
					await Promise.all(keys.map((k) => caches.delete(k)));
				}
			}
			location.replace(location.pathname);
		} catch (e) {
			report("Deleting everything did not finish", e, { part: "Account" });
			btn.disabled = !typedDeletePhrase();
			tell({ title: "Not everything was deleted", text: "It stopped partway. Some of your data may be gone already, and the rest is still here.", cta: "Try again", onCta: () => btn.click(), other: "Not now" });
		}
	});
}
