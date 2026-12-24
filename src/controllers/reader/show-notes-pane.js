// Opening the notes pane beside a card (its buttons and menu: notes-pane.js).
import { db } from "../../models/db.js";
import { session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { applyNotesHidden, setNotesOpen } from "../../views/reader/notes-pane.js";

/** Whether the pane has room beside the card. On a phone it is a drawer. */
export const wide = () => window.matchMedia("(min-width: 900px)").matches;

/** Bring the pane back (if tucked away) on one of its parts. */
export function showNotesPane(tab) {
	// Only a computer's X tucks the panel away (views/reader/notes-pane.js: notesTucked).
	if (state.readerNotesHidden && wide()) {
		state.readerNotesHidden = false;
		db.setSetting("readerNotesHidden", false);
	}
	session.notesTab = tab;
	applyNotesHidden();
	setNotesOpen(true, { focus: tab === "notes" });
}
