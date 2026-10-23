// Checklists: a checklist note opens ready to tick and type (edit mode), and
// can keep its ticked items below the rest ("checked last", saved on the note).
import { db } from "../../models/db.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { sortChecklistMarkdown } from "../../utils/markdown.js";
import { toast } from "../../views/components/sheet.js";
import { renderReaderBody, syncSortButton } from "../../views/reader/content.js";
import { readerEditor, readerSortBtn } from "../../views/reader/elements.js";
import { markDirty } from "../sync.js";
import { saveEdit } from "./edit-mode.js";

async function toggleSortChecked() {
	if (!session.note) return;
	if (session.mode === "edit") saveEdit();
	const base = currentReaderNote();
	const on = !base.sortChecked;
	const updated = { ...base, updatedAt: new Date().toISOString() };
	if (on) {
		updated.sortChecked = true;
		updated.body = sortChecklistMarkdown(base.body);
	} else delete updated.sortChecked;
	session.note = updated;
	session.edited = true;
	state.notes = state.notes.map((x) => (x.id === updated.id ? updated : x));
	await db.putNote(updated);
	markDirty();
	syncSortButton(updated);
	if (session.mode === "edit") readerEditor.setSortChecked(on);
	else if (updated.body !== base.body) renderReaderBody(updated);
	toast(on ? "Checked items go to the bottom" : "Checked items stay where they are");
}

export function initReaderChecklist() {
	readerSortBtn.addEventListener("click", toggleSortChecked);
}
