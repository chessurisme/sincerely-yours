import { saveNoteChange } from "../models/note-commands.js";
// Links between notes ([[Title]]): making a note from a link, following one,
// and what the editor's [[ picker offers (views/editor/wikilinks.js).
import { uid } from "../models/db.js";
import { linkTarget, linkView, noteKind, noteLabel, privateModeFrom, shortId } from "../models/note-links.js";
import { asksForPrivate, isPrivate } from "../models/private-cards.js";
import { parseQuery } from "../models/search.js";
import { byActivity, cardType } from "../models/note.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { dayKey } from "../utils/dates.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { setWikiProvider } from "../views/editor/wiki-provider.js";
import { renderThread } from "../views/thread/thread.js";
import { isDrawer } from "../views/side.js";
import { go } from "./router.js";
import { openCardBeside, openInNewTab } from "./strip.js";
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
		followFromReader(a.dataset.noteId);
		return true;
	}
	// A deleted or private card: nothing to open, and no peek at what it was.
	if (a.dataset.linkState === "deleted" || a.dataset.linkState === "private") {
		toast(a.dataset.linkState === "deleted" ? "That card was deleted" : "That card is private. Search “private” to see it.");
		return true;
	}
	offerToMake(a.dataset.wikilink);
	return true;
}

/**
 * A link followed while reading a card. A card on that card (or the card it sits on)
 * opens beside it, as Settings > Display says (a split by default); any other card
 * opens in a new tab, so the card being read stays where it is. A phone just goes.
 */
function followFromReader(id) {
	const n = state.notes.find((x) => x.id === id);
	const open = session.note;
	if (!n) return;
	if (isDrawer() || !open) return openLinkedNote(id);
	const nested = n.parentId === open.id || (open.parentId && open.parentId === n.id);
	if (nested) openCardBeside(id);
	else openInNewTab(`note/${id}`);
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
	// Private cards are left out unless the search asks for them; notes on cards can be linked too.
	const pool = asksForPrivate(parseQuery(state.query || "")) ? state.notes : state.notes.filter((n) => !isPrivate(n));
	const list = pool
		.filter((n) => n.id !== editing && n.id !== reading)
		.sort(byActivity)
		.map((n) => ({ id: n.id, short: shortId(n), target: linkTarget(n), title: n.title || "", label: noteLabel(n), kind: noteKind(n), type: cardType(n) }));
	offered = { notes: state.notes, editing, reading, list };
	return list;
}

export function initNoteLinks() {
	// Private cards show by name in a link only while one is open, or the search asks for them.
	privateModeFrom(() => isPrivate(session.note ? state.notes.find((n) => n.id === session.note.id) || session.note : null) || isPrivate(state.editing) || asksForPrivate(parseQuery(state.query || "")));
	document.addEventListener("sy-wikilink-open", (e) => {
		const target = String(e.detail?.target || "").trim();
		if (!target) return;
		const view = linkView(target);
		if (view.state === "card") openWhileWriting(view.note.id);
		else if (view.state === "missing") offerToMake(target, openWhileWriting);
		else toast(view.state === "deleted" ? "That card was deleted" : "That card is private. Search “private” to see it.");
	});
	setWikiProvider({
		notes: linkableNotes,
		create: async (title) => {
			const n = await createLinkedNote(title);
			return { id: n.id, title: n.title, target: linkTarget(n) };
		},
		resolve: (target) => {
			const view = linkView(target);
			if (view.state === "missing") return null;
			const n = view.state === "card" ? view.note : null;
			return { id: n ? n.id : "", label: view.label, type: n ? cardType(n) : "", done: !!n?.doneAt, state: view.state };
		},
	});
}
