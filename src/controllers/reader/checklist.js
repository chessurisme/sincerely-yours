import { saveNoteChange } from "../../models/note-commands.js";
// Checklists in the reader: a box is ticked right on the card (the text is
// changed in the Notepad), and ticked items can be kept below the rest
// ("checked last", saved on the note).
import { currentReaderNote, session } from "../../models/reader-session.js";
import { setCheckboxInMarkdown, sortChecklistMarkdown } from "../../utils/markdown.js";
import { toast } from "../../views/components/sheet.js";
import { renderReaderBody, syncSortButton } from "../../views/reader/content.js";
import { readerBody, readerSortBtn } from "../../views/reader/elements.js";
import { markDirty } from "../sync.js";

async function toggleSortChecked() {
	if (!session.note) return;
	const base = currentReaderNote();
	const on = !base.sortChecked;
	let updated = { ...base, updatedAt: new Date().toISOString() };
	if (on) {
		updated.sortChecked = true;
		updated.body = sortChecklistMarkdown(base.body);
	} else delete updated.sortChecked;
	updated = await saveNoteChange(updated, { base: base });
	session.note = updated;
	session.edited = true;
	markDirty();
	syncSortButton(updated);
	if (updated.body !== base.body) renderReaderBody(updated);
	toast(on ? "Checked items go to the bottom" : "Checked items stay where they are");
}

async function tick(box) {
	const base = currentReaderNote();
	if (!base || session.preview >= 0) return;
	const ticked = setCheckboxInMarkdown(base.body, Number(box.dataset.checkboxIndex), box.checked);
	let updated = { ...base, body: base.sortChecked ? sortChecklistMarkdown(ticked) : ticked, updatedAt: new Date().toISOString() };
	try {
		updated = await saveNoteChange(updated, { base });
	} catch (_) {
		box.checked = !box.checked;
		toast("The checkbox change was not saved. Please try again.");
		return;
	}
	if (!session.note || session.note.id !== updated.id) return;
	session.note = updated;
	session.edited = true;
	markDirty({ now: true });
	// Kept in order: a ticked item moves to the bottom, so the list is drawn again.
	if (updated.body !== ticked) renderReaderBody(updated);
}

export function initReaderChecklist() {
	readerSortBtn.addEventListener("click", toggleSortChecked);
	readerBody.addEventListener("change", (e) => {
		const box = e.target.closest?.('input[type="checkbox"][data-checkbox-index]');
		if (box) tick(box);
	});
}
