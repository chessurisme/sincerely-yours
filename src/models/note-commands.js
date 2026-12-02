// Durable note commands. Controllers publish their result only after commit.
import { db } from "./db.js";
import { state } from "./state.js";

export async function saveNoteChange(note, { base = null, clearDraft = false, source = "save", requireBody = false } = {}) {
	const settings = clearDraft ? [["draft", null], ["draftFiles", []]] : [];
	const precondition = requireBody ? ({ notes }) => {
		if (notes.get(note.id)?.body !== base?.body) throw new Error("The card's writing has changed");
	} : null;
	const [saved] = await db.commit({ put: [{ note, base }], settings, precondition }, { source });
	state.notes = [saved, ...state.notes.filter((n) => n.id !== saved.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
	if (clearDraft) state.draft = { title: "", body: "", files: [] };
	return saved;
}
