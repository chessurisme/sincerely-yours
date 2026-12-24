// A card's notes and comments as a card of their own, kept in step with them.
import { allNotesText } from "../../models/annotation-pages.js";
import { uid } from "../../models/db.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { linkName } from "../../models/note-links.js";
import { pinNumber, pinPlace } from "../../models/pins.js";
import { session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { dayKey } from "../../utils/dates.js";
import { toast } from "../../views/components/sheet.js";
import { commentOrder } from "../../views/reader/comments.js";
import { markDirty } from "../sync.js";

/** The notes, then each comment under its passage, as markdown. */
export function notesMarkdown(n) {
	const parts = [];
	const notes = allNotesText(n);
	if (notes) parts.push(notes);
	for (const c of commentOrder(n)) {
		// A pin has no passage: it says which pin and where.
		if (c.pin) parts.push(`> Pin ${pinNumber(n, c.id)} · on ${pinPlace(c.pin)}`);
		else if (c.quote) parts.push(c.quote.split("\n").map((l) => `> ${l}`).join("\n"));
		if (c.text) parts.push(c.text);
	}
	return parts.join("\n\n");
}

/**
 * A card holding this card's notes and comments. It names the card in its
 * metadata ("From") and stays in step with it: later notes and comments
 * update it, and saving it out again refreshes it rather than making another.
 */
export async function notesToNote(n) {
	const body = notesMarkdown(n);
	if (!body) {
		toast("There are no notes or comments to move out yet");
		return;
	}
	if (separatedNotesOf(n).length) {
		await syncSeparatedNotes(n);
		toast("The separate note is up to date");
		return;
	}
	const now = new Date();
	const note = {
		id: uid(),
		title: `Notes on ${linkName(n)}`,
		body,
		createdAt: now.toISOString(),
		updatedAt: now.toISOString(),
		dayKey: dayKey(now),
		from: n.id,
		fromNotes: true,
	};
	await saveNoteChange(note);
	session.edited = true; // the thread shows it once the reader closes
	markDirty({ now: true });
	toast("Saved as a separate note");
}

const separatedNotesOf = (n) => state.notes.filter((x) => x.fromNotes && x.from === n.id);

/** Brings the cards saved out of this one's notes up to date with them. */
export async function syncSeparatedNotes(n) {
	const body = notesMarkdown(n);
	if (!body) return; // emptied here: the separate card keeps what it had
	for (const sep of separatedNotesOf(n)) {
		const title = /^Notes on /.test(sep.title || "") ? `Notes on ${linkName(n)}` : sep.title;
		if (sep.body === body && sep.title === title) continue;
		const now = new Date().toISOString();
		let updated = { ...sep, title, body, updatedAt: now, editedAt: now };
		updated = await saveNoteChange(updated, { base: sep });
		session.edited = true;
		markDirty();
	}
}
