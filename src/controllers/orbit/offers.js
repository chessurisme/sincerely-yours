// Does what Orbit offers: finds cards, makes a note, changes, sorts or deletes cards.
// Finding only reads, so it is done as the answer comes. Everything else runs from a tap on
// its button and nowhere else: words inside a saved page could talk an AI into asking.
import { boardNotes, BOARD_SIZE } from "../../models/board.js";
import { hasChildren } from "../../models/child-cards.js";
import { withBackOn } from "../../models/come-back.js";
import { uid } from "../../models/db.js";
import { addToIndex, createIndex, freeIndexName } from "../../models/indexes.js";
import { shortId } from "../../models/note-links.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { isCanvas, isReadOnly } from "../../models/note.js";
import { findCards, MAX_FOUND } from "../../models/orbit-offers.js";
import { mayAsk } from "../../models/orbit-words.js";
import { session } from "../../models/reader-session.js";
import { searchNotes } from "../../models/search.js";
import { cacheLoaded, loadCache, noteByShort, rowFor } from "../../models/space-cache.js";
import { state } from "../../models/state.js";
import { withVersion } from "../../models/versions.js";
import { dayKey } from "../../utils/dates.js";
import { toast } from "../../views/components/sheet.js";
import { renderThread } from "../../views/thread/thread.js";
import { deleteNote, trashWithUndo } from "../note-actions.js";
import { renderRoute } from "../route.js";
import { markDirty } from "../sync.js";

const noteOf = (id) => state.notes.find((n) => n.id === id);
/** Its own words can be added to: a link card's are the page's, a canvas's are its drawing. */
const writable = (n) => !!n && !n.article && !isCanvas(n) && !isReadOnly(n);

/** The offers that can be done here, with the cards a search or Same Space finds already in them. */
export async function readyOffers(offers) {
	const out = [];
	for (const o of offers) {
		if (o.do === "write" && !writable(noteOf(o.cards[0]))) continue;
		if (o.do === "find") {
			const may = state.notes.filter(mayAsk);
			out.push({ ...o, found: findCards(o.words, (words) => searchNotes(may, words)).map((n) => n.id) });
		} else if (o.do === "near") {
			if (!cacheLoaded()) await loadCache();
			const near = (rowFor(shortId(noteOf(o.cards[0])))?.all || []).map((e) => noteByShort(e.to)).filter(mayAsk);
			out.push({ ...o, found: near.slice(0, MAX_FOUND).map((n) => n.id) });
		} else out.push(o);
	}
	return out;
}

function changed() {
	renderThread({ keepScroll: true });
	markDirty({ now: true });
	// The card open behind the chat shows the change too.
	if (session.note) renderRoute({ refresh: true });
}

/** Changes cards with `change` and offers Undo, which puts each back unless it was changed again since. */
async function changeCards(cards, change, said, onUndo) {
	const pairs = [];
	for (const was of cards) {
		const next = change(was);
		if (next !== was) pairs.push([was, await saveNoteChange({ ...next, updatedAt: new Date().toISOString() }, { base: was })]);
	}
	changed();
	toast(pairs.length ? said : "It was like that already", undefined, pairs.length ? {
		label: "Undo",
		onClick: async () => {
			for (const [was, now] of pairs) {
				const cur = noteOf(now.id);
				if (cur && cur.updatedAt === now.updatedAt) await saveNoteChange({ ...was, updatedAt: new Date().toISOString() }, { base: cur });
			}
			changed();
			onUndo?.();
		},
	} : null);
	return pairs;
}

const DO = {
	async create(o) {
		const now = new Date();
		const note = { id: uid(), title: o.title || "", body: o.text || "", createdAt: now.toISOString(), updatedAt: now.toISOString(), dayKey: dayKey(now) };
		await saveNoteChange(note);
		changed();
		return note.id;
	},
	write: (o, [n], undo) => changeCards([n], (c) => ({ ...c, body: [c.body.trimEnd(), o.text].filter(Boolean).join("\n\n"), versions: withVersion(c, `${c.body}\n\n${o.text}`) }), "Added to the note", undo),
	rename: (o, [n], undo) => changeCards([n], (c) => ({ ...c, title: o.title }), "Renamed", undo),
	tag: (o, cards, undo) =>
		changeCards(cards, (c) => {
			const has = new Set((c.tags || []).map((t) => t.toLowerCase()));
			const more = o.tags.filter((t) => !has.has(t));
			return more.length ? { ...c, tags: [...(c.tags || []), ...more] } : c;
		}, "Tags added", undo),
	async index(o, cards) {
		const old = state.indexes.find((x) => x.name.toLowerCase() === o.title.toLowerCase());
		const index = old || (await createIndex({ name: freeIndexName(o.title), noteIds: cards.map((c) => c.id) }));
		if (old) for (const c of cards) await addToIndex(old.id, "note", c.id);
		window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added: 0 } }));
		markDirty({ now: true });
		return index.id;
	},
	async pin(o, [n], undo) {
		if (!n.pinnedAt && boardNotes().length >= BOARD_SIZE) return toast(`Home holds ${BOARD_SIZE} pinned cards. Unpin one first`), "";
		await changeCards([n], (c) => (c.pinnedAt ? c : { ...c, pinnedAt: new Date().toISOString() }), "Pinned to Home", undo);
	},
	back: (o, [n], undo) => changeCards([n], (c) => withBackOn(c, o.day), "It comes back to Home that day", undo),
	summary(o, [n]) {
		window.dispatchEvent(new CustomEvent("sy-ai-send", { detail: { id: n.id, again: true } }));
	},
	async delete(o, cards) {
		// A card with notes on it asks what happens to them, so it goes the long way.
		if (cards.length === 1 && hasChildren(state.notes, cards[0].id)) {
			return new Promise((done) => deleteNote(cards[0], { onDeleted: () => done("yes") }));
		}
		if (cards.some((c) => hasChildren(state.notes, c.id))) return toast("One of these cards has notes on it. Delete that one by itself."), "";
		await trashWithUndo(cards);
	},
};

/** Does an offer, now that its button was tapped. Resolves what to keep as its `done`, or "" when it was not done. `onUndo` runs when it is taken back. */
export async function doOffer(offer, onUndo) {
	const cards = (offer.cards || []).map(noteOf).filter(mayAsk);
	if (offer.cards && !cards.length) return toast("This card is gone"), "";
	const got = await DO[offer.do](offer, cards, onUndo);
	return got === "" ? "" : typeof got === "string" ? got : "yes";
}
