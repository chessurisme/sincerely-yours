// Merge duplicate manifests created by a simultaneous first backup. The next
// conditional commit consolidates them; no first writer's notes are discarded.
import { combineNotes } from "./note-combine.js";

export function combineBackupCopies(copies) {
	const notes = new Map(), boxes = new Map(), deleted = {}, settings = {}, usage = {};
	const trash = new Map(), fileRefs = {}, keep = {};
	for (const copy of copies) {
		Object.assign(fileRefs, copy.fileRefs || {});
		for (const [id, until] of Object.entries(copy.keep || {})) if (until > (keep[id] || "")) keep[id] = until;
		for (const n of copy.notes) notes.set(n.id, notes.has(n.id) ? combineNotes(notes.get(n.id), n) : n);
		for (const box of copy.boxes) if (!boxes.has(box.id) || box.updatedAt > boxes.get(box.id).updatedAt) boxes.set(box.id, box);
		for (const [id, at] of Object.entries(copy.deleted)) if (at > (deleted[id] || "")) deleted[id] = at;
		for (const [key, row] of Object.entries(copy.settings)) if (!settings[key] || row.at >= settings[key].at) settings[key] = row;
		for (const [id, row] of Object.entries(copy.usage)) if (!usage[id] || row.at > usage[id].at) usage[id] = row;
		for (const entry of copy.trash) if (!trash.has(entry.note.id) || entry.trashedAt > trash.get(entry.note.id).trashedAt) trash.set(entry.note.id, entry);
	}
	return { ...copies[0], fileRefs, keep, notes: [...notes.values()], boxes: [...boxes.values()], deleted, settings, usage, trash: [...trash.values()] };
}
