// Durable note commands. Controllers publish their result only after commit.
import { db } from "./db.js";
import { state } from "./state.js";

export async function saveNoteChange(note, { base = null, clearDraft = false, source = "save" } = {}) {
	const settings = clearDraft ? [["draft", null], ["draftFiles", []]] : [];
	const [saved] = await db.commit({ put: [{ note, base }], settings }, { source });
	state.notes = [saved, ...state.notes.filter((n) => n.id !== saved.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
	if (clearDraft) state.draft = { title: "", body: "", files: [] };
	return saved;
}
