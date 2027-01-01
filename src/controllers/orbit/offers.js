// Does what Orbit offers: finds cards, makes a note, changes, sorts or deletes cards.
// Finding only reads, so it is done as the answer comes. Everything else runs from a tap on
// its button and nowhere else: words inside a saved page could talk an AI into asking.
import { boardNotes, BOARD_SIZE } from "../../models/board.js";
import { hasChildren } from "../../models/child-cards.js";
import { backLabel, withBackOn } from "../../models/come-back.js";
import { uid } from "../../models/db.js";
import { addToIndex, createIndex, deleteIndex, findIndex, freeIndexName, removeFromIndex } from "../../models/indexes.js";
import { shortId } from "../../models/note-links.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { isCanvas, isReadOnly } from "../../models/note.js";
import { homesFor, looseCards } from "../../models/orbit-homes.js";
import { findCards, MAX_FOUND, MAX_GATHER } from "../../models/orbit-offers.js";
import { weekOf } from "../../models/orbit-week.js";
import { mayAsk } from "../../models/orbit-words.js";
import { session } from "../../models/reader-session.js";
import { bestFirst, searchNotes } from "../../models/search.js";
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

/** A card's closest cards in Same Space, without the ones Orbit may not see: [{ note, s, e }]. Empty until its list is read. */
const near = (n) => (rowFor(shortId(n))?.all || []).map((e) => ({ note: noteByShort(e.to), s: e.s, e })).filter((x) => mayAsk(x.note));

/** The last seven days, once Same Space's lists are read (readNear). */
export const lastWeek = () => weekOf(state.notes, near);
export const readNear = async () => cacheLoaded() || loadCache();

/** Cards in no Index, the ones a home is known for first, then the newest. `only`: of these cards. */
export async function lostOffer(o, only = null) {
	await readNear();
	const loose = looseCards().filter((n) => !only || only.has(n.id));
	const homes = homesFor(loose, { notes: state.notes, indexes: state.indexes, near });
	const found = loose.sort((a, b) => !!homes[b.id] - !!homes[a.id] || (a.createdAt < b.createdAt ? 1 : -1)).slice(0, MAX_FOUND).map((n) => n.id);
	return { ...o, found, homes: Object.fromEntries(found.filter((id) => homes[id]).map((id) => [id, homes[id]])) };
}

/** The offers that can be done here, with the cards a search or Same Space finds already in them. */
export async function readyOffers(offers) {
	const out = [];
	for (const o of offers) {
		if (o.do === "write" && !writable(noteOf(o.cards[0]))) continue;
		if (o.found) out.push(o); // found already, by Orbit itself (models/orbit-alone.js)
		else if (o.do === "find" || o.do === "gather") {
			const may = state.notes.filter(mayAsk);
			out.push({ ...o, found: findCards(o.words, (words) => bestFirst(searchNotes(may, words), words), o.do === "gather" ? MAX_GATHER : MAX_FOUND).map((n) => n.id) });
		} else if (o.do === "lost") out.push(await lostOffer(o));
		else if (o.do === "near") {
			await readNear();
			out.push({ ...o, found: near(noteOf(o.cards[0])).slice(0, MAX_FOUND).map((x) => x.note.id) });
		} else out.push(o);
	}
	return out;
}

function indexesChanged() {
	window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added: 0 } }));
	markDirty({ now: true });
}

/** Puts cards in the Index named `name`, made when there is none, with Undo. Resolves its ID. */
async function intoIndex(name, cards, onUndo) {
	const old = state.indexes.find((x) => x.name.toLowerCase() === name.toLowerCase());
	const has = new Set((old?.entries || []).map((e) => e.id));
	const fresh = cards.filter((c) => !has.has(c.id));
	const index = old || (await createIndex({ name: freeIndexName(name), noteIds: cards.map((c) => c.id) }));
	// Last first, so they keep their order.
	if (old) for (const c of [...fresh].reverse()) await addToIndex(old.id, "note", c.id);
	indexesChanged();
	toast(fresh.length ? `Added to ${index.name}` : `Already in ${index.name}`, undefined, fresh.length ? {
		label: "Undo",
		onClick: async () => {
			// An Index changed since it was made is the person's now: only these cards leave it.
			if (!old && findIndex(index.id)?.updatedAt === index.updatedAt) await deleteIndex(index.id);
			else for (const c of fresh) await removeFromIndex(index.id, "note", c.id);
			indexesChanged();
			onUndo?.();
		},
	} : null);
	return index.id;
}

/** Gives a card in no Index its home. */
export async function giveHome(cardId, indexId, onUndo) {
	const [card, index] = [noteOf(cardId), findIndex(indexId)];
	if (mayAsk(card) && index) await intoIndex(index.name, [card], onUndo);
}

/** Saves a note, as written by an answer. */
export async function newNote({ title = "", body = "" }) {
	const now = new Date();
	const note = { id: uid(), title, body, createdAt: now.toISOString(), updatedAt: now.toISOString(), dayKey: dayKey(now) };
	await saveNoteChange(note);
	changed();
	return note.id;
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
	create: (o) => newNote({ title: o.title, body: o.text }),
	write: (o, [n], undo) => changeCards([n], (c) => ({ ...c, body: [c.body.trimEnd(), o.text].filter(Boolean).join("\n\n"), versions: withVersion(c, `${c.body}\n\n${o.text}`) }), "Added to the note", undo),
	rename: (o, [n], undo) => changeCards([n], (c) => ({ ...c, title: o.title }), "Renamed", undo),
	tag: (o, cards, undo) =>
		changeCards(cards, (c) => {
			const has = new Set((c.tags || []).map((t) => t.toLowerCase()));
			const more = o.tags.filter((t) => !has.has(t));
			return more.length ? { ...c, tags: [...(c.tags || []), ...more] } : c;
		}, "Tags added", undo),
	index: (o, cards, undo) => intoIndex(o.title, cards, undo),
	gather: (o, cards, undo) => intoIndex(o.title, cards, undo),
	async pin(o, [n], undo) {
		if (!n.pinnedAt && boardNotes().length >= BOARD_SIZE) return toast(`Home holds ${BOARD_SIZE} pinned cards. Unpin one first`), "";
		await changeCards([n], (c) => (c.pinnedAt ? c : { ...c, pinnedAt: new Date().toISOString() }), "Pinned to Home", undo);
	},
	back: (o, cards, undo) => changeCards(cards, (c) => (c.backOn === o.day ? c : withBackOn(c, o.day)), `Comes back to Home on ${backLabel(o.day)}`, undo),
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
