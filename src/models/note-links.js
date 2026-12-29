// Links between notes: [[Title]].
//
// A link names a note by its title (or, for a note without one, its id). It
// shows as a capsule with a paper icon; a link to a note that doesn't exist
// (yet) is drawn dashed and offers to make it. The editor side is views/editor/wikilinks.js.
import { wikilinkTargets } from "../utils/markdown.js";
import { parsePaletteNote } from "../utils/palette.js";
import { noteType, TYPE_LABEL } from "./card-types.js";
import { notePlainText } from "./note-text.js";
import { attachmentNote, hasAttachments, imageNote } from "./note.js";
import { firstLine } from "./on-this-day.js";
import { isPrivate } from "./private-cards.js";
import { state } from "./state.js";

const labelCache = new Map(); // id -> { at, label }

/**
 * Every card's ID: the first 8 letters and digits of its unique id
 * ("3f2a9c1d"). It's in the card's metadata, and `[[3f2a9c1d]]` links to
 * the card — the way to link a card that has no title.
 */
export function shortId(n) {
	return n.id.replace(/[^a-z0-9]/gi, "").slice(0, 8).toLowerCase();
}

const LINE_MAX = 60;

/**
 * What a link to the note says: its whole title, else the start of its first line,
 * else its first file's whole name. Its ID only when it has none of these.
 * `deep` is off for a link inside that first line, so two cards that link each other end.
 */
export function linkName(n, deep = true) {
	const title = (n.title || "").trim() || (n.article && n.article.title) || "";
	if (title) return title;
	const line = firstLine(n)
		.replace(/\[\[([^[\]\n]+)\]\]/g, (_, target) => (deep ? linkView(target.trim(), false).label : "…"))
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.trim();
	if (line) return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1).trim()}…` : line;
	return (n.attachments && n.attachments[0] && n.attachments[0].name) || `#${shortId(n)}`;
}

/** What goes between the brackets to link the note: its ID, so a new title never breaks the link (the link shows the title). */
export function linkTarget(n) {
	return shortId(n);
}

/** What a note is called in a link: its title, else the start of what's in it. */
export function noteLabel(n) {
	if (n.title && n.title.trim()) return n.title.trim();
	const cached = labelCache.get(n.id);
	if (cached && cached.at === n.updatedAt) return cached.label;
	let label;
	if (n.article) label = n.article.title;
	else if (imageNote(n)) label = "Image";
	else if (attachmentNote(n)) label = n.attachments[0].name;
	else {
		const line = notePlainText({ ...n, title: "" }).split("\n").find((l) => l.trim()) || "";
		label = line.length > 40 ? `${line.slice(0, 40).trim()}…` : line || "Untitled";
	}
	labelCache.set(n.id, { at: n.updatedAt, label });
	return label;
}

export function noteKind(n) {
	if (n.article) return TYPE_LABEL[noteType(n)] || "Article";
	if (imageNote(n)) return "Image";
	if (attachmentNote(n)) return "Files";
	if (!hasAttachments(n) && parsePaletteNote(n.body)) return "Palette";
	return "";
}

// The shortest an ID in a link can be.
const ID_MIN = 6;
const plainId = (id) => id.replace(/[^a-z0-9]/gi, "").toLowerCase();

// Notes by id, by title and by the first letters of the ID, made once for each `state.notes` (a new array on
// every change): every link drawn would otherwise look through all the notes, and Same Space
// asks for every link of every note.
const indexes = new WeakMap();
function linkIndex() {
	let index = indexes.get(state.notes);
	if (!index) {
		const byId = new Map();
		const byTitle = new Map();
		const byStart = new Map();
		for (const n of state.notes) {
			byId.set(n.id, n);
			const id = plainId(n.id);
			const start = id.slice(0, ID_MIN);
			if (byStart.has(start)) byStart.get(start).push({ id, note: n });
			else byStart.set(start, [{ id, note: n }]);
			const title = (n.title || "").trim().toLowerCase();
			// The first note with a title wins, as the search through the list did.
			if (title && !byTitle.has(title)) byTitle.set(title, n);
		}
		index = { byId, byTitle, byStart };
		indexes.set(state.notes, index);
	}
	return index;
}

/** The note a link points at: by id, by title (any case), then by ID ("3f2a9c1d", "#3f2a9c1d"). */
export function linkedNote(target) {
	const raw = target.trim();
	const t = raw.toLowerCase();
	const { byId, byTitle: titled, byStart } = linkIndex();
	const byTitle = byId.get(raw) || titled.get(t);
	if (byTitle) return byTitle;
	const id = t.replace(/^#/, "");
	if (!/^[a-z0-9]{6,}$/.test(id)) return null;
	// An ID can be shortened, as long as it still names exactly one card.
	const hits = (byStart.get(id.slice(0, ID_MIN)) || []).filter((x) => x.id.startsWith(id));
	return hits.length === 1 ? hits[0].note : null;
}

// A changed note is a new object, so what was found in it stays true for as long as it is around.
const targetsKnown = new WeakMap();

/** The [[links]] in a card's text, as written (linkedNote says which card each one is). Read only: the list is shared. */
export function linkTargets(n) {
	let known = targetsKnown.get(n);
	if (!known) targetsKnown.set(n, (known = Object.freeze(wikilinkTargets(n.body))));
	return known;
}

// Whether private cards may show by name in a link: the card open (in the
// reader or the Notepad) is private itself, or the search asks for them.
let privateOn = () => false;
export function privateModeFrom(fn) {
	privateOn = fn;
}

/** Whether a link's target was a card that is now deleted (in the Trash, or gone). */
function deletedTarget(target) {
	const t = target.trim().toLowerCase().replace(/^#/, "");
	if (!/^[a-z0-9-]{6,}$/.test(t)) return false;
	const short = t.replace(/[^a-z0-9]/g, "");
	const ids = [...Object.keys(state.deleted || {}), ...(state.trash || []).map((e) => e.note && e.note.id).filter(Boolean)];
	return ids.some((id) => id === target.trim() || id.replace(/[^a-z0-9]/gi, "").toLowerCase().startsWith(short));
}

/**
 * What a [[link]] shows: { state: "card" | "private" | "deleted" | "missing", note, label }.
 * A link keeps the card's ID and shows its name (linkName). A deleted card is "Deleted card"
 * (never its old title), and a private one "Private card" unless private cards may show.
 */
export function linkView(target, deep = true) {
	const n = linkedNote(target);
	if (n) {
		if (isPrivate(n) && !privateOn()) return { state: "private", note: n, label: "Private card" };
		return { state: "card", note: n, label: linkName(n, deep) };
	}
	if (deletedTarget(target)) return { state: "deleted", note: null, label: "Deleted card" };
	return { state: "missing", note: null, label: target };
}

/** The cards that link here with [[…]], for the reader's About this card. */
export function backlinks(n) {
	return state.notes.filter((x) => x.id !== n.id && linkTargets(x).some((t) => linkedNote(t) === n));
}

/** How many notes link here, for the reader's metadata. */
export function backlinkCount(n) {
	return backlinks(n).length;
}
