// Sharing and deleting a note.
import { hasChildren } from "../models/child-cards.js";
import { shortId } from "../models/note-links.js";
import { state } from "../models/state.js";
import { log } from "../models/telemetry.js";
import { moveToTrash, TRASH_DAYS } from "../models/trash.js";
import { noteImageFiles } from "../models/note-images.js";
import { noteText } from "../models/note.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";
import { haptic } from "../utils/haptics.js";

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
	// A card with notes on it asks what happens to them (controllers/child-cards.js).
	if (hasChildren(state.notes, note.id)) {
		import("./child-cards.js").then((m) =>
			m.askAboutNotes(note, async (cards) => {
				await moveToTrash(cards);
				import("./share.js").then((s) => s.stopSharesOf(cards));
				log("Trash", `${cards.length} card${cards.length === 1 ? "" : "s"} moved to Trash (${shortId(note)} and its notes)`);
				renderThread({ keepScroll: true });
				markDirty({ now: true });
				if (onDeleted) onDeleted();
				haptic("warning");
				toast("Moved to Trash");
			}),
		);
		return;
	}
	showSheet({
		tone: "danger",
		title: "Move to Trash",
		text: `This note goes to the Trash. You can bring it back for ${TRASH_DAYS} days. Type “trash” in the search to find it.`,
		actions: [
			{
				label: "Yes, move to Trash",
				style: "ghost",
				onClick: async () => {
					await moveToTrash([note]);
					import("./share.js").then((m) => m.stopSharesOf([note]));
					log("Trash", `1 card moved to Trash (${shortId(note)})`);
					renderThread({ keepScroll: true });
					markDirty({ now: true });
					if (onDeleted) onDeleted();
					haptic("warning");
					toast("Moved to Trash");
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
}
