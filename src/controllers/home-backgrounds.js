// Saved home background photos: the collection, its file storage, and the
// next photo shown at the start of each app session.
import { report } from "../models/problems.js";
import * as attFiles from "../services/attachments.js";
import { db, uid } from "../models/db.js";
import { MAX_HOME_BACKGROUNDS, nextHomeBackground, normalizeHomeBackgrounds } from "../models/home-backgrounds.js";
import { state } from "../models/state.js";
import { showSheet, hideSheet, isSheetOpen, toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { applyDoor } from "../views/door.js";
import { gcFiles } from "../services/file-cleanup.js";

const BG_SIDES = [1600, 1200, 900];
const BG_MAX_BYTES = 700 * 1024;
let backgroundLoad = 0;

/** A compressed image suitable for a home background, or null when it can't be used. */
async function backgroundFrom(file) {
	if (!file.type.startsWith("image/")) return null;
	const bitmap = await createImageBitmap(file);
	try {
		for (const side of BG_SIDES) {
			const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
			const canvas = document.createElement("canvas");
			canvas.width = Math.max(1, Math.round(bitmap.width * scale));
			canvas.height = Math.max(1, Math.round(bitmap.height * scale));
			const context = canvas.getContext("2d");
			if (!context) return null;
			context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
			const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
			if (blob && blob.size <= BG_MAX_BYTES) return blob;
		}
		return null;
	} finally {
		bitmap.close?.();
	}
}

async function saveBackgrounds(backgrounds) {
	const list = normalizeHomeBackgrounds(backgrounds);
	await db.setSetting("homeBackgrounds", list);
	state.homeBackgrounds = list;
	if (!list.some((item) => item.id === state.homeBackgroundId)) {
		state.homeBackgroundId = list[0]?.id || "";
		state.homeBackgroundUrl = "";
	}
	await refreshBackground();
}

async function chooseBackground(id) {
	state.homeBackgroundId = id;
	state.homeBackgroundUrl = "";
	try {
		await db.setSetting("homeBackgroundLast", id);
	} catch (error) {
		report("Which Home background you picked could not be remembered", error, { level: "warn", part: "Home background" });
		toast("The background is selected, but its rotation position couldn't be saved");
	}
	await refreshBackground();
}

async function removeBackground(id) {
	await saveBackgrounds(state.homeBackgrounds.filter((item) => item.id !== id));
	await gcFiles();
	toast("Background removed");
}

export function openBackgroundPicker() {
	const backgrounds = normalizeHomeBackgrounds(state.homeBackgrounds);
	const grid = document.createElement("div");
	grid.className = "home-bg-pick";

	const add = document.createElement("button");
	add.type = "button";
	add.className = "home-bg-pick__add";
	add.textContent = backgrounds.length < MAX_HOME_BACKGROUNDS ? "Add from this device" : "20 backgrounds saved";
	add.disabled = backgrounds.length >= MAX_HOME_BACKGROUNDS;
	add.addEventListener("click", () => {
		if (!add.disabled) $("#home-bg-file").click();
	});
	grid.append(add);

	if (!backgrounds.length) {
		const empty = document.createElement("p");
		empty.className = "home-bg-pick__empty";
		empty.textContent = "Add a photo from this device to get started.";
		grid.append(empty);
	}

	for (const background of backgrounds) {
		const item = document.createElement("div");
		item.className = "home-bg-pick__item";
		const select = document.createElement("button");
		select.type = "button";
		const selected = background.id === state.homeBackgroundId;
		select.className = `home-bg-pick__select${selected ? " home-bg-pick__select--current" : ""}`;
		select.setAttribute("aria-label", `Use ${background.name}`);
		if (selected) select.setAttribute("aria-current", "true");
		const img = document.createElement("img");
		img.className = "home-bg-pick__image";
		img.alt = "";
		img.loading = "lazy";
		img.draggable = false;
		select.append(img);
		select.addEventListener("click", async () => {
			hideSheet();
			await chooseBackground(background.id);
		});
		item.append(select);
		const name = document.createElement("span");
		name.className = "home-bg-pick__name";
		name.textContent = background.name;
		item.append(name);
		const remove = document.createElement("button");
		remove.type = "button";
		remove.className = "home-bg-pick__remove";
		remove.textContent = "Remove";
		remove.setAttribute("aria-label", `Remove ${background.name}`);
		remove.addEventListener("click", () => {
			removeBackground(background.id).then(openBackgroundPicker).catch((error) => {
				report("A Home background could not be removed", error, { part: "Home background" });
				toast("Could not remove that background");
			});
		});
		item.append(remove);
		grid.append(item);
		attFiles.urlFor(background.id).then((url) => {
			if (url && img.isConnected) img.src = url;
		}).catch((error) => {
			report("A saved Home background could not be shown", error, { level: "warn", part: "Home background" });
		});
	}

	showSheet({
		title: "Home backgrounds",
		text: `${backgrounds.length} of ${MAX_HOME_BACKGROUNDS} saved. They rotate in order each session. Add photos from this device, choose one now, or remove one.`,
		content: grid,
		actions: [{ label: "Done", style: "white" }],
	});
}

export async function addBackgrounds(files) {
	const room = MAX_HOME_BACKGROUNDS - state.homeBackgrounds.length;
	if (!room) {
		toast(`You can save up to ${MAX_HOME_BACKGROUNDS} backgrounds`);
		return;
	}
	const picked = files.slice(0, room);
	const added = [];
	for (const file of picked) {
		let blob;
		try {
			blob = await backgroundFrom(file);
		} catch (error) {
			report("A picture could not be read for the Home background", error, { level: "warn", part: "Home background" });
		}
		if (!blob) {
			toast(`Couldn't use ${file.name || "that picture"}. Try another one`);
			continue;
		}
		const meta = { id: uid(), name: file.name || "Home background.jpg", type: blob.type, size: blob.size };
		try {
			await db.putFile({ ...meta, blob });
			attFiles.rememberBlob(meta.id, blob);
			added.push(meta);
		} catch (error) {
			report("A Home background could not be saved", error, { part: "Home background" });
			toast(error && error.name === "QuotaExceededError" ? "Not enough space on this device for that background" : "Could not save that background");
		}
	}
	if (added.length) {
		try {
			await saveBackgrounds([...state.homeBackgrounds, ...added]);
			toast(`Added ${added.length} background${added.length === 1 ? "" : "s"}`);
		} catch (error) {
			report("The list of Home backgrounds could not be saved", error, { part: "Home background" });
			toast("Could not save the background list");
			try {
				await gcFiles();
			} catch (cleanupError) {
				report("Unused Home background files could not be cleaned up", cleanupError, { level: "warn", part: "Home background" });
			}
		}
	}
	if (files.length > picked.length) toast(`Only the first ${picked.length} photos could be added; 20 backgrounds is the limit`);
	if (isSheetOpen()) openBackgroundPicker();
}

export async function refreshBackground() {
	const list = normalizeHomeBackgrounds(state.homeBackgrounds);
	state.homeBackgrounds = list;
	if (!list.some((item) => item.id === state.homeBackgroundId)) state.homeBackgroundId = list[0]?.id || "";
	const id = state.homeBackgroundId;
	const request = ++backgroundLoad;
	state.homeBackgroundUrl = "";
	if (!id) {
		applyDoor();
		return;
	}
	try {
		const url = await attFiles.urlFor(id);
		if (request !== backgroundLoad || state.homeBackgroundId !== id) return;
		state.homeBackgroundUrl = url || "";
	} catch (error) {
		if (request !== backgroundLoad) return;
		report("The Home background could not be loaded", error, { level: "warn", part: "Home background" });
		toast("Could not load the home background");
	}
	applyDoor();
}

/** Move an older single data-URL background into the same file store as other app images. */
async function migrateOldBackground() {
	if (!state.homeBackground || state.homeBackgrounds.length >= MAX_HOME_BACKGROUNDS) return;
	if (await db.getSetting("homeBackgroundMigrated", false)) {
		state.homeBackground = "";
		return;
	}
	let meta;
	let saved = false;
	try {
		const response = await fetch(state.homeBackground);
		if (!response.ok) throw new Error(`Could not read the saved photo (${response.status})`);
		const blob = await response.blob();
		if (!blob.type.startsWith("image/")) throw new Error("The saved background isn't an image");
		meta = { id: uid(), name: "Home background.jpg", type: blob.type, size: blob.size };
		await db.putFile({ ...meta, blob });
		attFiles.rememberBlob(meta.id, blob);
		await db.setSetting("homeBackgrounds", [...state.homeBackgrounds, meta]);
		saved = true;
		state.homeBackgrounds = normalizeHomeBackgrounds([...state.homeBackgrounds, meta]);
		await db.setSetting("homeBackgroundMigrated", true);
		state.homeBackground = "";
		await db.setSetting("homeBackground", "");
	} catch (error) {
		report("The old Home background could not be moved to its new place", error, { part: "Home background" });
		if (!saved && meta) {
			try {
				await db.deleteFile(meta.id);
				attFiles.forget(meta.id);
			} catch (cleanupError) {
				report("The old Home background could not be cleaned up", cleanupError, { level: "warn", part: "Home background" });
			}
		}
		if (saved) state.homeBackground = "";
		toast(saved
			? "Your old background is saved, but its previous backup copy couldn't be cleared"
			: "Your existing background couldn't be added to the saved collection");
	}
}

/** Chooses the next saved photo once, when a new app session starts. */
export async function startBackgroundSession() {
	state.homeBackgrounds = normalizeHomeBackgrounds(state.homeBackgrounds);
	await migrateOldBackground();
	const previous = await db.getSetting("homeBackgroundLast", "");
	const next = nextHomeBackground(state.homeBackgrounds, previous);
	state.homeBackgroundId = next ? next.id : "";
	state.homeBackgroundUrl = "";
	if (next) {
		try {
			await db.setSetting("homeBackgroundLast", next.id);
		} catch (error) {
			report("The next Home background could not be remembered", error, { level: "warn", part: "Home background" });
			toast("The home background rotation couldn't be saved");
		}
	}
	await refreshBackground();
}
