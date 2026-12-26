// Sharing and deleting a note.
import { noted, report } from "../models/problems.js";
import { hasChildren } from "../models/child-cards.js";
import { shortId } from "../models/note-links.js";
import { state } from "../models/state.js";
import { log } from "../models/telemetry.js";
import { moveToTrash, restoreFromTrash } from "../models/trash.js";
import { noteImageFiles } from "../models/note-images.js";
import { noteText } from "../models/note.js";
import { toast } from "../views/components/sheet.js";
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
			if (e && e.name !== "AbortError") {
				report("The card could not be shared", e, { level: "warn", part: "Sharing" });
				toast("Could not share this note");
			}
		}
	} else {
		try {
			await navigator.clipboard.writeText(noteText(note));
			toast("Sharing is not available here, so it was copied");
		} catch (e) {
			report("The card could not be shared or copied", e, { level: "warn", part: "Sharing" });
			toast("Sharing is not available on this browser");
		}
	}
}

/** What shows the cards by name draws them again: the reader's Cards tab and an open Index. */
function cardsChanged() {
	renderThread({ keepScroll: true });
	markDirty({ now: true });
	document.dispatchEvent(new CustomEvent("sy-child-cards"));
	window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added: 0 } }));
}

/**
 * Moves cards to the Trash and offers Undo in the toast. `released`: notes
 * that were taken off a deleted card to be kept; Undo puts them back on it.
 * `onDeleted` runs once the cards are gone.
 */
export async function trashWithUndo(cards, { released = [], onDeleted } = {}) {
	await moveToTrash(cards);
	const n = cards.length;
	log("Trash", `${n} card${n === 1 ? "" : "s"} moved to Trash${n === 1 ? ` (${shortId(cards[0])})` : ""}`);
	if (onDeleted) onDeleted();
	cardsChanged();
	haptic("warning");
	let undone = false;
	const undo = {
		label: "Undo",
		onClick: async () => {
			undone = true;
			const back = await restoreFromTrash(cards.map((c) => c.id));
			if (released.length) await (await import("./child-cards.js")).putBack(released);
			log("Trash", `${back} card${back === 1 ? "" : "s"} brought back (Undo)`);
			cardsChanged();
			toast(back === 1 ? "Your card is back" : `${back} cards are back`);
		},
	};
	toast(n === 1 ? "Moved to Trash" : `${n} cards moved to Trash`, undefined, undo);
	// A 24-hour link stops with its card. Saying so keeps Undo in reach, and never talks over what came after it.
	import("./share.js").then((m) => m.stopSharesOf(cards, { say: (msg) => undone || toast(msg, undefined, undo) })).catch(noted("The share links of deleted cards could not be stopped", { part: "Sharing" }));
}

/**
 * Deletes a card at once, with Undo: no question first, since the Trash keeps
 * it anyway. Only a card with notes on it asks, because what happens to the
 * notes is a real choice. `onDeleted` runs once the note is gone (the reader closes itself).
 */
export function deleteNote(note, { onDeleted } = {}) {
	const trash = (cards, { released } = {}) => trashWithUndo(cards, { released, onDeleted });
	const failed = (e) => {
		report("A card could not be deleted", e, { part: "Trash" });
		toast((e && e.message) || "Could not delete this card. Please try again.", 5000);
	};
	if (hasChildren(state.notes, note.id)) return void import("./child-cards.js").then((m) => m.askAboutNotes(note, trash)).catch(failed);
	// The newest copy, not the one a menu was opened with.
	trash([state.notes.find((n) => n.id === note.id) || note]).catch(failed);
}
