// When the app can't open: what went wrong, said plainly, and how a rescue
// download is put together from whatever rows could still be read. Pure: the
// reading is services/storage-rescue.js, the sheet controllers/storage-error.js.
import { EXPORT_SIGNATURE, EXPORT_VERSION } from "../config/constants.js";
import { STAMPS_KEY, SYNCED_KEYS } from "./synced-settings.js";

/**
 * The kind of failure behind a boot error, so the words can say what to do:
 * "full" (no room left), "newer" (saved by a newer version), "denied" (the
 * browser won't keep data here), "update" (part of the app didn't load),
 * "broken" (the browser's storage itself failed) or "other".
 */
export function bootErrorKind(err) {
	const name = String(err?.name || "");
	const message = String(err?.message || err || "");
	if (name === "QuotaExceededError" || /quota|no space|disk.?full|storage.?full/i.test(message)) return "full";
	if (name === "VersionError") return "newer";
	// A chunk that is gone after an update, or a load cut off while offline.
	if (/dynamically imported module|importing a module script failed|error loading dynamically|failed to fetch|load failed|chunk/i.test(message)) return "update";
	if (name === "SecurityError" || name === "InvalidStateError" || /indexeddb.*(not available|undefined|disabled)|private (mode|browsing)|access.*denied/i.test(message)) return "denied";
	if (["UnknownError", "AbortError", "DataError", "NotFoundError", "ConstraintError", "DataCloneError"].includes(name) || /internal error|backing store|corrupt/i.test(message)) return "broken";
	return "other";
}

const STEPS = "If it keeps happening, download what's here, then reset the app.";

const WORDS = {
	full: {
		title: "Your device is out of room",
		text: `Sincerely Yours needs a little free space to open your notes. Free up some space on this device, then try again. Your notes are still here. ${STEPS}`,
	},
	newer: {
		title: "This copy of the app is out of date",
		text: "Your notes were saved by a newer version of Sincerely Yours. Try again to load it. Your notes are still here.",
	},
	update: {
		title: "Part of the app didn't load",
		text: `The app was likely updated while it was open, or the internet dropped. Try again to load the new version. Your notes are still here. ${STEPS}`,
	},
	denied: {
		title: "Your browser is blocking storage",
		text: "This browser won't let the app keep notes here. This can happen in a private window, or when site data is turned off. Open the app in a normal window, then try again.",
	},
	broken: {
		title: "Your browser's storage hit a problem",
		text: `The browser couldn't read the place where your notes are kept. Close other tabs of the app, then try again. ${STEPS}`,
	},
	other: {
		title: "Your notes could not be opened",
		text: `Something went wrong while the app was opening. Your notes have not been erased. Try again first. ${STEPS}`,
	},
};

/** The title and words for a kind from bootErrorKind. */
export function bootErrorWords(kind) {
	return WORDS[kind] || WORDS.other;
}

/** A short line for the Details row: the error's name and message, nothing more. */
export function errorLine(err) {
	if (!err) return "";
	const name = String(err.name || "Error");
	const message = String(err.message || (typeof err === "string" ? err : "")).replace(/\s+/g, " ").trim().slice(0, 300);
	return message ? `${name}: ${message}` : name;
}

// Settings that unlock things (the backup's key, a passkey's id) never leave in a download.
const SECRET = /key|token|secret|password|credential/i;

/** The settings rows safe to put in a file. */
export function safeSettings(rows) {
	return (rows || []).filter((row) => row && typeof row.key === "string" && !SECRET.test(row.key));
}

/**
 * A backup in the app's own format (models/backup.js: payload) made from raw
 * rows, so Settings > Data > Import can take the download back in.
 * `rows` is { notes, settings } as read from the stores.
 */
export function rescueData({ notes = [], settings = [] } = {}, now = new Date()) {
	const map = new Map(safeSettings(settings).map((row) => [row.key, row.value]));
	const get = (key, fallback) => (map.has(key) && map.get(key) != null ? map.get(key) : fallback);
	const stamps = get(STAMPS_KEY, {}) || {};
	const synced = {};
	for (const key of SYNCED_KEYS) if (map.has(key) && map.get(key) !== undefined) synced[key] = { value: map.get(key), at: typeof stamps[key] === "string" ? stamps[key] : "" };
	return {
		app: EXPORT_SIGNATURE,
		version: EXPORT_VERSION,
		exportedAt: now.toISOString(),
		name: get("name", ""),
		notes: notes.filter((n) => n && typeof n.id === "string"),
		boxes: get("boxes", []),
		indexes: get("indexes", []),
		deleted: get("deleted", {}),
		trash: get("trash", []),
		usage: get("usageByDevice", {}),
		settings: synced,
	};
}

/** The download's name: sincerely-yours-rescue-2026-12-07.zip */
export function rescueFileName(now = new Date()) {
	const pad = (n) => String(n).padStart(2, "0");
	return `sincerely-yours-rescue-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.zip`;
}

// Typed to unlock the reset. Case and extra spaces don't matter.
export const RESET_PHRASE = "reset this app";

export function isResetPhrase(text) {
	return String(text || "").trim().replace(/\s+/g, " ").toLowerCase() === RESET_PHRASE;
}
