// The rescue download, for when the app can't open: it reads the database
// straight, store by store, without the app's own open (which may be what
// failed), and saves whatever it reaches. A store that fails is skipped and
// named in the file, so one broken store doesn't cost the rest.
// Loaded only from the error sheet (controllers/storage-error.js).
import { report } from "../models/problems.js";
import { DB_NAME } from "../config/constants.js";
import { attachmentIndex } from "../models/attachments.js";
import { rescueData, safeSettings } from "../models/storage-rescue.js";
import { archiveEntries } from "./backup-archive.js";
import { zipFiles } from "../utils/zip.js";

// Same Space's stores are worked out again from the cards, so they are left out.
const WANTED = ["notes", "settings", "files", "safety", "copies"];

/** Opens the database at whatever version it is, never creating or upgrading it. Null when there is none. */
function openAsIs() {
	return new Promise((resolve, reject) => {
		if (typeof indexedDB === "undefined") return reject(new Error("This browser has no storage for the app"));
		let fresh = false;
		const req = indexedDB.open(DB_NAME);
		// No database here at all: stop before one is made.
		req.onupgradeneeded = () => { fresh = true; req.transaction.abort(); };
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => (fresh ? resolve(null) : reject(req.error));
	});
}

function readStore(database, name) {
	return new Promise((resolve, reject) => {
		const t = database.transaction(name, "readonly");
		const req = t.objectStore(name).getAll();
		req.onsuccess = () => resolve(req.result || []);
		req.onerror = () => reject(req.error);
		t.onabort = () => reject(t.error || new Error("The read stopped"));
	});
}

/** Every store we want, as { rows: { name: [...] }, problems: ["name: why"] }. */
export async function readEverything() {
	const rows = {}, problems = [];
	let database;
	try {
		database = await openAsIs();
	} catch (e) {
		report("The place where your cards are kept could not be opened", e, { part: "Recovery" });
		return { rows, problems: [`database: ${e?.name || "Error"} ${e?.message || ""}`.trim()] };
	}
	if (!database) return { rows, problems: ["database: there is no saved data on this device"] };
	try {
		for (const name of WANTED) {
			if (!database.objectStoreNames.contains(name)) continue;
			try {
				rows[name] = await readStore(database, name);
			} catch (e) {
				report("A part of what is kept on this device could not be read", e, { part: "Recovery" });
			problems.push(`${name}: ${e?.name || "Error"} ${e?.message || ""}`.trim());
			}
		}
	} finally {
		database.close();
	}
	return { rows, problems };
}

const json = (value) => new Blob([JSON.stringify(value, null, 1)], { type: "application/json" });

function readme({ cards, files, missing, problems }) {
	return [
		"Sincerely Yours rescue download",
		"",
		"This file holds what could be read on this device when the app could not open.",
		`Cards: ${cards}. Pictures and files: ${files}.`,
		missing ? `${missing} picture${missing === 1 ? " was" : "s were"} not on this device (they may be on Google Drive).` : "",
		problems.length ? `Parts that could not be read:\n${problems.map((p) => `- ${p}`).join("\n")}` : "Everything could be read.",
		"",
		"To bring it back: open Settings > Data > Import and pick this ZIP.",
		"If Import says something is missing, the cards are still in backup.json,",
		"and older copies of them are in rescue/safety.json and rescue/copies.json.",
		"No passwords, keys or sign-ins are in this file.",
	].filter((line) => line !== "").join("\n");
}

/**
 * Builds the rescue ZIP. Resolves { blob, cards, files, missing, problems }.
 * It is the app's recovery archive (Import reads it) plus a rescue/ folder
 * with the raw recovery copies and settings.
 */
export async function buildRescue() {
	const { rows, problems } = await readEverything();
	const data = rescueData({ notes: rows.notes || [], settings: rows.settings || [] });
	const trashNotes = Array.isArray(data.trash) ? data.trash.map((e) => e?.note).filter(Boolean) : [];
	const wanted = attachmentIndex([...data.notes, ...trashNotes]);
	const byId = new Map((rows.files || []).filter((r) => r && r.blob instanceof Blob).map((r) => [r.id, r]));
	const blobs = [];
	let missing = 0;
	for (const [id, meta] of wanted) {
		const row = byId.get(id);
		if (row) blobs.push([meta, row.blob]);
		else missing++;
	}
	// Files no card points to now (a home background, a draft's) still come along.
	for (const [id, row] of byId) if (!wanted.has(id)) blobs.push([{ id, name: String(row.name || "File"), type: String(row.type || ""), size: row.blob.size }, row.blob]);
	const entries = await archiveEntries(data, blobs, {});
	entries.push({ name: "rescue/settings.json", blob: json(safeSettings(rows.settings)) });
	if (rows.safety) entries.push({ name: "rescue/safety.json", blob: json(rows.safety) });
	if (rows.copies) entries.push({ name: "rescue/copies.json", blob: json(rows.copies) });
	const cards = data.notes.length;
	entries.unshift({ name: "README.txt", blob: new Blob([readme({ cards, files: blobs.length, missing, problems })], { type: "text/plain" }) });
	return { blob: await zipFiles(entries), cards, files: blobs.length, missing, problems };
}
