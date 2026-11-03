// Clearing stored files nothing points at any more.
import * as att from "./attachments.js";
import { composer } from "./composer-session.js";
import { db } from "./db.js";
import { state } from "./state.js";

/** Drop stored files that no note, draft or share points at any more. */
export async function gcFiles() {
	const keep = new Set([...att.attachmentIndex([...state.notes, ...state.trash.map((e) => e.note)]).keys(), ...state.draft.files.map((a) => a.id), ...composer.files.map((a) => a.id)]);
	const shared = await db.getSetting("sharedDraft", null);
	if (shared) shared.files.forEach((f) => keep.add(f.id));
	for (const id of await db.fileIds()) {
		if (keep.has(id)) continue;
		await db.deleteFile(id);
		att.forget(id);
	}
}
