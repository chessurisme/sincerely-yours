import { saveNoteChange } from "../models/note-commands.js";
// Links between notes ([[Title]]): making a note from a link, following one,
// and what the editor's [[ picker offers (views/editor/wikilinks.js).
import { uid } from "../models/db.js";
import { linkedNote, linkName, linkTarget, noteKind, noteLabel, shortId } from "../models/note-links.js";
import { byActivity, cardType } from "../models/note.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { dayKey } from "../utils/dates.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { setWikiProvider } from "../views/editor/wiki-provider.js";
import { renderThread } from "../views/thread/thread.js";
import { go } from "./router.js";
import { markDirty } from "./sync.js";

/** A new, empty note with this title — made from the `[[` picker or a dangling link. */
async function createLinkedNote(title) {
	const now = new Date();
	const note = { id: uid(), title: title.trim(), body: "", createdAt: now.toISOString(), updatedAt: now.toISOString(), dayKey: dayKey(now) };
	await saveNoteChange(note);
	markDirty({ now: true });
	renderThread({ keepScroll: true });
	toast(`Created “${note.title}”`);
	return note;
}

/** A tap on a capsule: open the note, or offer to make it. Returns true when handled. */
export function wikilinkClick(e) {
	const a = e.target.closest("a.wikilink");
	if (!a) return false;
	e.preventDefault();
	e.stopPropagation();
	if (a.dataset.noteId) {
		openLinkedNote(a.dataset.noteId);
		return true;
	}
	const title = a.dataset.wikilink;
	showSheet({
		title: "No note yet",
		text: `There's no note called “${title}”. Make one now?`,
		actions: [
			{
				label: "Create note",
				style: "dark",
				onClick: async () => {
					const n = await createLinkedNote(title);
					openLinkedNote(n.id);
				},
			},
			{ label: "Cancel", style: "outline" },
		],
	});
	return true;
}

/** Follows a link to another note, saying which one it opens. */
export function openLinkedNote(id) {
	const n = state.notes.find((x) => x.id === id);
	if (!n) return;
	toast(`Moved to “${noteLabel(n)}”`);
	go(`note/${id}`);
}

export function initNoteLinks() {
	setWikiProvider({
		notes: () =>
			state.notes
				.filter((n) => !state.editing || n.id !== state.editing.id)
				.filter((n) => !session.note || n.id !== session.note.id)
				.sort(byActivity)
				.map((n) => ({ id: n.id, short: shortId(n), target: linkTarget(n), title: n.title || "", label: noteLabel(n), kind: noteKind(n), type: cardType(n) })),
		create: async (title) => {
			const n = await createLinkedNote(title);
			return { id: n.id, title: n.title, target: linkTarget(n) };
		},
		resolve: (target) => {
			const n = linkedNote(target);
			return n ? { id: n.id, label: linkName(n), type: cardType(n) } : null;
		},
	});
}
