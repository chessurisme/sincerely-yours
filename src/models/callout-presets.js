// The person's own callout presets: a name, an icon and a color they saved
// from the callout's picker (views/editor/icon-picker.js), to use again.
// Kept with the app's settings, which sync to your other devices
// (models/synced-settings.js).
import { noted } from "./problems.js";
import { db } from "./db.js";
import { calloutMarker, parseCalloutMarker } from "./callouts.js";

const KEY = "calloutPresets";
const MAX = 24;

let cache = null;

/** The saved presets, oldest first: [{ id, label, icon, color }]. */
export async function myPresets() {
	if (!cache) {
		const saved = await db.getSetting(KEY, []).catch(noted("Your callout styles could not be read", { part: "Saving" }, []));
		cache = (Array.isArray(saved) ? saved : []).filter((p) => p && typeof p.label === "string" && typeof p.icon === "string");
	}
	return cache;
}

/** Saves a preset; one with the same name is replaced. Resolves to the list. */
export async function savePreset(label, icon, color) {
	const name = String(label || "").trim().slice(0, 30);
	if (!name) return myPresets();
	// Checked the same way a saved callout is, so a preset is always one a callout can have.
	const look = parseCalloutMarker(calloutMarker(icon, color));
	const list = (await myPresets()).filter((p) => p.label.toLowerCase() !== name.toLowerCase());
	list.push({ id: `my-${Date.now().toString(36)}`, label: name, icon: look.icon, color: look.color });
	cache = list.slice(-MAX);
	await db.setSetting(KEY, cache).catch(noted("Your callout style could not be saved", { level: "error", part: "Saving" }));
	return cache;
}

/** Removes a saved preset. Resolves to the list. */
export async function removePreset(id) {
	cache = (await myPresets()).filter((p) => p.id !== id);
	await db.setSetting(KEY, cache).catch(noted("Your callout style could not be saved", { level: "error", part: "Saving" }));
	return cache;
}

/** Presets changed on another device and synced in: read them again when next wanted. */
export function forgetPresets() {
	cache = null;
}
