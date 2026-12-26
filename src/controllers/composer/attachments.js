// Adding and removing files in the editor (the composer).
import { report } from "../../models/problems.js";
import * as attFiles from "../../services/attachments.js";
import { composer } from "../../models/composer-session.js";
import { saveDraftFiles } from "../../models/drafts.js";
import { db } from "../../models/db.js";
import { toast } from "../../views/components/sheet.js";
import { renderComposerFiles } from "../../views/composer/attachments.js";
import { editorAttach, editorFile } from "../../views/composer/elements.js";
import { saveNote } from "./composer.js";

/** Store and list the files; returns how many made it. A file that can't be kept says why. */
async function addFiles(files) {
	let added = 0;
	for (const picked of files) {
		const file = await attFiles.withRealType(picked);
		try {
			const meta = await attFiles.describe(file);
			await db.putFile({ id: meta.id, name: meta.name, type: meta.type, size: meta.size, blob: file });
			attFiles.rememberBlob(meta.id, file);
			composer.files.push(meta);
			added++;
			renderComposerFiles();
			saveDraftFiles();
		} catch (e) {
			report("A file could not be added to the note", e, { part: "Files" });
			const full = e && e.name === "QuotaExceededError";
			toast(full ? `Not enough space on this device for ${file.name}` : `Could not attach ${file.name}${e && e.message ? `: ${e.message}` : ""}`);
		}
	}
	return added;
}

export function initComposerAttachments() {
	// A smart table's file cell (views/editor/smart-table-pickers.js) keeps its files
	// with the note, like Attach files; the cell links to each by its id. The
	// note isn't saved here: the person is still writing in the table.
	document.getElementById("editor-body").addEventListener("sy-cell-files", (e) => {
		e.preventDefault();
		const { files, done } = e.detail;
		if (composer.attaching) return done(null);
		composer.attaching = true;
		const before = composer.files.length;
		addFiles(files)
			.then(() => done(composer.files.slice(before)))
			.catch((e) => { report("A file could not be read", e, { level: "warn", part: "Files" }); return done(null); })
			.finally(() => (composer.attaching = false));
	});
	editorAttach.addEventListener("click", () => editorFile.click());
	editorFile.addEventListener("change", async () => {
		const files = Array.from(editorFile.files || []);
		editorFile.value = "";
		if (!files.length || composer.attaching) return;
		// Attaching saves the note straight away, with whatever title and text are already there.
		composer.attaching = true;
		try {
			if (await addFiles(files)) await saveNote();
		} finally {
			composer.attaching = false;
		}
	});
}
