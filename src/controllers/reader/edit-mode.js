// A card is edited in the Notepad, never in place: the pencil opens the card
// there with the writing alone (to read it beside, split its tab: models/tabs.js). The reader
// only reads (a checklist is still ticked here: controllers/reader/checklist.js).
import { isReadOnly } from "../../models/note.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { $ } from "../../views/dom.js";
import { openEditor } from "../composer/composer.js";
import { flushAnnotation } from "./annotation.js";
import { flushComments } from "./comments.js";

export async function editInNotepad() {
	if (!currentReaderNote() || session.preview >= 0) return;
	// Notes and comments typed beside the card are saved first, so the Notepad starts from them.
	if ((await flushComments()) === false || (await flushAnnotation()) === false) return;
	const n = currentReaderNote();
	if (!n || isReadOnly(n)) return;
	openEditor(n);
}

export function initReaderEditMode() {
	$("#reader-edit").addEventListener("click", editInNotepad);
}
