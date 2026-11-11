// What the Extensions API can do with someone's cards, whichever way the
// request came in: the REST routes (api/v1.js) and the MCP tools
// (api/mcp.js) both call these. Each takes the caller's `mind` (their cards
// as loadMind read them) and their grant.
import { randomUUID } from "node:crypto";
import { applyOps, BOARD_SIZE, cleanTag, MAX_BOX_NAME } from "../src/models/api-ops.js";
import { ApiError, writeOp } from "./_api-drive.js";
import { sameLink, search, tagList, toObject, toSpace } from "./_api-objects.js";

const SAFE_ID = /^[\w-]{1,100}$/;

const notFound = (what = "object") => new ApiError(404, "NotFound", `No ${what} with that ID exists.`);
const invalid = (detail) => new ApiError(422, "Unprocessable", detail);
const bad = (detail) => new ApiError(400, "BadRequest", detail);

function mustWrite(grant) {
	if (grant.access !== "full") throw new ApiError(403, "Forbidden", "This key is read only.");
}

function noteOf(mind, id) {
	const n = SAFE_ID.test(id || "") ? mind.notes.find((x) => x.id === id) : null;
	if (!n) throw notFound();
	return n;
}

function boxOf(mind, id) {
	const b = SAFE_ID.test(id || "") ? mind.boxes.find((x) => x.id === id) : null;
	if (!b) throw notFound("space");
	return b;
}

// Writes the change to Drive, then lays it over `mind` so the answer shows it.
async function change(mind, grant, op) {
	const full = await writeOp(mind, grant, op);
	const next = applyOps(mind, [full]);
	Object.assign(mind, { notes: next.notes, boxes: next.boxes, trash: next.trash, deleted: next.deleted });
	return full;
}

const view = (mind, id, opts) => toObject(noteOf(mind, id), mind.boxes, { content: true, ...opts });

/** Tag names out of ["a"] or [{ name: "a" }]. */
export function tagNames(list) {
	if (!Array.isArray(list)) throw bad("Send an array of tags, like [{ \"name\": \"reading\" }].");
	const out = list.map((t) => cleanTag(typeof t === "string" ? t : t && t.name)).filter(Boolean);
	if (!out.length && list.length) throw invalid("No tag in the list has a name.");
	return out;
}

export function listObjects(mind, { q = "", ids = [], spaceId = "", limit = 1000, content = false } = {}) {
	let notes = mind.notes;
	if (ids.length) notes = notes.filter((n) => ids.includes(n.id));
	if (spaceId) {
		const box = boxOf(mind, spaceId);
		notes = notes.filter((n) => toSpace(box, [n]).objects.length);
	}
	if (q) notes = search(notes, mind.boxes, q).map((r) => r.note);
	return notes.slice(0, limit).map((n) => toObject(n, mind.boxes, { content }));
}

export function searchObjects(mind, q, limit = 100) {
	return search(mind.notes, mind.boxes, q).slice(0, limit);
}

export function getObject(mind, id) {
	const trashed = SAFE_ID.test(id || "") ? mind.trash.find((e) => e.note.id === id) : null;
	// A card in the trash can still be read by its ID, marked deleted.
	if (trashed && !mind.notes.some((n) => n.id === id)) return toObject(trashed.note, mind.boxes, { content: true, deleted: trashed.trashedAt });
	return view(mind, id);
}

/**
 * Saves a link or a written note. Resolves { object, created }: a link
 * saved before gives the card that's there (`created: false`).
 */
