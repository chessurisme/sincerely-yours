// The backup file: what's written out, and reading one back in.
import { EXPORT_SIGNATURE, EXPORT_VERSION } from "../config/constants.js";
import { normalizeNotes } from "./note-schema.js";
import { normalizeBoxes } from "./shelf.js";
import { state } from "./state.js";

export function payload() {
	return {
		app: EXPORT_SIGNATURE,
		version: EXPORT_VERSION,
		exportedAt: new Date().toISOString(),
		name: state.name,
		notes: state.notes,
		boxes: state.boxes,
		deleted: state.deleted,
	};
}

export function parseBackup(text) {
	let data;
	try {
		data = typeof text === "string" ? JSON.parse(text) : text;
	} catch (_) {
		return null;
	}
	if (!data || data.app !== EXPORT_SIGNATURE || !Array.isArray(data.notes)) return null;
	const deleted = {};
	if (data.deleted && typeof data.deleted === "object") {
		for (const [id, at] of Object.entries(data.deleted)) if (typeof at === "string") deleted[id] = at;
	}
	return { name: typeof data.name === "string" ? data.name : "", notes: normalizeNotes(data.notes), boxes: normalizeBoxes(data.boxes), deleted };
}
