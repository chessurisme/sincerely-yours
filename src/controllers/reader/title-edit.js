// The title in Details is typed into in place, with no Edit mode: Enter or
// a click away saves it, Escape puts the old one back. The view makes it
// typeable (views/reader/content.js: syncTitleEdit); this saves it the same way
// Rename does (card-actions.js: setTitle).
import { noted } from "../../models/problems.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { readerTitle } from "../../views/reader/elements.js";
import { setTitle } from "../card-actions.js";

let before = "";

async function save() {
	const open = currentReaderNote();
	if (!open || !readerTitle.isContentEditable) return;
	// One line: a pasted line break or tab turns into a space.
	const words = readerTitle.textContent.replace(/\s+/g, " ").trim().slice(0, 300);
	if (readerTitle.textContent !== words) readerTitle.textContent = words;
	if (words === before.trim()) return;
	before = words;
	await setTitle(open, words);
	const saved = state.notes.find((x) => x.id === open.id);
	if (saved && session.note && session.note.id === saved.id) session.note = saved;
}

export function initReaderTitleEdit() {
	readerTitle.addEventListener("focus", () => {
		before = readerTitle.textContent;
	});
	readerTitle.addEventListener("keydown", (e) => {
		if (!readerTitle.isContentEditable) return;
		if (e.key === "Enter") {
			e.preventDefault();
			readerTitle.blur();
		} else if (e.key === "Escape") {
			// The reader stays open: only the typing is undone.
			e.preventDefault();
			e.stopPropagation();
			readerTitle.textContent = before;
			readerTitle.blur();
		}
	});
	readerTitle.addEventListener("blur", () => {
		save().catch(noted("A card's title could not be saved", { level: "error", part: "Saving" }));
	});
}
