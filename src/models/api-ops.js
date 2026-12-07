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
//   pin           noteId, on
//   delete        noteId
//   restore       noteId
//   space.create  box: { id, name }
//   space.add     boxId, noteId
//   space.remove  boxId, noteId
//
// No DOM, no storage and no shared state here: the server runs this for
// many people at once, and the tests run it on its own.

import { docText, normalizeCanvas } from "./canvas.js";
import { titleFromHeading } from "./note-title.js";
import { canCopyInto, canMoveInto, intoCard, nextOrder, outOfCard } from "./child-cards.js";

export const OP_PREFIX = "sy-api-op-";
export const KEYS_FILE = "sy-api-keys.json";
export const SEEN_FILE = "sy-api-seen.json";
export const BOARD_SIZE = 100; // models/board.js: the pinned cards on Home
export const MAX_BOX_NAME = 40;
const MAX_BODY = 2_000_000;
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

/** An op as it should be, or null when it can't be used. */
export function normalizeOp(op) {
	if (!op || typeof op !== "object" || !SAFE_ID.test(op.id || "") || !validAt(op.at)) return null;
	const base = { id: op.id, at: op.at, by: str(op.by, 100), type: op.type };
	const noteId = SAFE_ID.test(op.noteId || "") ? op.noteId : "";
	const boxId = SAFE_ID.test(op.boxId || "") ? op.boxId : "";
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
		case "pin":
			return noteId ? { ...base, noteId, on: op.on !== false } : null;
		case "delete":
		case "restore":
			return noteId ? { ...base, noteId } : null;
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
 * @param {{ notes: object[], boxes: object[], trash: object[], deleted: Record<string, string> }} mind
 * @param {object[]} ops
 * @returns {{ notes, boxes, trash, deleted, changed: Set<string>, removed: Set<string>, applied: string[] }}
 *   `changed`: ids of cards to save; `removed`: ids of cards that left for
 *   the trash; `applied`: the ops that were read (even one that changed nothing).
 */
export function applyOps(mind, ops) {
	const notes = new Map((mind.notes || []).map((n) => [n.id, n]));
	const boxes = new Map((mind.boxes || []).map((b) => [b.id, b]));
	let trash = [...(mind.trash || [])];
	const deleted = { ...(mind.deleted || {}) };
	const changed = new Set();
	const removed = new Set();
	const applied = [];
	let boxesChanged = false;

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
				if (canvas) {
					put({ id, title, body, createdAt: op.at, updatedAt: op.at, dayKey: dayOf(op.at), ...(tags.length ? { tags } : {}), canvas: { ...canvas, updatedAt: op.at } });
					break;
				}
				// An untitled note takes its H1 as its title, as in the app (models/note-title.js).
				const named = titleFromHeading({ title, body });
				// On another card, by the same rules as the app: one level only.
				const list = [...notes.values()];
				const parentId = op.note.parentId && canCopyInto(list, op.note.parentId).ok ? op.note.parentId : "";
				put({ id, title: named.title, body: named.body, createdAt: op.at, updatedAt: op.at, dayKey: dayOf(op.at), ...(tags.length ? { tags } : {}), ...(attachments.length ? { attachments } : {}), ...(parentId ? { parentId, childOrder: nextOrder(list, parentId) } : {}) });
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
				// Its notes stay, as cards of their own (models/child-cards.js).
				for (const c of [...notes.values()]) if (c.parentId === cur.id) put(outOfCard(c, op.at));
				// As models/trash.js does it: out of the thread, a tombstone, and a place in the trash.
				notes.delete(cur.id);
				changed.delete(cur.id);
				removed.add(cur.id);
				deleted[cur.id] = op.at;
				trash = [{ trashedAt: op.at, note: cur }, ...trash.filter((e) => e.note.id !== cur.id)];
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
		trash,
		deleted,
		changed,
		removed,
		boxesChanged,
		applied,
	};
}
