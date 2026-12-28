// After a commit, the cards it touched are read back from storage, where another tab's
// edit may have been joined in. Only those: reading every card copies every pasted
// picture too, which froze a big collection for seconds each time one card was deleted.
import { db } from "./db.js";
import { state } from "./state.js";

/** Puts the cards with these ids in `state.notes` as they are stored now; one that is gone leaves it. */
export async function rereadNotes(ids) {
	const found = await db.notesById([...new Set(ids)]);
	const touched = new Set(ids);
	// Read after the wait: a card saved meanwhile stays as it was saved.
	const next = [];
	for (const n of state.notes) {
		if (!touched.has(n.id)) next.push(n);
		else if (found.has(n.id)) {
			next.push(found.get(n.id));
			found.delete(n.id);
		}
	}
	// Newest first, as db.allNotes gives them.
	state.notes = [...found.values(), ...next].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}
