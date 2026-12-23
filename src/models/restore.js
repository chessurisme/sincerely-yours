// An explicit import adds data; it never erases a currently live card.
import { db } from "./db.js";
import { state } from "./state.js";
import { keepWriting } from "./note-guard.js";
import { keepPlace } from "./child-cards.js";
import { wins } from "./note-schema.js";
import { mergeTrash } from "./trash.js";
import { normalizeIndexes } from "./index-rules.js";
import { mergeIndexLists } from "./index-merge.js";
import { compareSyncedSettings } from "./synced-settings.js";

export async function restoreBackup({ data, files = [], local = null }) {
	const newFiles = [];
	for (const file of files) {
		const existing = await db.getFile(file.id);
		if (!existing) { newFiles.push({ ...file, ifAbsent: true }); continue; }
		const before = new Uint8Array(await existing.blob.arrayBuffer()), after = new Uint8Array(file.bytes || await file.blob.arrayBuffer());
		if (before.length !== after.length || before.some((byte, i) => byte !== after[i])) throw new Error("This archive has an attachment id already used by different data. No data was imported.");
	}
	const byId = new Map(state.notes.map((n) => [n.id, n]));
	const put = [];
	for (const incoming of data.notes) {
		const old = byId.get(incoming.id);
		if (!old || wins(incoming, old)) { const note = old ? keepPlace(keepWriting(incoming, old), old) : incoming; byId.set(note.id, note); put.push({ note, base: old, allowMissing: !old }); }
	}
	const boxes = new Map(state.boxes.map((b) => [b.id, b]));
	for (const b of data.boxes) if (!boxes.has(b.id) || b.updatedAt > boxes.get(b.id).updatedAt) boxes.set(b.id, b);
	const { list, folded } = mergeIndexLists(state.indexes, normalizeIndexes(data.indexes || []));
	const indexes = new Map(list.map((x) => [x.id, x]));
	const deleted = { ...state.deleted };
	for (const [id, at] of Object.entries(data.deleted)) if (!byId.has(id) && !boxes.has(id) && !indexes.has(id) && at > (deleted[id] || "")) deleted[id] = at;
	for (const n of [...data.notes, ...data.boxes, ...(data.indexes || [])]) delete deleted[n.id];
	Object.assign(deleted, folded);
	const trash = mergeTrash(state.trash, data.trash, deleted, new Set(byId.keys()));
	const settings = [["deleted", deleted, null, state.deleted], ["trash", trash, null, state.trash], ["boxes", [...boxes.values()], null, state.boxes], ["indexes", [...indexes.values()], null, state.indexes], ...compareSyncedSettings(data.settings).take];
	const emptyDraft = !state.draft.title && !state.draft.body && !state.draft.files.length;
	if (local && emptyDraft) settings.push(["draft", { title: local.draft.title, body: local.draft.body }], ["draftFiles", local.draft.files]);
	const drafts = local ? [...new Map([...state.drafts, ...local.drafts].map((d) => [d.id, d])).values()].slice(0, 10) : state.drafts;
	if (local) settings.push(["drafts", drafts]);
	if (!state.name && data.name) settings.push(["name", data.name]);
	await db.commit({ put, settings, files: newFiles }, { source: "import" });
	state.notes = await db.allNotes(); state.deleted = await db.getSetting("deleted", {}); state.trash = await db.getSetting("trash", []); state.boxes = await db.getSetting("boxes", []); state.indexes = normalizeIndexes(await db.getSetting("indexes", []));
	if (local && emptyDraft) state.draft = local.draft;
	state.drafts = drafts;
	if (!state.name && data.name) state.name = data.name;
	return { added: put.length, settings: settings.map(([key]) => key), rejected: data.rejected || 0 };
}
