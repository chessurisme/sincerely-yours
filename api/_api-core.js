// What the SY API can do with someone's cards, whichever way the request
// came in: the REST routes (api/v1.js) and the MCP tools (api/mcp.js) both
// call these. Each takes the caller's `mind` (their cards as loadMind read
// them) and their grant.
import { randomUUID } from "node:crypto";
import { applyOps, BOARD_SIZE, cleanTag, MAX_BODY, MAX_FILES_PER_CARD } from "../src/models/api-ops.js";
import { docCode, parseCode } from "../src/models/canvas-code.js";
import { newId, TEXT_SIZES } from "../src/models/canvas.js";
import { pageCode, readCode } from "../src/models/canvas-langs.js";
import { ApiError, accessFor, accountQuota, fileBytes, MAX_WAITING_OPS, writeFile, writeOp } from "./_api-drive.js";
import { liveChannel, livePublish, liveReady, ownerOfAccess } from "./_live.js";
import { sealedMessage } from "./_live-change.js";
import { liveMessage } from "../src/models/live-sync.js";
import { MAX_FILE_BYTES, sniff } from "./_api-files.js";
import { MAX_IMAGE_SOURCE_BYTES, optimizedImage } from "./_api-images.js";
import { creditsOf } from "./_api-http.js";
import { canCopyInto, canMoveInto, childrenOf, isChild } from "../src/models/child-cards.js";
import { aboutName, cardsUnder, cleanIndexName, indexesWith, rootIndexes, shelvesToIndexes, sortIndexes, sortOf, treeEntries, VIEWS, wouldLoop } from "../src/models/index-rules.js";
import { isPrivate } from "../src/models/private-cards.js";
import { keepSmartTables, withPicturesBack } from "../src/models/smart-table-text.js";
import { connectionsOf, sameLink, search, shortId, tagList, titleOf as cardTitle, toBox, toCard } from "./_api-objects.js";

const SAFE_ID = /^[\w-]{1,100}$/;
const MAX_BOX_NAME = 40;

/** What each kind of call costs, in credits (the usage endpoint lists these too). */
export const COST = { free: 0, read: 1, search: 3, write: 5, upload: 10 };
/** The most a request body can be on Vercel (4.5 MB), so bigger bodies are never read. */
export const REQUEST_LIMIT_BYTES = 4500000;

const notFound = (what = "card") => new ApiError(404, "NotFound", `No ${what} with that ID exists.`);
const invalid = (detail) => new ApiError(422, "Unprocessable", detail);
const bad = (detail) => new ApiError(400, "BadRequest", detail);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The fewest letters of an ID that may stand for a card. */
export const MIN_SHORT_ID = 6;
const MAX_LISTED = 10;
const noCardMatch = () => new ApiError(404, "NotFound", `No card matches that ID. Short IDs must be at least ${MIN_SHORT_ID} characters.`);

/**
 * The full ID of the card `input` names: a full ID as it is, or the start of
 * one (at least MIN_SHORT_ID letters, as in the app's `[[b659ef49]]` links).
 * Cards in the trash count, so a trashed card can be read and restored.
 * Throws NotFound when no card matches, and Ambiguous (409, listing them)
 * when more than one does.
 */
export function resolveCardId(mind, input) {
	const raw = String(input ?? "").trim();
	const cards = new Map();
	for (const n of mind.notes) cards.set(n.id, n);
	for (const e of mind.trash || []) if (!cards.has(e.note.id)) cards.set(e.note.id, e.note);
	// Any card's own ID, even one made before IDs were UUIDs.
	if (raw && cards.has(raw)) return raw;
	const low = raw.toLowerCase();
	if (UUID.test(raw)) {
		const n = [...cards.values()].find((x) => x.id.toLowerCase() === low);
		if (!n) throw noCardMatch();
		return n.id;
	}
	const want = low.replace(/-/g, "");
	if (!/^[0-9a-f-]+$/.test(low) || want.length < MIN_SHORT_ID) throw noCardMatch();
	const found = [...cards.values()].filter((n) => n.id.toLowerCase().replace(/-/g, "").startsWith(want));
	if (found.length === 1) return found[0].id;
	if (!found.length) throw noCardMatch();
	const listed = found.slice(0, MAX_LISTED).map((n) => `${n.id} ("${cardTitle(n) || "Untitled"}")`);
	const more = found.length > MAX_LISTED ? `, and ${found.length - MAX_LISTED} more` : "";
	throw new ApiError(409, "Ambiguous", `Ambiguous ID: "${raw}" matches ${found.length} cards: ${listed.join(", ")}${more}. Send more characters, or the full ID.`);
}

function mustWrite(grant) {
	if (grant.access !== "full") throw new ApiError(403, "Forbidden", "This key is read only.");
}

function cardOf(mind, id) {
	const n = SAFE_ID.test(id || "") ? mind.notes.find((x) => x.id === id) : null;
	if (!n) throw notFound();
	return n;
}

function boxOf(mind, id) {
	const b = SAFE_ID.test(id || "") ? mind.boxes.find((x) => x.id === id) : null;
	if (!b) throw notFound("box");
	return b;
}

// Tells the person's open devices that a change waits on Drive, so it comes in
// at once instead of at their next look (api/_live.js). In the open only the new card's
// id goes; the card goes too, locked with the key their devices share. Never fails the
// change: at worst the app finds it a minute later.
async function pingDevices(mind, full, sealed) {
	if (!liveReady()) return;
	try {
		const owner = await ownerOfAccess((await accessFor(mind.rt)).token);
		if (!owner) return;
		const ids = full.type === "create" && full.note && full.note.id ? [full.note.id] : [];
		const message = await sealed().catch((e) => console.error("sy-api: the change could not be locked for the live line", e));
		if (message) await livePublish(liveChannel(owner), message);
		await livePublish(liveChannel(owner), liveMessage("ready", "api", ids));
	} catch (_) {
		/* a nudge, nothing more */
	}
}

