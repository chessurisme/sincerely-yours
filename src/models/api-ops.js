// Changes asked for through the API (api/v1.js, api/mcp.js).
//
// The server never rewrites the backup: that is this app's job, and a
// half-written volume would stop every device's sync. Instead each change
// is left on Drive as a small file of its own, an "op". The server lays the
// waiting ops over the backup when it reads, so a caller sees its own
// change at once; the app takes them in for real on its next sync
// (controllers/api-inbox.js) and removes the files.
//
// An op: { id, at, by, type, … }. `at` is when it was asked, `by` the key
// that asked. By type:
//   create        note: { id, title, body, tags, canvas?, parentId? } (with a canvas, a canvas card;
//                 with parentId, a note on that card, models/child-cards.js)
//   canvas.set    noteId, canvas (a canvas card's whole board, drawn again)
//   update        noteId, title?, body?, completed?
//   tag           noteId, add: [], remove: []
//   move          noteId, parentId (into that card as one of its notes; "" takes it out)
//   order         noteId, to (a note's place among its card's notes, 0 first)
//   copy          noteId, newId, parentId (a copy of the card, as a note on that card)
//   pin           noteId, on
//   delete        noteId, withNotes? (its notes go to the trash too; else they stay as cards)
//   restore       noteId
//   space.create  box: { id, name }
//   space.add     boxId, noteId
//   space.remove  boxId, noteId
//   index.create  index: { id, name, note?, about?, follow?, noteIds?, indexIds?, sort?, view? }, intoId? (a section of that Index)
//   index.update  indexId, name?, note?, sort?, pinned?, view?, about? (null: none), follow?
//   index.delete  indexId (the Index alone: never a card)
//   index.add     indexId, kind ("note" | "index"), itemId
//   index.remove  indexId, kind, itemId
//   index.move    indexId, kind, itemId, to (0 first; the Index turns to My order)
//
// The Index ops work on the Indexes as the app shows them: shelves (boxes)
// not merged yet are merged first (models/index-rules.js: shelvesToIndexes).
//
// No DOM, no storage and no shared state here: the server runs this for
// many people at once, and the tests run it on its own.

import { docText, normalizeCanvas } from "./canvas.js";
import { titleFromHeading } from "./note-title.js";
import { canCopyInto, canMoveInto, copyIntoCard, intoCard, nextOrder, outOfCard, reorderChildren } from "./child-cards.js";
import { addEntry, cleanIndexName, cleanSort, fitsAbout, isManual, makeIndex, MAX_INDEX_NOTE, moveEntry, normalizeIndexes, readAbout, removeEntry, setSort, shelvesToIndexes, sortIndexes, togglePinned, wouldLoop } from "./index-rules.js";
import { cardType } from "./note.js";
import { isPrivate } from "./private-cards.js";

export const OP_PREFIX = "sy-api-op-";
export const KEYS_FILE = "sy-api-keys.json";
export const SEEN_FILE = "sy-api-seen.json";
export const BOARD_SIZE = 100; // models/board.js: the pinned cards on Home
export const MAX_BOX_NAME = 40;
export const MAX_BODY = 2_000_000;
const SAFE_ID = /^[\w-]{1,100}$/;

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const validAt = (v) => typeof v === "string" && !isNaN(Date.parse(v));

// A file a card keeps (models/attachments.js). The bytes are already on Drive
// as "sy-file-<id>" when the op is written (api/_api-files.js); the app
// reads the picture or sound's size once it has the bytes (controllers/api-inbox.js).
const FILE_KINDS = ["image", "audio", "file"];
export const MAX_FILES_PER_CARD = 10;
export function cleanAttachment(a) {
	if (!a || !SAFE_ID.test(a.id || "")) return null;
	const name = [...str(a.name, 200)].filter((c) => c.charCodeAt(0) > 31 && c.charCodeAt(0) !== 127 && c !== "/" && c !== "\\").join("").trim() || "file";
	const type = /^[\w.+-]{1,50}\/[\w.+-]{1,50}$/.test(a.type || "") ? a.type : "";
	return { id: a.id, name, type, size: Number.isFinite(a.size) && a.size >= 0 ? Math.floor(a.size) : 0, kind: FILE_KINDS.includes(a.kind) ? a.kind : "file" };
}
const cleanAttachments = (list) => (Array.isArray(list) ? list.map(cleanAttachment).filter(Boolean).slice(0, MAX_FILES_PER_CARD) : []);

