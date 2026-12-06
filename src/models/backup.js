// The backup file: what's written out, and reading one back in.
import { EXPORT_SIGNATURE, EXPORT_VERSION } from "../config/constants.js";
import { normalizeNotes } from "./note-schema.js";
import { normalizeBoxes } from "./shelf.js";
import { normalizeIndexes } from "./index-rules.js";
import { state } from "./state.js";
import { normalizeTrash } from "./trash.js";
import { normalizeUsage } from "./usage-share.js";
import { normalizeSyncedSettings, syncedSettingsPayload } from "./synced-settings.js";
import { normalizeVolumeList } from "./volumes.js";

export function payload() {
	return {
		app: EXPORT_SIGNATURE,
		version: EXPORT_VERSION,
		exportedAt: new Date().toISOString(),
		name: state.name,
		notes: state.notes,
		boxes: state.boxes,
		// Indexes: lists that point to cards (models/indexes.js). Older apps leave them alone.
		indexes: state.indexes,
		deleted: state.deleted,
		// Cards in the trash, so they can be brought back on any device (models/trash.js).
		trash: state.trash,
		// Each device's use of the shared services this month (models/usage-share.js).
		usage: state.usageByDevice,
		// Callout presets, Canvas components, how the app looks and more, each with when it changed (models/synced-settings.js).
		settings: syncedSettingsPayload(),
	};
}

export function parseBackup(text) {
	let data;
	try {
		data = typeof text === "string" ? JSON.parse(text) : text;
	} catch (_) {
		return null;
	}
	if (!data || data.app !== EXPORT_SIGNATURE || !Array.isArray(data.notes) || data.notes.length > 100000 || (data.version !== undefined && ![1, 2].includes(data.version))) return null;
	const deleted = {};
	if (data.deleted && typeof data.deleted === "object") {
		for (const [id, at] of Object.entries(data.deleted)) if (/^[\w-]{1,100}$/.test(id) && typeof at === "string" && Number.isFinite(Date.parse(at))) deleted[id] = new Date(at).toISOString();
	}
	// On Drive the cards are in volumes, and this file lists them (models/volumes.js);
	// a file from before that, or an exported one, has the cards in it and no list.
	const volumes = normalizeVolumeList(data.volumes);
	 const notes = normalizeNotes(data.notes);
	 const trash = normalizeTrash(data.trash), boxes = normalizeBoxes(data.boxes);
	 const rejected = data.notes.length - notes.length + (Array.isArray(data.trash) ? data.trash.length - trash.length : 0) + (Array.isArray(data.boxes) ? data.boxes.length - boxes.length : 0);
	 const fileRefs = {};
	 for (const [id, row] of Object.entries(data.fileRefs || {})) if (/^[\w-]{1,100}$/.test(id) && row && /^[\w-]{1,200}$/.test(row.id) && /^(plain|[0-9a-f]{24})$/.test(row.variant)) fileRefs[id] = { id: row.id, variant: row.variant };
	const keep = normalizeKeep(data.keep);
	return { fileRefs, ...(Object.keys(keep).length ? { keep } : {}), name: typeof data.name === "string" ? data.name : "", notes, ...(rejected ? { rejected } : {}), boxes, indexes: normalizeIndexes(data.indexes), deleted, trash, usage: normalizeUsage(data.usage), settings: normalizeSyncedSettings(data.settings), ...(volumes ? { volumes } : {}) };
}

/**
 * Drive files kept past the usual day after cards left the backup: { fileId:
 * until }. Every device leaves them alone until then (services/drive-sync.js),
 * so deleted cards can still be rescued. Times already past are dropped.
 */
export function normalizeKeep(keep, now = Date.now()) {
	const out = {};
	if (!keep || typeof keep !== "object") return out;
	for (const [id, until] of Object.entries(keep)) if (/^[\w-]{1,200}$/.test(id) && typeof until === "string" && Date.parse(until) > now) out[id] = new Date(until).toISOString();
	return out;
}
