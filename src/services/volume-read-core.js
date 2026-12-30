// Reading one volume file as it came down from Drive: its JSON (often many
// MB of pictures), the sum of its cards as written, and the cards cleaned up.
// Shared by the worker (services/volume-read-worker.js) and the page, where
// there is no worker. No DOM and no storage here.
import { EXPORT_SIGNATURE } from "../config/constants.js";
import { normalizeNotes } from "../models/note-schema.js";
import { packNote } from "../models/version-pictures.js";
import { fileDigest } from "./volume-digest.js";

/**
 * Resolves { sealed: true } for a file that must be opened first (locked, or
 * one that says it was unlocked: services/backup-crypto.js: openBackup);
 * { ok: false } for one that isn't JSON or isn't a volume; otherwise
 * { ok: true, count, sum, notes, unpacked }, `unpacked` when an earlier
 * version held a photo again (models/version-pictures.js). `sum` only when asked for.
 */
export async function readVolumeText(text, { sum = false } = {}) {
	let data;
	try {
		data = JSON.parse(text);
	} catch (e) {
		if (e instanceof SyntaxError) return { ok: false };
		throw e;
	}
	if (data && (data.locked === 1 || typeof data.unlockedAt === "string")) return { sealed: true };
	if (!data || data.app !== EXPORT_SIGNATURE || !Array.isArray(data.notes)) return { ok: false };
	const total = sum ? await fileDigest(data.notes) : "";
	const notes = normalizeNotes(data.notes);
	return { ok: true, count: data.notes.length, sum: total, notes, unpacked: data.notes.some((n) => packNote(n) !== n) };
}
