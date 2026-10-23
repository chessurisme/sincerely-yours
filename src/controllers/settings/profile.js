// Settings > Profile: name, picture, log out and delete account.
import { db } from "../../models/db.js";
import { state } from "../../models/state.js";
import { isSignedIn, signOutGoogle } from "../../services/google/auth.js";
import * as drive from "../../services/google/drive.js";
import { fileToDataURL } from "../../utils/image-compress.js";
import { setAvatar } from "../../views/avatar.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { pictureFrameImg, pictureFrameLetter } from "../../views/settings/profile.js";
import { setAvatarSource, setGoogleLinked } from "../account.js";
import { go } from "../router.js";
import { markDirty } from "../sync.js";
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

	$("#logout-yes").addEventListener("click", async () => {
		await signOutGoogle();
		state.driveBackup = false;
		await db.setSetting("driveBackup", false);
		await setGoogleLinked(false);
		go("home");
		toast("Logged out. Your notes are still on this device.");
	});

	$("#delete-backup-first").addEventListener("click", () => exportData());

	$("#delete-account").addEventListener("click", async () => {
		const btn = $("#delete-account");
		btn.disabled = true;
		try {
			if (isSignedIn()) {
				try {
					await drive.deleteBackups();
				} catch (_) {
					/* best effort */
				}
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
			btn.disabled = false;
			toast("Could not finish deleting. Try again.");
		}
	});
}
