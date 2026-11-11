// What the SY API can do with someone's cards, whichever way the request
// came in: the REST routes (api/v1.js) and the MCP tools (api/mcp.js) both
// call these. Each takes the caller's `mind` (their cards as loadMind read
// them) and their grant.
import { randomUUID } from "node:crypto";
import { applyOps, BOARD_SIZE, cleanTag, MAX_FILES_PER_CARD } from "../src/models/api-ops.js";
import { ApiError, accountQuota, fileBytes, MAX_WAITING_OPS, writeFile, writeOp } from "./_api-drive.js";
import { MAX_FILE_BYTES, sniff } from "./_api-files.js";
import { MAX_IMAGE_SOURCE_BYTES, optimizedImage } from "./_api-images.js";
import { creditsOf } from "./_api-http.js";
import { connectionsOf, sameLink, search, shortId, tagList, toBox, toCard } from "./_api-objects.js";

const SAFE_ID = /^[\w-]{1,100}$/;
const MAX_BOX_NAME = 40;

/** What each kind of call costs, in credits (the usage endpoint lists these too). */
export const COST = { free: 0, read: 1, search: 3, write: 5, upload: 10 };
/** The most a request body can be on Vercel (4.5 MB), so bigger bodies are never read. */
export const REQUEST_LIMIT_BYTES = 4500000;

const notFound = (what = "card") => new ApiError(404, "NotFound", `No ${what} with that ID exists.`);
const invalid = (detail) => new ApiError(422, "Unprocessable", detail);
const bad = (detail) => new ApiError(400, "BadRequest", detail);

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

// Writes the change to Drive, then lays it over `mind` so the answer shows it.
async function change(mind, grant, op) {
	const full = await writeOp(mind, grant, op);
	const next = applyOps(mind, [full]);
	Object.assign(mind, { notes: next.notes, boxes: next.boxes, trash: next.trash, deleted: next.deleted });
	return full;
}

const view = (mind, id, opts = {}) => toCard(cardOf(mind, id), mind.boxes, { content: true, ...opts });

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
	return notes.slice(0, limit).map((n) => toCard(n, mind.boxes, { content, origin }));
}

export function searchCards(mind, q, limit = 100) {
	return search(mind.notes, mind.boxes, q).slice(0, limit);
}

export function getCard(mind, id, origin = "") {
	const trashed = SAFE_ID.test(id || "") ? mind.trash.find((e) => e.note.id === id) : null;
	// A card in the trash can still be read by its ID, marked deleted.
	if (trashed && !mind.notes.some((n) => n.id === id)) return toCard(trashed.note, mind.boxes, { content: true, deleted: trashed.trashedAt, origin });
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
	const file = input.file ? checkFile(input.file) : null;
	if (file && hasUrl) throw bad("A card takes a file or a url, not both.");
	if (!file && hasUrl === hasContent) throw bad("Provide exactly one of url, content, or a file.");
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
	const attachments = file ? [await keepFile(mind, file)] : [];
	await change(mind, grant, { type: "create", note: { id, title: typeof input.title === "string" ? input.title : "", body, tags, attachments } });
	for (const box of boxes) await change(mind, grant, { type: "space.add", boxId: box.id, noteId: id });
	return { card: view(mind, id, { origin }), created: true };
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
	return view(mind, id, { origin });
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
	if (!("title" in op) && !("completed" in op)) throw bad("Nothing to change: send title or completed.");
	await change(mind, grant, op);
	return view(mind, id, { origin });
}

export async function replaceContent(mind, grant, id, markdown, origin = "") {
	mustWrite(grant);
	const n = cardOf(mind, id);
	if (n.article || n.canvas || (n.attachments && n.attachments.length)) throw invalid("Only a written note's content can be replaced.");
	if (typeof markdown !== "string" || !markdown.trim()) throw invalid("The new content is empty.");
	await change(mind, grant, { type: "update", noteId: id, body: markdown });
	return view(mind, id, { origin });
}

export async function changeTags(mind, grant, id, { add = [], remove = [] }, origin = "") {
	mustWrite(grant);
	cardOf(mind, id);
	await change(mind, grant, { type: "tag", noteId: id, add, remove });
	return view(mind, id, { origin });
}

export async function pinCard(mind, grant, id, on, origin = "") {
	mustWrite(grant);
	const n = cardOf(mind, id);
	if (on && !n.pinnedAt && mind.notes.filter((x) => x.pinnedAt).length >= BOARD_SIZE) throw invalid(`The board is full: it holds ${BOARD_SIZE} cards.`);
	if (!!n.pinnedAt !== on) await change(mind, grant, { type: "pin", noteId: id, on });
	return view(mind, id, { origin });
}

export async function deleteCard(mind, grant, id) {
	mustWrite(grant);
	// Deleting twice is the same as deleting once.
	if (!mind.notes.some((n) => n.id === id)) {
		if (mind.trash.some((e) => e.note.id === id)) return;
		throw notFound();
	}
	await change(mind, grant, { type: "delete", noteId: id });
}

export async function restoreCard(mind, grant, id, origin = "") {
	mustWrite(grant);
	if (mind.notes.some((n) => n.id === id)) return view(mind, id, { origin });
	if (!mind.trash.some((e) => e.note.id === id)) throw notFound();
	await change(mind, grant, { type: "restore", noteId: id });
	return view(mind, id, { origin });
}

/** A canvas card's board, as JSON (read only). */
export function canvasOf(mind, id) {
	const n = cardOf(mind, id);
	if (!n.canvas) throw invalid("This card isn't a canvas.");
	return { id: n.id, title: titleOf(n), canvas: n.canvas };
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
