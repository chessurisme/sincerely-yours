import { report } from "../../models/problems.js";
import { saveNoteChange } from "../../models/note-commands.js";
// Checklists in the reader: a box is ticked right on the card (the text is
// changed in the Notepad), and ticked items can be kept below the rest
// ("checked last", saved on the note).
import { currentReaderNote, session } from "../../models/reader-session.js";
import { setCheckboxInMarkdown, sortChecklistMarkdown } from "../../utils/markdown.js";
import { toast } from "../../views/components/sheet.js";
import { renderReaderBody, syncSortButton } from "../../views/reader/content.js";
import { readerBody, readerSortBtn } from "../../views/reader/elements.js";
import { refreshCheckboxCalculation } from "../../views/smart-cells.js";
import { markDirty } from "../sync.js";
import { haptic } from "../../utils/haptics.js";

let pending = Promise.resolve();

async function toggleSortChecked() {
	if (!session.note) return;
	const base = currentReaderNote();
	const on = !base.sortChecked;
	let updated = { ...base, updatedAt: new Date().toISOString() };
	if (on) {
		updated.sortChecked = true;
		updated.body = sortChecklistMarkdown(base.body);
	} else delete updated.sortChecked;
	updated = await saveNoteChange(updated, { base, requireBody: true });
	markDirty();
	if (session.note?.id !== updated.id || session.preview >= 0) return;
	session.note = updated;
	session.edited = true;
	syncSortButton(updated);
	if (updated.body !== base.body) renderReaderBody(updated);
	toast(on ? "Checked items go to the bottom" : "Checked items stay where they are");
}

async function tick(box, checked) {
	const base = currentReaderNote();
	if (!base || session.preview >= 0 || !readerBody.contains(box)) return;
	if (session.checkboxBody !== base.body) {
		renderReaderBody(base);
		toast("This card changed. Try the checkbox again.");
		return;
	}
	const address = box.dataset.smartCheckbox;
	let smart, column, ticked, updated;
	try {
		if (address) {
			const [table, row, index] = address.split(":").map(Number);
			column = index;
			const { setSmartCheckboxInMarkdown } = await import("../../models/markdown-schema.js");
			smart = setSmartCheckboxInMarkdown(base.body, table, row, column, checked);
			if (!smart) throw new Error("The checkbox cell could not be found");
			ticked = smart.body;
		} else ticked = setCheckboxInMarkdown(base.body, Number(box.dataset.checkboxIndex), checked);
		haptic("tap");
		const body = !smart && base.sortChecked ? sortChecklistMarkdown(ticked) : ticked;
		updated = body === base.body ? base : await saveNoteChange({ ...base, body, updatedAt: new Date().toISOString() }, { base, requireBody: true });
	} catch (e) {
		report("A checkbox could not be saved", e, { part: "Saving" });
		if (box.checked === checked) box.checked = box.defaultChecked;
		toast("The checkbox change was not saved. Please try again.");
		return;
	}
	if (updated !== base) markDirty({ now: true });
	if (session.note?.id !== updated.id) return;
	session.note = updated;
	session.edited ||= updated !== base;
	if (session.preview >= 0) return;
	// Kept in order: a ticked item moves to the bottom, so the list is drawn again.
	if (updated.body !== ticked || !readerBody.contains(box)) {
		if (session.checkboxBody !== updated.body) renderReaderBody(updated);
		return;
	}
	session.checkboxBody = updated.body;
	box.defaultChecked = checked;
	if (smart) refreshCheckboxCalculation(box, column, smart.column);
}

export function initReaderChecklist() {
	readerSortBtn.addEventListener("click", () => {
		const id = session.note?.id;
		pending = pending.then(() => {
			if (session.note?.id === id) return toggleSortChecked();
		}).catch((e) => { report("The order of a checklist could not be saved", e, { part: "Saving" }); toast("The checklist order was not saved. Please try again."); });
	});
	readerBody.addEventListener("change", (e) => {
		const box = e.target.closest?.("input:is([data-checkbox-index], [data-smart-checkbox])");
		if (!box) return;
		const checked = box.checked;
		pending = pending.then(() => tick(box, checked));
	});
}