// Writes the change to Drive, then lays it over `mind` so the answer shows it.
async function change(mind, grant, op) {
	const { full, file } = await writeOp(mind, grant, op);
	const next = applyOps(mind, [full]);
	await pingDevices(mind, full, () => sealedMessage(mind, mind, next, file));
	Object.assign(mind, { notes: next.notes, boxes: next.boxes, indexes: next.indexes, trash: next.trash, deleted: next.deleted });
	return full;
}

const view = (mind, id, opts = {}) => toCard(cardOf(mind, id), mind.boxes, { content: true, notes: mind.notes, ...opts });

// Once a change is on Drive the answer must say so: a failure to show the card
// after it would read as "nothing saved", and a caller that tries again makes a copy.
function shownAfterSave(mind, id, opts = {}) {
	try {
		return view(mind, id, opts);
	} catch (e) {
		console.error("sy-api: saved, but the card could not be shown", e);
		return { id, saved: true, note: "The change was saved. The card could not be shown right now: read it with its id." };
	}
}

/** Tag names out of ["a"] or [{ name: "a" }]. */
export function tagNames(list) {
	if (!Array.isArray(list)) throw bad('Send an array of tags, like [{ "name": "reading" }].');
	const out = list.map((t) => cleanTag(typeof t === "string" ? t : t && t.name)).filter(Boolean);
	if (!out.length && list.length) throw invalid("No tag in the list has a name.");
	return out;
}

/** Checks a file a person sent: its size, and what its bytes say it is. */
export function checkFile(file) {
	if (!file || !file.bytes || !file.bytes.length) throw bad("The file is empty.");
	if (file.bytes.length > MAX_FILE_BYTES) throw new ApiError(413, "PayloadTooLarge", `Files can be up to ${MAX_FILE_BYTES / 1024 / 1024} MB through the API. Add bigger ones in the app.`);
	const found = sniff(file.bytes);
	if (!found) throw new ApiError(415, "UnsupportedMediaType", "This file isn't a picture, PDF or sound the API can keep (JPEG, PNG, GIF, WebP, AVIF, HEIC, PDF, MP3, M4A, AAC, WAV, FLAC, OGG, AIFF).");
	return { id: randomUUID(), name: file.name || "file", type: found[0], kind: found[1], size: file.bytes.length, bytes: file.bytes };
}

