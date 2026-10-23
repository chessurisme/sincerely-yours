// Sharing and deleting a note.
import { db } from "../models/db.js";
import { gcFiles } from "../models/file-cleanup.js";
import { noteImageFiles } from "../models/note-images.js";
import { noteText } from "../models/note.js";
import { state } from "../models/state.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";

export async function shareNote(note) {
	const data = { title: note.title || "From Sincerely Yours", text: noteText(note) };
	// Build the files synchronously so the share still counts as a tap.
	const files = noteImageFiles(note);
	const withFiles = files.length && navigator.canShare && navigator.canShare({ ...data, files });
	if (withFiles) data.files = files;
	if (navigator.share) {
		try {
			await navigator.share(data);
			if (files.length && !withFiles) toast("This browser can't share images, so only the text was shared");
		} catch (e) {
			// AbortError: the user closed the share sheet.
			if (e && e.name !== "AbortError") toast("Could not share this note");
		}
	} else {
		try {
			await navigator.clipboard.writeText(noteText(note));
			toast("Sharing is not available here, so it was copied");
		} catch (_) {
			toast("Sharing is not available on this browser");
		}
	}
}

/** Asks first; `onDeleted` runs once the note is gone (the reader closes itself). */
export function confirmDeleteNote(note, { onDeleted } = {}) {
	showSheet({
		tone: "danger",
		title: "Delete Note",
		text: "Are you sure you want to delete your note? This cannot be undone.",
		actions: [
			{
				label: "Yes, delete note",
				style: "ghost",
				onClick: async () => {
					await db.deleteNote(note.id);
					state.notes = state.notes.filter((n) => n.id !== note.id);
					state.deleted = { ...state.deleted, [note.id]: new Date().toISOString() };
					await db.setSetting("deleted", state.deleted);
					renderThread({ keepScroll: true });
					markDirty({ now: true });
					gcFiles();
					if (onDeleted) onDeleted();
					toast("Note deleted");
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
}