export async function createObject(mind, grant, input) {
	mustWrite(grant);
	if (!input || typeof input !== "object" || Array.isArray(input)) throw bad("Send a JSON object.");
	const hasUrl = input.url !== undefined;
	const hasContent = input.content !== undefined;
	if (input.blob !== undefined) throw new ApiError(415, "UnsupportedMediaType", "Files can't be uploaded through the API yet.");
	if (hasUrl === hasContent) throw bad("Provide exactly one of url or content.");
	let body;
	if (hasUrl) {
		let url;
		try {
			url = new URL(String(input.url));
		} catch (_) {
			throw invalid("url is not a full address.");
		}
		if (!/^https?:$/.test(url.protocol)) throw invalid("url must start with http:// or https://.");
		const had = sameLink(mind.notes, url.href);
		if (had) return { object: view(mind, had.id), created: false };
		// A note that is only a link: the app reads the page and makes it a card.
		body = url.href;
	} else {
		const c = input.content;
		if (c && typeof c === "object" && !["text/markdown", "text/plain"].includes(c.type)) throw new ApiError(415, "UnsupportedMediaType", "content.type must be text/markdown or text/plain.");
		body = typeof c === "string" ? c : c && typeof c.body === "string" ? c.body : null;
		if (body === null || !body.trim()) throw invalid("content is empty.");
	}
	const spaces = (Array.isArray(input.spaces) ? input.spaces : []).map((s) => boxOf(mind, s && s.id));
	const id = randomUUID();
	await change(mind, grant, { type: "create", note: { id, title: typeof input.title === "string" ? input.title : "", body, tags: input.tags === undefined ? [] : tagNames(input.tags) } });
	for (const box of spaces) await change(mind, grant, { type: "space.add", boxId: box.id, noteId: id });
	return { object: view(mind, id), created: true };
}

export async function updateObject(mind, grant, id, input) {
	mustWrite(grant);
	noteOf(mind, id);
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
	return view(mind, id);
}

export async function replaceContent(mind, grant, id, markdown) {
	mustWrite(grant);
	const n = noteOf(mind, id);
	if (n.article || n.canvas || (n.attachments && n.attachments.length)) throw invalid("Only a written note's content can be replaced.");
	if (typeof markdown !== "string" || !markdown.trim()) throw invalid("The new content is empty.");
	await change(mind, grant, { type: "update", noteId: id, body: markdown });
	return view(mind, id);
}

export async function changeTags(mind, grant, id, { add = [], remove = [] }) {
	mustWrite(grant);
	noteOf(mind, id);
	await change(mind, grant, { type: "tag", noteId: id, add, remove });
	return view(mind, id);
}

export async function pinObject(mind, grant, id, on) {
	mustWrite(grant);
	const n = noteOf(mind, id);
	if (on && !n.pinnedAt && mind.notes.filter((x) => x.pinnedAt).length >= BOARD_SIZE) throw invalid(`The board is full: it holds ${BOARD_SIZE} cards.`);
	if (!!n.pinnedAt !== on) await change(mind, grant, { type: "pin", noteId: id, on });
	return view(mind, id);
}

export async function deleteObject(mind, grant, id) {
	mustWrite(grant);
	// Deleting twice is the same as deleting once.
	if (!mind.notes.some((n) => n.id === id)) {
		if (mind.trash.some((e) => e.note.id === id)) return;
		throw notFound();
	}
	await change(mind, grant, { type: "delete", noteId: id });
}

export async function restoreObject(mind, grant, id) {
	mustWrite(grant);
	if (mind.notes.some((n) => n.id === id)) return view(mind, id);
	if (!mind.trash.some((e) => e.note.id === id)) throw notFound();
	await change(mind, grant, { type: "restore", noteId: id });
	return view(mind, id);
}

export const listSpaces = (mind) => mind.boxes.map((b) => toSpace(b));
export const getSpace = (mind, id) => toSpace(boxOf(mind, id), mind.notes);
export const listTags = (mind) => tagList(mind.notes);

export async function createSpace(mind, grant, input) {
	mustWrite(grant);
	const name = input && typeof input.name === "string" ? input.name.replace(/\s+/g, " ").trim().slice(0, MAX_BOX_NAME) : "";
	if (!name) throw bad("name is required.");
	if (mind.boxes.some((b) => b.name.toLowerCase() === name.toLowerCase())) throw new ApiError(409, "Conflict", "A space with that name already exists.");
	const ids = (input && Array.isArray(input.objects) ? input.objects : []).map((o) => noteOf(mind, o && o.id).id);
	const id = randomUUID();
	await change(mind, grant, { type: "space.create", box: { id, name } });
	for (const noteId of ids) await change(mind, grant, { type: "space.add", boxId: id, noteId });
	return getSpace(mind, id);
}

export async function spaceMember(mind, grant, spaceId, objectId, on) {
	mustWrite(grant);
	const box = boxOf(mind, spaceId);
	const n = noteOf(mind, objectId);
	const has = toSpace(box, [n]).objects.length > 0;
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
