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
import { isDrawer } from "../views/side.js";
import { go } from "./router.js";
import { openInNewTab } from "./strip.js";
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
	offerToMake(a.dataset.wikilink);
	return true;
}

/** A link to a note that isn't there yet: offer to make it, then open it. */
function offerToMake(title, open = openLinkedNote) {
	showSheet({
		title: "No note yet",
		text: `There's no note called “${title}”. Make one now?`,
		actions: [
			{
				label: "Create note",
				style: "dark",
				onClick: async () => {
					const n = await createLinkedNote(title);
					open(n.id);
				},
			},
			{ label: "Cancel", style: "outline" },
		],
	});
}

// Ctrl + Click on a link in the editor (views/editor/wikilinks.js): the note
// opens in a new tab, so what is being written stays as it is in its own.
function openWhileWriting(id) {
	const path = `note/${id}`;
	if (isDrawer()) go(path);
	else openInNewTab(path);
}

/** Follows a link to another note, saying which one it opens. */
export function openLinkedNote(id) {
	const n = state.notes.find((x) => x.id === id);
	if (!n) return;
	toast(`Moved to “${noteLabel(n)}”`);
	go(`note/${id}`);
}

// The notes the `[[` picker offers, worked out once for each `state.notes`
// (and the note being written or read, which is left out): the picker asks on
// every key, and sorting and labelling every note each time made typing lag.
let offered = { notes: null, editing: null, reading: null, list: [] };
function linkableNotes() {
	const editing = state.editing?.id || null;
	const reading = session.note?.id || null;
	if (offered.notes === state.notes && offered.editing === editing && offered.reading === reading) return offered.list;
	const list = state.notes
		.filter((n) => n.id !== editing && n.id !== reading)
		.sort(byActivity)
		.map((n) => ({ id: n.id, short: shortId(n), target: linkTarget(n), title: n.title || "", label: noteLabel(n), kind: noteKind(n), type: cardType(n) }));
	offered = { notes: state.notes, editing, reading, list };
	return list;
}

export function initNoteLinks() {
	document.addEventListener("sy-wikilink-open", (e) => {
		const target = String(e.detail?.target || "").trim();
		if (!target) return;
		const n = linkedNote(target);
		if (n) openWhileWriting(n.id);
		else offerToMake(target, openWhileWriting);
	});
	setWikiProvider({
		notes: linkableNotes,
		create: async (title) => {
			const n = await createLinkedNote(title);
			return { id: n.id, title: n.title, target: linkTarget(n) };
		},
		resolve: (target) => {
			const n = linkedNote(target);
			return n ? { id: n.id, label: linkName(n), type: cardType(n), done: !!n.doneAt } : null;
		},
	});
}