// Pictures a table cell or a note's words hold go in as data: links, as the
// app's editor puts them (views/editor/smart-table-pickers.js: chooseFiles), made small first.
const INLINE_PICTURES = ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/heic"];
const NEW_FILE_RE = /(!?)\[([^\]\n]*)\]\(#new-file-(\d+)\)/g;

/**
 * Puts files an agent sent with a note's words where the words name them,
 * `[name](#new-file-N)` (N counts from 1), most often in a smart table's File
 * column: a picture as a data: link in the text, a PDF or sound kept with the
 * card and linked as `#file-<id>`. Checks every place and file before keeping any.
 * Resolves { md, attachments }.
 */
export async function placeFiles(mind, md, files = [], had = 0) {
	const places = [...md.matchAll(NEW_FILE_RE)].map((m) => Number(m[3]));
	if (!files.length) {
		if (places.length) throw invalid(`The content names #new-file-${places[0]}, but no files were sent.`);
		return { md, attachments: [] };
	}
	const checked = files.map(checkFile);
	for (const n of places) if (n < 1 || n > checked.length) throw invalid(`#new-file-${n} names no file: ${checked.length} were sent.`);
	const unused = checked.findIndex((_, i) => !places.includes(i + 1));
	if (unused >= 0) throw invalid(`File ${unused + 1} isn't placed: put [${checked[unused].name}](#new-file-${unused + 1}) where it goes, such as a cell of a File column.`);
	const kept = checked.filter((f) => !INLINE_PICTURES.includes(f.type));
	if (had + kept.length > MAX_FILES_PER_CARD) throw invalid(`A card holds up to ${MAX_FILES_PER_CARD} files.`);
	const shown = [];
	const attachments = [];
	for (const f of checked) {
		if (INLINE_PICTURES.includes(f.type)) {
			let small = { bytes: f.bytes, type: f.type };
			try {
				small = await optimizedImage(f.bytes, f.type, "card");
			} catch (e) {
				console.error("sy-api: could not make a cell picture small", e);
			}
			shown.push({ image: true, url: `data:${small.type};base64,${Buffer.from(small.bytes).toString("base64")}` });
		} else {
			const meta = await keepFile(mind, f);
			attachments.push(meta);
			shown.push({ image: false, url: `#file-${meta.id}` });
		}
	}
	const out = md.replace(NEW_FILE_RE, (all, bang, alt, n) => {
		const f = shown[Number(n) - 1];
		const name = (alt || checked[Number(n) - 1].name).replace(/[[\]|]/g, " ").trim();
		return `${f.image ? "!" : ""}[${name}](${f.url})`;
	});
	return { md: out, attachments };
}

/** A note's words as they will be kept: its smart tables kept smart (models/smart-table-text.js). */
function smartBody(before, md, tables) {
	if (tables !== undefined && !Array.isArray(tables)) throw invalid("tables is a list: [{ table: 1, columns: [...] }].");
	try {
		return keepSmartTables(before, md, tables || []);
	} catch (e) {
		throw invalid(e.message);
	}
}

// Files from MCP come as bytes; a REST body is JSON, so it can never send them this way.
const bytesOnly = (files) => (Array.isArray(files) ? files.filter((f) => f && Buffer.isBuffer(f.bytes)) : []);

const tooLong = (md) => {
	if (md.length > MAX_BODY) throw invalid(`The note would be ${md.length} characters; a card's text holds up to ${MAX_BODY}. Pictures take the most room.`);
};

async function keepFile(mind, file) {
	await writeFile(mind, file.id, file.bytes, file.type);
	return { id: file.id, name: file.name, type: file.type, size: file.size, kind: file.kind };
}

export function listCards(mind, { q = "", ids = [], boxId = "", limit = 1000, content = false, origin = "" } = {}) {
	let notes = mind.notes;
	if (ids.length) notes = notes.filter((n) => ids.includes(n.id));
	if (boxId) {
		const box = boxOf(mind, boxId);
		notes = notes.filter((n) => toBox(box, [n]).cards.length);
	}
	if (q) notes = search(notes, mind.boxes, q).map((r) => r.note);
	return notes.slice(0, limit).map((n) => toCard(n, mind.boxes, { content, origin, notes: mind.notes }));
}

export function searchCards(mind, q, limit = 100) {
	return search(mind.notes, mind.boxes, q).slice(0, limit);
}

export function getCard(mind, id, origin = "") {
	const trashed = SAFE_ID.test(id || "") ? mind.trash.find((e) => e.note.id === id) : null;
	// A card in the trash can still be read by its ID, marked deleted.
	if (trashed && !mind.notes.some((n) => n.id === id)) return toCard(trashed.note, mind.boxes, { content: true, deleted: trashed.trashedAt, origin, notes: mind.notes });
	return view(mind, id, { origin });
}

/**
 * Saves a link, a written note, or a picture, sound or PDF (with its own
 * text as the note). Resolves { card, created }. A link saved before gives
 * back the card that's there (`created: false`).
 * @param {{ url?, content?, title?, tags?, boxes?, file?: { bytes, name } }} input
 */
export async function createCard(mind, grant, input, origin = "") {
	mustWrite(grant);
	if (!input || typeof input !== "object" || Array.isArray(input)) throw bad("Send a JSON object.");
	const hasUrl = input.url !== undefined;
	const hasContent = input.content !== undefined;
	const hasCanvas = input.canvas !== undefined;
	const file = input.file ? checkFile(input.file) : null;
	if (file && hasUrl) throw bad("A card takes a file or a url, not both.");
	if (hasCanvas && (file || hasUrl || hasContent)) throw bad("A canvas card takes only its canvas: no url, content or file.");
	if (!file && !hasCanvas && hasUrl === hasContent) throw bad("Provide exactly one of url, content, canvas, or a file.");
	// A diagram written as code, drawn as a canvas card.
	const drawn = hasCanvas ? drawCanvas(canvasInput(input.canvas), null) : null;
	let body = "";
	if (hasUrl) {
		let url;
		try {
			url = new URL(String(input.url));
		} catch (_) {
			throw invalid("url is not a full address.");
		}
		if (!/^https?:$/.test(url.protocol)) throw invalid("url must start with http:// or https://.");
		const had = sameLink(mind.notes, url.href);
		if (had) return { card: view(mind, had.id, { origin }), created: false };
		// A note that is only a link: the app reads the page and makes it a card.
		body = url.href;
	} else if (hasContent) {
		const c = input.content;
		if (c && typeof c === "object" && !["text/markdown", "text/plain"].includes(c.type)) throw new ApiError(415, "UnsupportedMediaType", "content.type must be text/markdown or text/plain.");
		body = typeof c === "string" ? c : c && typeof c.body === "string" ? c.body : null;
		if (body === null || (!body.trim() && !file)) throw invalid("content is empty.");
	}
	const boxes = (Array.isArray(input.boxes) ? input.boxes : []).map((s) => boxOf(mind, s && s.id));
	const tags = input.tags === undefined ? [] : tagNames(input.tags);
	const id = randomUUID();
	if (hasContent && body) body = smartBody("", body, input.tables);
	const placed = hasContent ? await placeFiles(mind, body, bytesOnly(input.files)) : { md: body, attachments: [] };
	body = placed.md;
	tooLong(body);
	const attachments = [...(file ? [await keepFile(mind, file)] : []), ...placed.attachments];
	const title = typeof input.title === "string" ? input.title : "";
	// A note on another card: one level only, as in the app (models/child-cards.js).
	const parentId = input.parent === undefined || input.parent === null || input.parent === "" ? "" : parentInput(mind, input.parent);
	if (parentId) {
		const check = canCopyInto(mind.notes, parentId);
		if (!check.ok) throw invalid(check.why);
	}
	await change(mind, grant, { type: "create", note: { id, title: drawn ? title.trim() || "Canvas" : title, body, tags, attachments, ...(drawn ? { canvas: drawn.canvas } : {}), ...(parentId ? { parentId } : {}) } });
	for (const box of boxes) await change(mind, grant, { type: "space.add", boxId: box.id, noteId: id });
	return { card: shownAfterSave(mind, id, { origin }), created: true, warnings: drawn ? drawn.warnings : [] };
}

/** Adds a picture, sound or PDF to a card (up to MAX_FILES_PER_CARD). */
export async function addFile(mind, grant, id, file, origin = "") {
	mustWrite(grant);
	const n = cardOf(mind, id);
	if (n.article || n.canvas) throw invalid("A link card or a canvas doesn't take files.");
	if ((n.attachments || []).length >= MAX_FILES_PER_CARD) throw invalid(`A card holds up to ${MAX_FILES_PER_CARD} files.`);
	const checked = checkFile(file);
	const attachment = await keepFile(mind, checked);
	await change(mind, grant, { type: "file.add", noteId: id, attachment });
	return shownAfterSave(mind, id, { origin });
}

/** The bytes of one of a card's files, with what the card says about it. */
export async function cardFile(mind, cardId, fileId, { optimized = false } = {}) {
	const n = cardOf(mind, cardId);
	const meta = (n.attachments || []).find((a) => a.id === fileId);
	if (!meta || !SAFE_ID.test(fileId)) throw notFound("file");
	if (optimized && meta.kind !== "image") throw invalid("Only pictures have an optimized copy.");
	if (meta.size > (optimized ? MAX_IMAGE_SOURCE_BYTES : REQUEST_LIMIT_BYTES - 500000)) throw invalid("This file is too big to send through the API. Open it in the app.");
	const bytes = await fileBytes(mind, fileId);
	if (!bytes) throw notFound("file");
	if (optimized) {
		let copy;
		try { copy = await optimizedImage(bytes, meta.type); } catch (_) { throw invalid("This picture couldn't be prepared for sharing. Download the original in SY."); }
		if (copy.bytes.length > 3 * 1024 * 1024) throw invalid("This animated picture is too big to share without losing its animation. Download the original in SY.");
		const ext = copy.type.split("/")[1].replace("jpeg", "jpg");
		return { bytes: copy.bytes, imageKey: copy.key, meta: { ...meta, type: copy.type, name: copy.optimized ? `${meta.name.replace(/\.[^.]+$/, "")}.${ext}` : meta.name, size: copy.bytes.length, original_size: bytes.length, optimized: copy.optimized, ...(copy.width ? { w: copy.width, h: copy.height } : {}) } };
	}
	return { meta, bytes };
}

/** A card id given as `parent`: the full id, or the card's short ID. */
function parentInput(mind, value) {
	const raw = typeof value === "object" && value ? value.id : value;
	if (typeof raw !== "string") throw invalid("parent must be a card id.");
	return resolveCardId(mind, raw);
}

/**
 * Moves a card into another as one of its notes (`parent` a card id), or
 * out to be a card of its own again (`parent` null or ""). One level only:
 * a card that has notes can't go inside another, and a note can't hold notes.
 */
export async function moveCard(mind, grant, id, parent, origin = "") {
	mustWrite(grant);
	const n = cardOf(mind, id);
	const parentId = parent === null || parent === "" || parent === undefined ? "" : parentInput(mind, parent);
	if (parentId) {
		const check = canMoveInto(mind.notes, id, parentId);
		if (!check.ok) throw invalid(check.why);
		if (n.parentId === parentId) return shownAfterSave(mind, id, { origin });
	} else if (!n.parentId) return shownAfterSave(mind, id, { origin });
	await change(mind, grant, { type: "move", noteId: id, parentId });
	return shownAfterSave(mind, id, { origin });
}

export async function updateCard(mind, grant, id, input, origin = "") {
	mustWrite(grant);
	cardOf(mind, id);
	if (!input || typeof input !== "object" || Array.isArray(input)) throw bad("Send a JSON object.");
	const op = { type: "update", noteId: id };
	if (input.title !== undefined) {
		if (typeof input.title !== "string") throw invalid("title must be text.");
		op.title = input.title;
	}
	if (input.completed !== undefined) {
		if (typeof input.completed !== "boolean") throw invalid("completed must be true or false.");
		op.completed = input.completed;
	}
	const moving = input.parent !== undefined;
	if (!("title" in op) && !("completed" in op) && !moving) throw bad("Nothing to change: send title, completed or parent.");
	if ("title" in op || "completed" in op) await change(mind, grant, op);
	if (moving) return moveCard(mind, grant, id, input.parent, origin);
	return shownAfterSave(mind, id, { origin });
}

/**
 * Replaces a written note's words. Pictures read as `#picture-N` come back as
 * they were, smart tables stay smart (`tables` can set their columns), and
 * `files` go where the words name them (placeFiles). `markdown` null keeps the
 * words and only sets `tables`.
 */
export async function replaceContent(mind, grant, id, markdown, origin = "", { tables, files = [] } = {}) {
	mustWrite(grant);
	const n = cardOf(mind, id);
	if (n.article || n.canvas) throw invalid("Only a written note's content can be replaced.");
	const before = n.body || "";
	let md = before;
	if (markdown !== null) {
		if (typeof markdown !== "string" || !markdown.trim()) throw invalid("The new content is empty.");
		try {
			md = withPicturesBack(before, markdown);
		} catch (e) {
			throw invalid(e.message);
		}
	}
	md = smartBody(before, md, tables);
	const placed = await placeFiles(mind, md, files, (n.attachments || []).length);
	tooLong(placed.md);
	for (const attachment of placed.attachments) await change(mind, grant, { type: "file.add", noteId: id, attachment });
	if (placed.md !== before) await change(mind, grant, { type: "update", noteId: id, body: placed.md });
	return shownAfterSave(mind, id, { origin });
}

export async function changeTags(mind, grant, id, { add = [], remove = [] }, origin = "") {
	mustWrite(grant);
	cardOf(mind, id);
	await change(mind, grant, { type: "tag", noteId: id, add, remove });
	return shownAfterSave(mind, id, { origin });
}

export async function pinCard(mind, grant, id, on, origin = "") {
	mustWrite(grant);
	const n = cardOf(mind, id);
	if (on && !n.pinnedAt && mind.notes.filter((x) => x.pinnedAt).length >= BOARD_SIZE) throw invalid(`The board is full: it holds ${BOARD_SIZE} cards.`);
	if (!!n.pinnedAt !== on) await change(mind, grant, { type: "pin", noteId: id, on });
	return shownAfterSave(mind, id, { origin });
}

/**
 * Moves a card to the trash. Its notes stay as cards of their own, unless
 * `withNotes` sends them to the trash too (the app asks the same).
 * Resolves how many of its notes went with it.
 */
export async function deleteCard(mind, grant, id, { withNotes = false } = {}) {
	mustWrite(grant);
	// Deleting twice is the same as deleting once.
	if (!mind.notes.some((n) => n.id === id)) {
		if (mind.trash.some((e) => e.note.id === id)) return { notes: 0 };
		throw notFound();
	}
	const kids = childrenOf(mind.notes, id).length;
	await change(mind, grant, { type: "delete", noteId: id, ...(withNotes ? { withNotes: true } : {}) });
	return { notes: kids, notes_kept: withNotes ? 0 : kids };
}

/** A copy of a card, put inside another card as one of its notes. The card itself stays where it is. */
export async function copyCard(mind, grant, id, parent, origin = "") {
	mustWrite(grant);
	cardOf(mind, id);
	const parentId = parentInput(mind, parent);
	const check = canCopyInto(mind.notes, parentId);
	if (!check.ok) throw invalid(check.why);
	const newId = randomUUID();
	await change(mind, grant, { type: "copy", noteId: id, newId, parentId });
	return shownAfterSave(mind, newId, { origin });
}

/** Puts a note at another place among its card's notes (1 is the first). */
export async function placeNote(mind, grant, id, position, origin = "") {
	mustWrite(grant);
	const n = cardOf(mind, id);
	if (!isChild(n) || !mind.notes.some((x) => x.id === n.parentId)) throw invalid("Only a note on a card has a place: this card isn't on a card.");
	if (!Number.isInteger(position) || position < 1) throw invalid("position is a whole number, starting at 1.");
	const count = childrenOf(mind.notes, n.parentId).length;
	await change(mind, grant, { type: "order", noteId: id, to: Math.min(position, count) - 1 });
	return shownAfterSave(mind, id, { origin });
}

export async function restoreCard(mind, grant, id, origin = "") {
	mustWrite(grant);
	if (mind.notes.some((n) => n.id === id)) return view(mind, id, { origin });
	if (!mind.trash.some((e) => e.note.id === id)) throw notFound();
	await change(mind, grant, { type: "restore", noteId: id });
	return shownAfterSave(mind, id, { origin });
}

// ---- Canvas -------------------------------------------------------------------------
//
// A diagram comes in as code: Mermaid, D2, JSON Canvas (one page each) or the
// canvas's own code (every page). models/canvas-langs.js turns it into the
// board's elements, the same way the app's Code panel does.

export const CANVAS_FORMATS = ["mermaid", "d2", "jsoncanvas", "canvas"];
const MAX_CANVAS_CODE = 200000;

const formatOf = (v) => {
	const f = String(v || "").toLowerCase().replace(/[\s_-]/g, "");
	if (!CANVAS_FORMATS.includes(f)) throw invalid('format must be "mermaid", "d2", "jsoncanvas" or "canvas".');
	return f;
};

/** What a caller sent to draw: { format, code, page, pageName }. */
function canvasInput(input) {
	if (!input || typeof input !== "object" || Array.isArray(input)) throw bad('Send the canvas as an object, like { "format": "mermaid", "code": "flowchart TD\n  a --> b" }.');
	const format = formatOf(input.format);
	// A JSON Canvas may come as the object itself, not only as its text.
	const code = typeof input.code === "string" ? input.code : format === "jsoncanvas" && input.code && typeof input.code === "object" ? JSON.stringify(input.code) : null;
	if (code === null || !code.trim()) throw invalid("code is empty.");
	if (code.length > MAX_CANVAS_CODE) throw new ApiError(413, "PayloadTooLarge", `Diagram code can be up to ${MAX_CANVAS_CODE} characters.`);
	const page = input.page === undefined ? 1 : Number(input.page);
	if (!Number.isInteger(page) || page < 1) throw invalid("page is a whole number, starting at 1.");
	return { format, code, page, pageName: typeof input.page_name === "string" ? input.page_name.trim().slice(0, 120) : "" };
}

const warningsOf = (errors) => errors.slice(0, 20).map((e) => `Line ${e.line}: ${e.why}`);
const unread = (format, errors) => invalid(`The ${format} code couldn't be drawn${errors.length ? `. ${warningsOf(errors).slice(0, 5).join("; ")}` : ": it has nothing in it."}`);

/** The server has no fonts to measure with: a text written without a size gets one from its letters. */
function sizeTexts(doc) {
	for (const page of doc.pages) {
		for (const el of page.elements) {
			if (el.type !== "text" || (el.w && el.h)) continue;
			const size = TEXT_SIZES[el.size] || 20;
			const lines = String(el.text || " ").split("\n");
			el.w = Math.ceil(Math.max(24, ...lines.map((l) => l.length * size * 0.58)) + 4);
			el.h = lines.length * Math.round(size * 1.35);
		}
	}
}

/**
 * The board a piece of code draws: over `old` (a canvas card's board) when
 * given, else a new one. Resolves { canvas, warnings }: warnings are the
 * lines that were left out.
 */
function drawCanvas({ format, code, page, pageName }, old) {
	if (format === "canvas") {
		// The canvas's own code says every page: the whole board is what it says.
		const { doc, errors } = parseCode(code, old || undefined);
		if (!doc.pages.some((p) => p.elements.length)) throw unread(format, errors);
		sizeTexts(doc);
		return { canvas: doc, warnings: warningsOf(errors) };
	}
	const pages = old ? old.pages.map((p) => ({ ...p })) : [];
	if (page > pages.length + 1) throw invalid(`This canvas has ${pages.length} page${pages.length === 1 ? "" : "s"}: page can be up to ${pages.length + 1} (a new one).`);
	if (page > pages.length) pages.push({ id: newId("p"), name: pageName || `Page ${page}`, elements: [] });
	const at = pages[page - 1];
	const { elements, errors } = readCode(format, code, at.elements);
	if (!elements || !elements.length) throw unread(format, errors);
	pages[page - 1] = { ...at, ...(pageName ? { name: pageName } : {}), elements };
	return { canvas: { v: 1, pages, updatedAt: new Date().toISOString() }, warnings: warningsOf(errors) };
}

/**
 * A canvas card's board: as JSON, or with `format` one page of it as code
 * (the whole board for "canvas"). Read only.
 */
export function canvasOf(mind, id, { format = "", page = 1 } = {}) {
	const n = cardOf(mind, id);
	if (!n.canvas) throw invalid("This card isn't a canvas.");
	if (!format) return { id: n.id, title: titleOf(n), canvas: n.canvas };
	const f = formatOf(format);
	const pages = n.canvas.pages;
	if (f === "canvas") return { id: n.id, title: titleOf(n), format: f, pages: pages.length, code: docCode(n.canvas) };
	const at = Number(page);
	if (!Number.isInteger(at) || at < 1 || at > pages.length) throw invalid(`This canvas has ${pages.length} page${pages.length === 1 ? "" : "s"}.`);
	const ctx = { notes: new Map(mind.notes.map((x) => [x.id, x])), boxes: new Map(mind.boxes.map((b) => [b.id, b])) };
	return { id: n.id, title: titleOf(n), format: f, page: at, pages: pages.length, code: pageCode(f, pages[at - 1].elements, ctx) };
}

/**
 * Draws code on a canvas card that is already there. Mermaid, D2 and JSON
 * Canvas redraw one page (things whose names stay keep their place and
 * look); the canvas's own code is the whole board.
 */
export async function redrawCanvas(mind, grant, id, input) {
	mustWrite(grant);
	const n = cardOf(mind, id);
	if (!n.canvas) throw invalid("This card isn't a canvas.");
	const { canvas, warnings } = drawCanvas(canvasInput(input), n.canvas);
	await change(mind, grant, { type: "canvas.set", noteId: id, canvas });
	return { ...canvasOf(mind, id), warnings };
}

function titleOf(n) {
	return (n.title || "").trim() || (n.article && n.article.title) || (n.body || "").split("\n").find((l) => l.trim())?.replace(/^#+\s*/, "").trim().slice(0, 120) || "";
}

/** Same Space's nearest cards for one card (read only). */
export function cardConnections(mind, id, opts = {}) {
	const n = cardOf(mind, id);
	const found = connectionsOf(mind, n, opts);
	return {
		card: { id: n.id, short_id: shortId(n.id) },
		ready: found.ready,
		...(found.ready ? {} : { note: "Same Space hasn't worked this card out yet. It works on the device of the person, once they have 50 cards and the app open." }),
		connections: found.connections,
	};
}

export const listBoxes = (mind) => mind.boxes.map((b) => toBox(b));
export const getBox = (mind, id) => toBox(boxOf(mind, id), mind.notes);
export const listTags = (mind) => tagList(mind.notes);

export async function createBox(mind, grant, input) {
	mustWrite(grant);
	const name = input && typeof input.name === "string" ? input.name.replace(/\s+/g, " ").trim().slice(0, MAX_BOX_NAME) : "";
	if (!name) throw bad("name is required.");
	if (mind.boxes.some((b) => b.name.toLowerCase() === name.toLowerCase())) throw new ApiError(409, "Conflict", "A box with that name already exists.");
	const ids = (input && Array.isArray(input.cards) ? input.cards : []).map((o) => cardOf(mind, o && o.id).id);
	const id = randomUUID();
	await change(mind, grant, { type: "space.create", box: { id, name } });
	for (const noteId of ids) await change(mind, grant, { type: "space.add", boxId: id, noteId });
	return getBox(mind, id);
}

export async function setBoxMember(mind, grant, boxId, cardId, on) {
	mustWrite(grant);
	const box = boxOf(mind, boxId);
	const n = cardOf(mind, cardId);
	const has = toBox(box, [n]).cards.length > 0;
	if (has !== on) await change(mind, grant, { type: on ? "space.add" : "space.remove", boxId: box.id, noteId: n.id });
}

/** Who the key acts for. */
export function session(mind, grant) {
	return {
		id: grant.id,
		account: { name: mind.name || "" },
		key: { name: mind.entry.name || "", kind: mind.entry.kind || "key" },
		isReadOnly: grant.access !== "full",
		created: mind.entry.createdAt || "",
	};
}

/**
 * What the key has used and what is close to a limit: credits in this
 * window, changes waiting for the app, Google Drive's space, and the
 * sizes the API takes. `warnings` names each limit that is getting close.
 */
export async function usage(mind, grant) {
	const credits = creditsOf(grant.id);
	const quota = await accountQuota(mind.rt).catch(() => ({ limit: null, used: null }));
	const waiting = mind.opFiles;
	const warnings = [];
	if (credits.remaining <= credits.limit * 0.2) warnings.push(`Credits are low: ${credits.remaining} of ${credits.limit} left. They come back in ${credits.resetsIn} seconds.`);
	if (waiting >= MAX_WAITING_OPS * 0.8) warnings.push(`${waiting} of ${MAX_WAITING_OPS} changes are waiting. Open SY so it can take them in before more are sent.`);
	if (quota.limit && quota.used / quota.limit >= 0.85) warnings.push("Google Drive is nearly full. Uploads will fail once it is full: free up space in Google Drive.");
	return {
		key: { id: grant.id, name: mind.entry.name || "", access: grant.access },
		credits: { ...credits, window_seconds: 300, cost: COST },
		waiting_changes: { count: waiting, limit: MAX_WAITING_OPS },
		drive: { account_used_bytes: quota.used, account_limit_bytes: quota.limit, sy_bytes: mind.bytes },
		limits: { request_bytes: REQUEST_LIMIT_BYTES, file_bytes: MAX_FILE_BYTES, files_per_card: MAX_FILES_PER_CARD, file_types: ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/heic", "application/pdf", "audio/mpeg", "audio/mp4", "audio/aac", "audio/wav", "audio/flac", "audio/ogg", "audio/aiff"] },
		warnings,
	};
}

// ---- Indexes ------------------------------------------------------------------------
//
// Lists that point to cards (models/index-rules.js). The Shelf's boxes are
// merged in, the way the app shows them: a box not merged yet reads as the
// Index it becomes (id "box-<box id>"), and changing one makes it for real.

/** The Indexes as the app shows them, shelves merged in. Worked out once per change. */
export function indexesOf(mind) {
	if (mind._indexView && mind._indexView.from === mind.indexes && mind._indexView.boxes === mind.boxes) return mind._indexView.list;
	const stored = mind.indexes || [];
	const merged = shelvesToIndexes({ boxes: mind.boxes, indexes: stored, notes: mind.notes, now: new Date().toISOString(), deleted: mind.deleted || {} }).changed;
	const ids = new Set(merged.map((x) => x.id));
	const list = sortIndexes([...stored.filter((x) => !ids.has(x.id)), ...merged]);
	Object.defineProperty(mind, "_indexView", { value: { from: mind.indexes, boxes: mind.boxes, list }, writable: true, configurable: true, enumerable: false });
	return list;
}

/** The Index `input` names: its id, or its name (any case). */
export function resolveIndex(mind, input) {
	const raw = String(input ?? "").trim();
	if (!raw) throw bad("Name the Index: its id or its name.");
	const list = indexesOf(mind);
	const byId = list.find((x) => x.id === raw);
	if (byId) return byId;
	const named = list.filter((x) => x.name.toLowerCase() === raw.toLowerCase());
	if (named.length === 1) return named[0];
	if (named.length > 1) throw new ApiError(409, "Ambiguous", `More than one Index is called "${raw}": ${named.map((x) => x.id).join(", ")}. Send its id.`);
	throw notFound("Index");
}

const indexCount = (mind, x) => cardsUnder(indexesOf(mind), x.id, new Set(mind.notes.map((n) => n.id))).size;

function smartOf(mind, x) {
	if (!x.about) return null;
	return { follows: aboutName(x.about, mind.boxes), ...(x.about.tag ? { tag: x.about.tag } : {}), ...(x.about.pattern ? { pattern: x.about.pattern } : {}), on: !!x.follow };
}

function indexBrief(mind, x) {
	const list = indexesOf(mind);
	const inside = indexesWith(list, "index", x.id);
	return {
		id: x.id,
		name: x.name,
		...(x.note ? { description: x.note } : {}),
		cards: indexCount(mind, x),
		sections: x.entries.filter((e) => e.kind === "index" && list.some((y) => y.id === e.id)).length,
		...(x.pinnedAt ? { pinned: true } : {}),
		...(inside.length ? { inside: inside.map((p) => ({ id: p.id, name: p.name })) } : {}),
		...(smartOf(mind, x) ? { smart_indexer: smartOf(mind, x) } : {}),
		modified: x.updatedAt,
	};
}

/** Every Index, the top ones (no other Index holds them) marked `top`. */
export function listIndexes(mind) {
	const top = new Set(rootIndexes(indexesOf(mind)).map((x) => x.id));
	return indexesOf(mind).map((x) => ({ ...indexBrief(mind, x), ...(top.has(x.id) ? { top: true } : {}) }));
}

/** What an Index's sort reads about each entry (models/indexes.js: entryFacts). */
function factsOf(mind) {
	const notes = new Map(mind.notes.map((n) => [n.id, n]));
	const indexes = new Map(indexesOf(mind).map((x) => [x.id, x]));
	const of = (e) => (e.kind === "note" ? notes.get(e.id) : indexes.get(e.id));
	return {
		name: (e) => (of(e) ? (e.kind === "note" ? cardTitle(of(e)) : of(e).name) : ""),
		modified: (e) => (of(e) && (of(e).editedAt || of(e).updatedAt)) || e.addedAt,
		type: (e) => (of(e) ? (e.kind === "index" ? "Index" : toCard(of(e), []).type) : ""),
	};
}

/** One Index: what it is, its sections (Indexes in it) and its cards, as the app shows them. */
export function getIndex(mind, input, origin = "") {
	const x = resolveIndex(mind, input);
	const notes = new Map(mind.notes.map((n) => [n.id, n]));
	const indexes = new Map(indexesOf(mind).map((y) => [y.id, y]));
	const shown = treeEntries(x, notes, indexes, factsOf(mind));
	const sort = sortOf(x);
	return {
		...indexBrief(mind, x),
		sort: { by: sort.by === "manual" ? "my_order" : sort.by, dir: sort.dir },
		view: VIEWS.includes(x.view) ? x.view : "list",
		entries: shown.map((e, i) => {
			const position = i + 1;
			if (e.kind === "index") return { kind: "section", position, ...indexBrief(mind, indexes.get(e.id)) };
			const n = notes.get(e.id);
			const card = toCard(n, mind.boxes, { notes: mind.notes });
			return { kind: "card", position, id: n.id, short_id: shortId(n.id), title: card.title, type: card.type, ...(card.parent ? { on_card: { id: card.parent.id, title: card.parent.title, number: card.parent.number } } : {}), ...(isPrivate(n) || card.private ? { private: true } : {}), added: e.addedAt, added_by: e.by === "indexer" ? "smart_indexer" : "you", url: `${origin}/#/note/${n.id}` };
		}),
	};
}

/** The Indexes a card is listed in: [{ id, name }]. */
export function cardIndexes(mind, id) {
	return indexesWith(indexesOf(mind), "note", id).map((x) => ({ id: x.id, name: x.name }));
}

const SORT_BY = { my_order: "manual", manual: "manual", added: "added", date_added: "added", modified: "modified", date_modified: "modified", name: "name", type: "type" };

function sortInput(v) {
	if (v === undefined) return undefined;
	const by = SORT_BY[String((v && v.by) || v || "").toLowerCase().replace(/[\s-]/g, "_")];
	if (!by) throw invalid('sort.by is one of "my_order", "added", "modified", "name", "type".');
	const dir = v && typeof v === "object" && (v.dir === "asc" || v.dir === "desc") ? v.dir : undefined;
	return { by, ...(dir ? { dir } : {}) };
}

function smartInput(v) {
	if (v === undefined) return undefined;
	if (v === null || v === false) return { about: null };
	if (typeof v !== "object") throw invalid('smart_indexer is { "tag": "travel" } or { "pattern": "^trip-" }, with "on": true or false; null clears it.');
	const tag = typeof v.tag === "string" ? cleanTag(v.tag) : "";
	const pattern = typeof v.pattern === "string" ? v.pattern.trim() : "";
	if (tag && pattern) throw invalid("Send a tag or a pattern, not both.");
	if (pattern) {
		try {
			new RegExp(pattern.replace(/^\/|\/$/g, ""), "i");
		} catch (_) {
			throw invalid("That pattern has a mistake in it.");
		}
	}
	return { ...(tag ? { about: { tag } } : pattern ? { about: { pattern } } : {}), ...(typeof v.on === "boolean" ? { follow: v.on } : {}) };
}

/** A card or a section named in an edit: { kind, id }. */
function itemInput(mind, a) {
	if (a.card !== undefined && a.section !== undefined) throw bad("Send a card or a section, not both.");
	if (a.card !== undefined) return { kind: "note", id: resolveCardId(mind, a.card) };
	if (a.section !== undefined) return { kind: "index", id: resolveIndex(mind, a.section).id };
	throw bad("Send the card (its id) or the section (an Index's id or name).");
}

/**
 * Changes the Indexes. `action`: create, update, delete, add, remove or move.
 * Never touches a card: an Index only points to cards.
 */
export async function editIndex(mind, grant, a = {}, origin = "") {
	mustWrite(grant);
	const action = String(a.action || "");
	if (action === "create") {
		const name = cleanIndexName(a.name);
		if (!name) throw bad("name is required.");
		if (indexesOf(mind).some((x) => x.name.toLowerCase() === name.toLowerCase())) throw new ApiError(409, "Conflict", `An Index called "${name}" already exists. Add to it instead.`);
		const noteIds = (Array.isArray(a.cards) ? a.cards : []).map((c) => resolveCardId(mind, c));
		const into = a.inside !== undefined && a.inside !== null && a.inside !== "" ? resolveIndex(mind, a.inside) : null;
		const smart = smartInput(a.smart_indexer) || {};
		const sort = sortInput(a.sort);
		const id = randomUUID();
		await change(mind, grant, { type: "index.create", index: { id, name, note: typeof a.description === "string" ? a.description : "", ...(smart.about ? { about: smart.about, follow: smart.follow !== false } : {}), noteIds, ...(sort ? { sort } : {}), ...(VIEWS.includes(a.view) ? { view: a.view } : {}) }, ...(into ? { intoId: into.id } : {}) });
		if (a.pinned === true) await change(mind, grant, { type: "index.update", indexId: id, pinned: true });
		return getIndex(mind, id, origin);
	}
	const x = resolveIndex(mind, a.index);
	if (action === "update") {
		const op = { type: "index.update", indexId: x.id };
		if (a.name !== undefined) {
			if (!cleanIndexName(a.name)) throw invalid("name is empty.");
			op.name = a.name;
		}
		if (a.description !== undefined) op.note = typeof a.description === "string" ? a.description : "";
		if (a.sort !== undefined) op.sort = sortInput(a.sort);
		if (a.pinned !== undefined) op.pinned = a.pinned === true;
		if (a.view !== undefined) {
			if (a.view !== "list" && !VIEWS.includes(a.view)) throw invalid('view is "list", "masonry" or "orbits".');
			op.view = a.view;
		}
		const smart = smartInput(a.smart_indexer);
		if (smart) {
			if ("about" in smart) op.about = smart.about;
			if ("follow" in smart) op.follow = smart.follow;
			if (smart.follow && !smart.about && !x.about) throw invalid("Say what the Smart Indexer follows: a tag or a pattern.");
		}
		if (Object.keys(op).length === 2) throw bad("Nothing to change: send name, description, sort, pinned, view or smart_indexer.");
		await change(mind, grant, op);
		return getIndex(mind, x.id, origin);
	}
	if (action === "delete") {
		await change(mind, grant, { type: "index.delete", indexId: x.id });
		return { deleted: true, id: x.id, name: x.name, note: "Only the Index went: its cards are all still there." };
	}
	if (action === "add" || action === "remove" || action === "move") {
		const item = itemInput(mind, a);
		const has = x.entries.some((e) => e.kind === item.kind && e.id === item.id);
		if (action === "add") {
			if (item.kind === "index" && wouldLoop(indexesOf(mind), x.id, item.id)) throw invalid("That would put an Index inside itself.");
			if (!has) await change(mind, grant, { type: "index.add", indexId: x.id, kind: item.kind, itemId: item.id });
		} else if (action === "remove") {
			if (has) await change(mind, grant, { type: "index.remove", indexId: x.id, kind: item.kind, itemId: item.id });
		} else {
			if (!has) throw invalid(`That ${item.kind === "note" ? "card" : "section"} isn't in this Index.`);
			if (!Number.isInteger(a.position) || a.position < 1) throw invalid("position is a whole number, starting at 1.");
			await change(mind, grant, { type: "index.move", indexId: x.id, kind: item.kind, itemId: item.id, to: a.position - 1 });
		}
		return getIndex(mind, x.id, origin);
	}
	throw bad('action is one of "create", "update", "delete", "add", "remove", "move".');
}

/** The ids of every card an Index reaches, its sections too. */
export function indexCardIds(mind, input) {
	const x = resolveIndex(mind, input);
	return cardsUnder(indexesOf(mind), x.id, new Set(mind.notes.map((n) => n.id)));
}