/** A tag as the app keeps it: lowercase, no "#", at most 40 letters (models/tags.js). */
export function cleanTag(t) {
	return typeof t === "string" ? t.replace(/^#+/, "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 40) : "";
}

function cleanTags(list) {
	const out = [];
	for (const t of Array.isArray(list) ? list : []) {
		const tag = cleanTag(t);
		if (tag && !out.includes(tag)) out.push(tag);
	}
	return out.slice(0, 30);
}

const cleanName = (name) => str(name, 200).replace(/\s+/g, " ").trim().slice(0, MAX_BOX_NAME);

// The day a card is filed under. The server doesn't know the reader's
// clock, so it's the day in UTC; the app keeps it as it comes.
const dayOf = (iso) => iso.slice(0, 10);

const safeIds = (list) => (Array.isArray(list) ? [...new Set(list.filter((id) => typeof id === "string" && SAFE_ID.test(id)))].slice(0, 500) : []);

/** What the Smart Indexer follows, as an op may say it: { tag } or { pattern } (never a box: those come from the Shelf). */
function cleanAboutOp(about) {
	if (!about || typeof about !== "object") return null;
	if (typeof about.pattern === "string") {
		// Slashes make even a plain word read as a pattern; it is kept as the app keeps a typed one.
		const inner = about.pattern.trim().replace(/^\/|\/$/g, "");
		return readAbout(`/${inner}/`).about ? { pattern: inner } : null;
	}
	return readAbout(typeof about.tag === "string" ? about.tag : "").about || null;
}

/**
 * What an Index's sort reads about each entry (as models/indexes.js: entryFacts
 * does in the app), worked out from the cards and Indexes passed in.
 */
function factsFor(notes, indexes) {
	const of = (e) => (e.kind === "note" ? notes.get(e.id) : indexes.get(e.id));
	const nameOf = (n) => (n.title || "").trim() || (n.article && n.article.title) || (n.body || "").split("\n").map((l) => l.replace(/^[#>*\-\s\d.]+/, "").trim()).find(Boolean) || "";
	return {
		name: (e) => {
			const x = of(e);
			return !x ? "" : e.kind === "note" ? nameOf(x) : x.name;
		},
		modified: (e) => {
			const x = of(e);
			return (x && (x.editedAt || x.updatedAt)) || e.addedAt;
		},
		type: (e) => {
			const x = of(e);
			if (!x) return "";
			if (e.kind === "index") return "Index";
			try {
				return cardType(x);
			} catch (_) {
				return "note";
			}
		},
	};
}

/** An op as it should be, or null when it can't be used. */
export function normalizeOp(op) {
	if (!op || typeof op !== "object" || !SAFE_ID.test(op.id || "") || !validAt(op.at)) return null;
	const base = { id: op.id, at: op.at, by: str(op.by, 100), type: op.type };
	const noteId = SAFE_ID.test(op.noteId || "") ? op.noteId : "";
	const boxId = SAFE_ID.test(op.boxId || "") ? op.boxId : "";
	const indexId = SAFE_ID.test(op.indexId || "") ? op.indexId : "";
	switch (op.type) {
		case "create": {
			const n = op.note;
			if (!n || !SAFE_ID.test(n.id || "") || typeof n.body !== "string") return null;
			// A board that can't be read makes no card, not an empty note.
			const canvas = n.canvas === undefined ? null : normalizeCanvas(n.canvas);
			if (n.canvas !== undefined && !canvas) return null;
			// A note on another card (models/child-cards.js): the card it goes on.
			const parentId = SAFE_ID.test(n.parentId || "") ? n.parentId : "";
			return { ...base, note: { id: n.id, title: str(n.title, 300), body: n.body.slice(0, MAX_BODY), tags: cleanTags(n.tags), attachments: cleanAttachments(n.attachments), ...(canvas ? { canvas } : {}), ...(parentId ? { parentId } : {}) } };
		}
		case "canvas.set": {
			const canvas = normalizeCanvas(op.canvas);
			return noteId && canvas ? { ...base, noteId, canvas } : null;
		}
		case "file.add": {
			const a = cleanAttachment(op.attachment);
			return noteId && a ? { ...base, noteId, attachment: a } : null;
		}
		case "update": {
			if (!noteId) return null;
			return {
				...base,
				noteId,
				...(typeof op.title === "string" ? { title: op.title.slice(0, 300) } : {}),
				...(typeof op.body === "string" ? { body: op.body.slice(0, MAX_BODY) } : {}),
				...(typeof op.completed === "boolean" ? { completed: op.completed } : {}),
			};
		}
		case "tag":
			return noteId ? { ...base, noteId, add: cleanTags(op.add), remove: cleanTags(op.remove) } : null;
		case "move":
			// Into another card as one of its notes, or out again ("" for its own card).
			return noteId && (op.parentId === "" || SAFE_ID.test(op.parentId || "")) ? { ...base, noteId, parentId: op.parentId } : null;
		case "order":
			return noteId && Number.isInteger(op.to) && op.to >= 0 ? { ...base, noteId, to: op.to } : null;
		case "copy":
			return noteId && SAFE_ID.test(op.newId || "") && SAFE_ID.test(op.parentId || "") ? { ...base, noteId, newId: op.newId, parentId: op.parentId } : null;
		case "pin":
			return noteId ? { ...base, noteId, on: op.on !== false } : null;
		case "delete":
			return noteId ? { ...base, noteId, ...(op.withNotes === true ? { withNotes: true } : {}) } : null;
		case "restore":
			return noteId ? { ...base, noteId } : null;
		case "index.create": {
			const x = op.index;
			const name = x && cleanIndexName(x.name);
			if (!x || !SAFE_ID.test(x.id || "") || !name) return null;
			const about = cleanAboutOp(x.about);
			const sort = cleanSort(x.sort);
			const note = str(x.note, MAX_INDEX_NOTE).trim();
			const intoId = SAFE_ID.test(op.intoId || "") ? op.intoId : "";
			return {
				...base,
				index: { id: x.id, name, ...(note ? { note } : {}), ...(about ? { about } : {}), ...(about && x.follow === true ? { follow: true } : {}), noteIds: safeIds(x.noteIds), indexIds: safeIds(x.indexIds), ...(sort ? { sort } : {}), ...(x.view === "masonry" ? { view: "masonry" } : {}) },
				...(intoId ? { intoId } : {}),
			};
		}
		case "index.update": {
			if (!indexId) return null;
			const out = { ...base, indexId };
			if (typeof op.name === "string" && cleanIndexName(op.name)) out.name = cleanIndexName(op.name);
			if (typeof op.note === "string") out.note = op.note.trim().slice(0, MAX_INDEX_NOTE);
			if (cleanSort(op.sort)) out.sort = cleanSort(op.sort);
			if (typeof op.pinned === "boolean") out.pinned = op.pinned;
			if (op.view === "masonry" || op.view === "list") out.view = op.view;
			if (op.about === null) out.about = null;
			else if (cleanAboutOp(op.about)) out.about = cleanAboutOp(op.about);
			if (typeof op.follow === "boolean") out.follow = op.follow;
			return out;
		}
		case "index.delete":
			return indexId ? { ...base, indexId } : null;
		case "index.add":
		case "index.remove":
		case "index.move": {
			const kind = op.kind === "index" ? "index" : op.kind === "note" ? "note" : "";
			if (!indexId || !kind || !SAFE_ID.test(op.itemId || "")) return null;
			if (op.type === "index.move" && !(Number.isInteger(op.to) && op.to >= 0)) return null;
			return { ...base, indexId, kind, itemId: op.itemId, ...(op.type === "index.move" ? { to: op.to } : {}) };
		}
		case "space.create": {
			const b = op.box;
			if (!b || !SAFE_ID.test(b.id || "") || !cleanName(b.name)) return null;
			return { ...base, box: { id: b.id, name: cleanName(b.name) } };
		}
		case "space.add":
		case "space.remove":
			return noteId && boxId ? { ...base, noteId, boxId } : null;
		default:
			return null;
	}
}

/** Whether a box holds a card: put there by hand, or by its tag (and not taken out). */
export function boxHas(box, note) {
	if (box.cards.includes(note.id)) return true;
	return !!box.tag && (note.tags || []).includes(box.tag) && !(box.skip || []).includes(note.id);
}

/**
 * Lays ops over a copy of the cards, oldest first. Nothing passed in is
 * changed: a changed card or box is a new object, as everywhere in the app.
 * @param {{ notes: object[], boxes: object[], indexes?: object[], trash: object[], deleted: Record<string, string> }} mind
 * @param {object[]} ops
 * @returns {{ notes, boxes, indexes, trash, deleted, changed: Set<string>, removed: Set<string>, boxesChanged, indexesChanged, marksChanged, applied: string[] }}
 *   `changed`: ids of cards to save; `removed`: ids of cards that left for
 *   the trash; `marksChanged`: a delete mark was set that isn't a card's
 *   (an Index's); `applied`: the ops that were read (even one that changed nothing).
 */
export function applyOps(mind, ops) {
	const notes = new Map((mind.notes || []).map((n) => [n.id, n]));
	const boxes = new Map((mind.boxes || []).map((b) => [b.id, b]));
	const indexes = new Map((mind.indexes || []).map((x) => [x.id, x]));
	let trash = [...(mind.trash || [])];
	const deleted = { ...(mind.deleted || {}) };
	const changed = new Set();
	const removed = new Set();
	const applied = [];
	let boxesChanged = false;
	let indexesChanged = false;
	let marksChanged = false;
	let shelvesMerged = false;

	const putIndex = (x) => {
		indexes.set(x.id, x);
		indexesChanged = true;
	};
	// The Indexes as the app shows them: a shelf not merged yet becomes its Index first.
	const mergeShelves = (at) => {
		if (shelvesMerged) return;
		shelvesMerged = true;
		const merged = shelvesToIndexes({ boxes: [...boxes.values()], indexes: [...indexes.values()], notes: [...notes.values()], now: at, deleted });
		merged.changed.forEach(putIndex);
	};
	const trashCard = (n, at) => {
		// As models/trash.js does it: out of the thread, a tombstone, and a place in the trash.
		notes.delete(n.id);
		changed.delete(n.id);
		removed.add(n.id);
		deleted[n.id] = at;
		trash = [{ trashedAt: at, note: n }, ...trash.filter((e) => e.note.id !== n.id)];
	};

	const put = (n) => {
		notes.set(n.id, n);
		changed.add(n.id);
		removed.delete(n.id);
	};
	const putBox = (b) => {
		boxes.set(b.id, b);
		boxesChanged = true;
	};

	const sorted = ops.map(normalizeOp).filter(Boolean).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
	for (const op of sorted) {
		applied.push(op.id);
		const cur = op.noteId ? notes.get(op.noteId) : null;
		switch (op.type) {
			case "create": {
				// Sent twice, or already taken in: the card that's there stays.
				if (notes.has(op.note.id) || trash.some((e) => e.note.id === op.note.id)) break;
				const { id, title, tags, attachments, canvas } = op.note;
				// A canvas card's text is the words on its board, as the Canvas keeps it.
				const body = canvas ? docText(canvas) : op.note.body;
				// On another card, by the same rules as the app: one level only.
				const list = [...notes.values()];
				const parentId = op.note.parentId && canCopyInto(list, op.note.parentId).ok ? op.note.parentId : "";
				if (canvas) {
					put({ id, title, body, createdAt: op.at, updatedAt: op.at, dayKey: dayOf(op.at), ...(tags.length ? { tags } : {}), canvas: { ...canvas, updatedAt: op.at }, ...(parentId ? { parentId, childOrder: nextOrder(list, parentId), placedAt: op.at } : {}) });
					break;
				}
				// An untitled note takes its H1 as its title, as in the app (models/note-title.js).
				const named = titleFromHeading({ title, body });
				put({ id, title: named.title, body: named.body, createdAt: op.at, updatedAt: op.at, dayKey: dayOf(op.at), ...(tags.length ? { tags } : {}), ...(attachments.length ? { attachments } : {}), ...(parentId ? { parentId, childOrder: nextOrder(list, parentId), placedAt: op.at } : {}) });
				break;
			}
			case "file.add": {
				// Only a card made of its own text or pictures takes a file: a link card or a canvas doesn't.
				if (!cur || cur.article || cur.canvas || (cur.attachments || []).some((a) => a.id === op.attachment.id)) break;
				put({ ...cur, attachments: [...(cur.attachments || []), op.attachment], updatedAt: op.at });
				break;
			}
			case "canvas.set": {
				// Only a card that is a canvas already takes a board.
				if (!cur || cur.article || !cur.canvas) break;
				put({ ...cur, canvas: { ...op.canvas, updatedAt: op.at }, body: docText(op.canvas), updatedAt: op.at });
				break;
			}
			case "update": {
				if (!cur) break;
				const { doneAt, ...rest } = cur;
				const next = { ...rest, updatedAt: op.at };
				if ("title" in op) next.title = op.title;
				// A link card's text is what was read from the link: only a written note's is replaced.
				if ("body" in op && !cur.article) next.body = op.body;
				const done = "completed" in op ? op.completed : !!doneAt;
				if (done) next.doneAt = doneAt || op.at;
				put(next);
				break;
			}
			case "tag": {
				if (!cur) break;
				const tags = cleanTags([...(cur.tags || []).filter((t) => !op.remove.includes(t)), ...op.add]);
				if (tags.join("\n") === (cur.tags || []).join("\n")) break;
				const { tags: _old, ...rest } = cur;
				put({ ...rest, ...(tags.length ? { tags } : {}), updatedAt: op.at });
				break;
			}
			case "move": {
				if (!cur) break;
				const list = [...notes.values()];
				if (!op.parentId) {
					if (cur.parentId) put(outOfCard(cur, op.at));
					break;
				}
				if (cur.parentId === op.parentId || !canMoveInto(list, cur.id, op.parentId).ok) break;
				put(intoCard(list, cur, op.parentId, op.at));
				break;
			}
			case "pin": {
				if (!cur || !!cur.pinnedAt === op.on) break;
				// The board holds ten (models/board.js): one more isn't pinned.
				if (op.on && [...notes.values()].filter((n) => n.pinnedAt).length >= BOARD_SIZE) break;
				const { pinnedAt, ...rest } = cur;
				put(op.on ? { ...rest, pinnedAt: op.at, updatedAt: op.at } : { ...rest, updatedAt: op.at });
				break;
			}
			case "delete": {
				if (!cur) break;
				// Its notes stay, as cards of their own (models/child-cards.js), unless
				// asked to go too, as the app's "delete them too" does.
				for (const c of [...notes.values()]) {
					if (c.parentId !== cur.id) continue;
					if (op.withNotes) trashCard(c, op.at);
					else put(outOfCard(c, op.at));
				}
				trashCard(cur, op.at);
				break;
			}
			case "order": {
				if (!cur || !cur.parentId || !notes.has(cur.parentId)) break;
				reorderChildren([...notes.values()], cur.parentId, cur.id, op.to, op.at).forEach(put);
				break;
			}
			case "copy": {
				// Sent twice: the copy that's there stays.
				if (!cur || notes.has(op.newId) || trash.some((e) => e.note.id === op.newId)) break;
				const list = [...notes.values()];
				if (!canCopyInto(list, op.parentId).ok) break;
				put(copyIntoCard(list, cur, op.parentId, op.newId, op.at));
				break;
			}
			case "index.create": {
				mergeShelves(op.at);
				if (indexes.has(op.index.id) || deleted[op.index.id]) break;
				const { id, name, note, about, follow, noteIds, indexIds, sort, view } = op.index;
				// Only cards and Indexes that are there, and never a loop.
				const all = [...indexes.values()];
				const made = makeIndex({ id, name, about, follow, noteIds: noteIds.filter((x) => notes.has(x)), indexIds: indexIds.filter((x) => indexes.has(x) && !wouldLoop(all, id, x)), now: op.at });
				let next = { ...made, ...(note ? { note } : {}), ...(sort ? { sort } : {}), ...(view ? { view } : {}) };
				// Turned on, the Smart Indexer takes the cards that fit now too (controllers/indexes.js: cardsReached).
				if (next.follow) for (const n of notes.values()) if (!isPrivate(n) && fitsAbout(next.about, n, [...boxes.values()])) next = addEntry(next, "note", n.id, op.at);
				putIndex(next);
				const into = op.intoId && indexes.get(op.intoId);
				if (into && !wouldLoop([...indexes.values()], into.id, id)) putIndex(addEntry(into, "index", id, op.at));
				break;
			}
			case "index.update": {
				mergeShelves(op.at);
				const x = indexes.get(op.indexId);
				if (!x) break;
				let next = { ...x };
				if (op.name) next.name = op.name;
				if ("note" in op) {
					const { note: _n, ...rest } = next;
					next = { ...rest, ...(op.note ? { note: op.note } : {}) };
				}
				if (op.view) {
					const { view: _v, ...rest } = next;
					next = { ...rest, ...(op.view === "masonry" ? { view: "masonry" } : {}) };
				}
				if (op.sort) next = setSort(next, op.sort, factsFor(notes, indexes), op.at);
				if (typeof op.pinned === "boolean" && !!next.pinnedAt !== op.pinned) next = togglePinned(next, op.at);
				if ("about" in op || "follow" in op) {
					const about = "about" in op ? op.about : next.about || null;
					const follow = "follow" in op ? op.follow : !!next.follow;
					const was = !!next.follow;
					const { about: _a, follow: _f, ...rest } = next;
					next = { ...rest, ...(about ? { about } : {}), ...(about && follow ? { follow: true } : {}) };
					// Turned on, it follows from now and takes the cards that fit now (models/indexes.js: followIndex).
					if (about && follow && !was) {
						next.approvedAt = op.at;
						for (const n of notes.values()) if (!isPrivate(n) && fitsAbout(about, n, [...boxes.values()])) next = addEntry(next, "note", n.id, op.at);
					}
				}
				putIndex({ ...next, updatedAt: op.at });
				break;
			}
			case "index.delete": {
				mergeShelves(op.at);
				const gone = indexes.get(op.indexId);
				if (!gone) break;
				// The Index alone: its cards stay, and Indexes that pointed to it lose that entry (models/indexes.js: deleteIndex).
				indexes.delete(gone.id);
				indexesChanged = true;
				for (const x of [...indexes.values()]) if (x.entries.some((e) => e.kind === "index" && e.id === gone.id)) putIndex(removeEntry(x, "index", gone.id, op.at));
				deleted[gone.id] = op.at;
				// The shelves it was made from stay merged, so it never comes back on its own.
				for (const b of gone.from || []) deleted[`box-${b}`] = op.at;
				marksChanged = true;
				break;
			}
			case "index.add": {
				mergeShelves(op.at);
				const x = indexes.get(op.indexId);
				if (!x) break;
				if (op.kind === "note" ? !notes.has(op.itemId) : !indexes.has(op.itemId) || wouldLoop([...indexes.values()], x.id, op.itemId)) break;
				const next = addEntry(x, op.kind, op.itemId, op.at);
				if (next !== x) putIndex(next);
				break;
			}
			case "index.remove": {
				mergeShelves(op.at);
				const x = indexes.get(op.indexId);
				const next = x && removeEntry(x, op.kind, op.itemId, op.at);
				if (next && next !== x) putIndex(next);
				break;
			}
			case "index.move": {
				mergeShelves(op.at);
				const x = indexes.get(op.indexId);
				if (!x || !x.entries.some((e) => e.kind === op.kind && e.id === op.itemId)) break;
				// A sorted Index turns to My order first, keeping what it showed (as dragging does in the app).
				const manual = isManual(x) ? x : setSort(x, { by: "manual", dir: "asc" }, factsFor(notes, indexes), op.at);
				const from = manual.entries.findIndex((e) => e.kind === op.kind && e.id === op.itemId);
				const next = moveEntry(manual, from, Math.min(op.to, manual.entries.length - 1), op.at);
				if (next !== x) putIndex(next);
				break;
			}
			case "restore": {
				const entry = trash.find((e) => e.note.id === op.noteId);
				if (!entry || notes.has(op.noteId)) break;
				put({ ...entry.note, updatedAt: op.at });
				delete deleted[op.noteId];
				trash = trash.filter((e) => e.note.id !== op.noteId);
				break;
			}
			case "space.create": {
				const taken = [...boxes.values()].some((b) => b.name.toLowerCase() === op.box.name.toLowerCase());
				if (boxes.has(op.box.id) || taken) break;
				putBox({ id: op.box.id, name: op.box.name, cards: [], createdAt: op.at, updatedAt: op.at });
				break;
			}
			case "space.add": {
				const box = boxes.get(op.boxId);
				if (!box || !cur || boxHas(box, cur)) break;
				const { skip = [], ...rest } = box;
				const left = skip.filter((id) => id !== cur.id);
				const tagged = !!box.tag && (cur.tags || []).includes(box.tag);
				putBox({ ...rest, ...(left.length ? { skip: left } : {}), cards: tagged ? box.cards : [cur.id, ...box.cards], updatedAt: op.at });
				break;
			}
			case "space.remove": {
				const box = boxes.get(op.boxId);
				if (!box || !cur || !boxHas(box, cur)) break;
				const { skip = [], ...rest } = box;
				const tagged = !!box.tag && (cur.tags || []).includes(box.tag);
				const left = tagged ? [...new Set([...skip, cur.id])] : skip;
				putBox({ ...rest, ...(left.length ? { skip: left } : {}), cards: box.cards.filter((id) => id !== cur.id), updatedAt: op.at });
				break;
			}
		}
	}

	return {
		notes: [...notes.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
		boxes: [...boxes.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
		indexes: indexesChanged ? sortIndexes(normalizeIndexes([...indexes.values()])) : mind.indexes || [],
		trash,
		deleted,
		changed,
		removed,
		boxesChanged,
		indexesChanged,
		marksChanged,
		applied,
	};
}
