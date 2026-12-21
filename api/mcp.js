// Vercel serverless function: the Sincerely Yours MCP server, at /mcp, and
// the sign-in (OAuth 2.1) that Claude, ChatGPT and other agents use to reach it.
//
// vercel.json sends these here:
//   /mcp                                          the MCP server (POST, JSON-RPC)
//   /.well-known/oauth-protected-resource[/mcp]   ?op=resource
//   /.well-known/oauth-authorization-server       ?op=metadata
//   /oauth/register                               ?op=register  (an agent introduces itself)
//   /oauth/token                                  ?op=token     (a code or refresh token for an access token)
// /oauth/authorize is the app itself: it asks the person, then calls
// ?op=client and ?op=grant here (the app's Origin only).
//
// Nothing is stored: a client id, a code and the tokens are each a sealed
// note to ourselves (api/_api-auth.js). The grant is listed in the person's
// own Drive by the app, where deleting it turns the agent's access off.
import { createHash } from "node:crypto";
import { cachedImage, optimizedImage, MAX_IMAGE_SOURCE_BYTES } from "./_api-images.js";
import { ALLOWED_ORIGIN } from "./_origin.js";
import { configured, grantFromToken, newId, pkceMatches, seal, unseal } from "./_api-auth.js";
import * as core from "./_api-core.js";
import { COST } from "./_api-core.js";
import { ApiError, accessFor, loadMind, touchSeen } from "./_api-drive.js";
import { shortId } from "./_api-objects.js";
import { bodyFields, bodyJson, charge, openCors, originOf, queryOf, send, sendBytes } from "./_api-http.js";
import { PRIVATE_TAGS } from "../src/models/private-cards.js";

export const config = { maxDuration: 60 };

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const CODE_SECONDS = 300;
const TOKEN_SECONDS = 3600;

/* ---- sign-in ------------------------------------------------------------------ */

const clientMark = (clientId) => createHash("sha256").update(String(clientId)).digest("hex").slice(0, 24);

/** Where an agent may be sent back to: https, this computer, or an app's own scheme. */
function okRedirect(uri) {
	if (typeof uri !== "string" || uri.length > 400) return false;
	let u;
	try {
		u = new URL(uri);
	} catch (_) {
		return false;
	}
	if (u.protocol === "https:") return true;
	if (u.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
	return !["javascript:", "data:", "vbscript:", "file:", "blob:", "about:"].includes(u.protocol);
}

function oauthError(res, status, error, description) {
	send(res, status, { error, error_description: description });
}

async function register(req, res) {
	if (req.method !== "POST") return oauthError(res, 405, "invalid_request", "Use POST.");
	const body = (await bodyJson(req)) || {};
	const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.slice(0, 5) : [];
	if (!uris.length || !uris.every(okRedirect)) return oauthError(res, 400, "invalid_redirect_uri", "redirect_uris must be https addresses, this computer, or an app's own scheme.");
	const name = typeof body.client_name === "string" && body.client_name.trim() ? body.client_name.trim().slice(0, 80) : "An agent";
	send(res, 201, {
		client_id: seal("syc_", { uris, name }),
		client_id_issued_at: Math.floor(Date.now() / 1000),
		client_name: name,
		redirect_uris: uris,
		grant_types: ["authorization_code", "refresh_token"],
		response_types: ["code"],
		token_endpoint_auth_method: "none",
	});
}

function clientOf(clientId, redirectUri) {
	const client = unseal("syc_", clientId);
	if (!client || !Array.isArray(client.uris) || !client.uris.includes(redirectUri)) return null;
	return client;
}

// The app, before it asks the person: who is this agent?
async function clientInfo(req, res) {
	const body = (await bodyJson(req)) || {};
	const client = clientOf(body.client_id, body.redirect_uri);
	if (!client) return oauthError(res, 400, "invalid_client", "This agent isn't known here, or would send you somewhere it didn't say.");
	send(res, 200, { name: client.name });
}

// The app, once the person said yes: a one-time code for the agent.
async function grant(req, res) {
	const body = (await bodyJson(req)) || {};
	const client = clientOf(body.client_id, body.redirect_uri);
	if (!client) return oauthError(res, 400, "invalid_client", "This agent isn't known here.");
	if (typeof body.refresh_token !== "string" || !body.refresh_token) return oauthError(res, 400, "invalid_request", "Sign in with Google first.");
	if (body.code_challenge_method !== "S256" || typeof body.code_challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.code_challenge)) return oauthError(res, 400, "invalid_request", "The agent must use PKCE (S256).");
	const id = newId();
	const access = body.access === "read" ? "read" : "full";
	const code = seal("syx_", { id, rt: body.refresh_token, access, cc: body.code_challenge, ru: body.redirect_uri, c: clientMark(body.client_id), exp: Math.floor(Date.now() / 1000) + CODE_SECONDS });
	send(res, 200, { id, code, name: client.name, access });
}

function tokens(res, { id, rt, access }, refreshToken) {
	send(res, 200, {
		access_token: seal("syt_", { id, rt, access, exp: Math.floor(Date.now() / 1000) + TOKEN_SECONDS }),
		token_type: "Bearer",
		expires_in: TOKEN_SECONDS,
		refresh_token: refreshToken || seal("syr_", { id, rt, access }),
		scope: access === "full" ? "read write" : "read",
	});
}

async function token(req, res) {
	if (req.method !== "POST") return oauthError(res, 405, "invalid_request", "Use POST.");
	const body = await bodyFields(req);
	if (body.grant_type === "authorization_code") {
		const code = unseal("syx_", body.code);
		if (!code || !code.rt) return oauthError(res, 400, "invalid_grant", "The code is wrong or has run out.");
		if (code.c !== clientMark(body.client_id) || code.ru !== body.redirect_uri) return oauthError(res, 400, "invalid_grant", "The code was made for another agent.");
		if (!pkceMatches(body.code_verifier, code.cc)) return oauthError(res, 400, "invalid_grant", "The code verifier doesn't match.");
		return tokens(res, code);
	}
	if (body.grant_type === "refresh_token") {
		const held = unseal("syr_", body.refresh_token);
		if (!held || !held.rt) return oauthError(res, 400, "invalid_grant", "The refresh token is not valid.");
		return tokens(res, held, body.refresh_token);
	}
	oauthError(res, 400, "unsupported_grant_type", "Use authorization_code or refresh_token.");
}

/* ---- the tools ---------------------------------------------------------------- */

const text = (data) => ({ content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data) }] });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const S = { type: "string" };
const ID_HELP = "The card's id: the full one, or its short id (the first 8 characters, as in [[b659ef49]]; at least 6).";
const ID = { ...S, description: ID_HELP };
// The private tags hide a card, so an agent is told what they do and adds them only when asked.
// Notes on cards (models/child-cards.js), the same rules as in the app.
const NOTES_RULES = "A card can hold other cards as its notes, one level deep: a note can't hold notes, and a card that has notes can't go inside another card (move its notes out first). A note shows under its card (get_card lists them under notes, and a note names its card under parent), not among the cards, and it is private when its card is. To link to any card in Markdown write [[its short ID]]; the app shows the title.";
const RESERVED_TAGS = `The tags ${PRIVATE_TAGS.join(", ")} are reserved: a card with one is private, kept out of the person's cards and searches until they search for it. Add or remove one only when the person asks.`;
const tagsIn = { type: "array", items: S, description: `Tag names, without the #. ${RESERVED_TAGS}` };
const boxesIn = { type: "array", items: S, description: "IDs of boxes to put the card in." };
// A file sent as text: the API's request body is 4.5 MB at most, and base64 adds a third.
const MCP_FILE_BYTES = 3 * 1024 * 1024;
const MCP_FILE_TEXT = Math.ceil(MCP_FILE_BYTES / 3) * 4;
// Pictures an agent's chat can draw inline (MCP image blocks).
const SHOW_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
// A short summary for show_card: a link card's summary, else the card's first words.
const SHORT = 280;
const CARD_MARKDOWN = "For an inline comment or quote, prefix its lines with `> `. For a callout, start with `> [!info|blue]` on its own line, then prefix its body lines with `> `. Omit `|blue` for the default color. Passage-linked comments belong to the reader's Comment tab.";
// Smart tables, as an agent reads and writes them (models/smart-table-text.js, api/_api-core.js: replaceContent).
const TABLE_MARKDOWN =
	"A smart table is a Markdown table with a line like `{: smart=…}` after it (a blank line between): that line holds each column's type, so keep it as it is. get_card lists each smart table's columns under tables. A table sent back without that line, or with columns added or moved, keeps its column types by column name. Checkbox cells are [x] or [ ]; select cells hold one option's name, multi-select cells names split by commas; dates are YYYY-MM-DD. Pictures already in a card read as ![name](#picture-N): keep that to keep the picture.";
const TYPES_LIST = "text, number, file, select, multi, date, checkbox, url, email, phone";
const TABLES_IN = {
	type: "array",
	description: `Make a table smart, change its columns' types, or make it plain again. table counts every table in content from 1. columns has one entry per column, in order: a type (${TYPES_LIST}) or an object such as { "type": "select", "options": [{ "name": "Done", "color": "green" }] } or { "type": "number", "format": "currency", "currency": "USD" }. Leave it out to keep the types a table has.`,
	items: obj({ table: { type: "integer", minimum: 1 }, columns: { type: "array", items: {} }, smart: { type: "boolean", description: "false makes the table plain." } }, ["table"]),
};
const FILES_IN = {
	type: "array",
	description: "Files to put in the note's words, most often in a smart table's File column: write [name](#new-file-1) where the first goes, #new-file-2 for the second, and so on. Pictures (JPEG, PNG, GIF, WebP, AVIF, HEIC) show in place; a PDF or sound is kept with the card and shown as a link. Each up to 3 MB, and every file must be placed.",
	items: obj({ file_base64: { ...S, description: "The file's bytes, as base64." }, file_name: S }, ["file_base64", "file_name"]),
};

// How long a picture link from show_card works: the chat loads it right away.
const PICTURE_LINK_MS = 10 * 60 * 1000;

const cardLink = (origin, id) => `${origin}/#/note/${id}`;

// A card's id as an agent sent it: the full one, or the short one the app and
// its [[links]] use. Every tool that takes a card goes through this.
const cardId = (mind, v) => core.resolveCardId(mind, v);
// A card with its short id beside the full one, so an agent can write [[short_id]].
const withShort = (o) => ({ id: o.id, short_id: shortId(o.id), ...o });
const saved = async (mind, grant, input, origin) => withShort((await core.createCard(mind, grant, input, origin)).card);

function brief(mind, id, origin) {
	const o = core.getCard(mind, id, origin);
	return {
		id: o.id,
		short_id: shortId(o.id),
		title: o.title,
		url: (o.source && o.source.url) || cardLink(origin, o.id),
		type: o.type,
		excerpt: o.excerpt,
		tags: o.tags.map((t) => t.name),
		// A note on a card shows its card, as the app's "⤷ Trip to Hawaii" does.
		...(o.parent ? { on_card: { id: o.parent.id, short_id: shortId(o.parent.id), title: o.parent.title, number: o.parent.number } } : {}),
		...(o.notes ? { notes: o.notes.length } : {}),
		...(o.private ? { private: true } : {}),
		created: o.created,
	};
}

/** Files to place in a note's words (FILES_IN), as bytes: [{ bytes, name }]. */
function filesArg(a) {
	if (a.files === undefined) return [];
	if (!Array.isArray(a.files)) throw new ApiError(400, "BadRequest", "files is a list of { file_base64, file_name }.");
	if (a.files.length > 10) throw new ApiError(400, "BadRequest", "Send up to 10 files at a time.");
	return a.files.map((f) => {
		const file = fileArg(f || {});
		if (!file) throw new ApiError(400, "BadRequest", "Each file needs file_base64.");
		return file;
	});
}

/** A file from a tool's arguments, as bytes: { bytes, name }. */
function fileArg(a) {
	if (typeof a.file_base64 !== "string" || !a.file_base64) return null;
	if (a.file_base64.length > MCP_FILE_TEXT) throw new ApiError(413, "PayloadTooLarge", `Files sent through a tool can be up to ${MCP_FILE_BYTES / 1024 / 1024} MB.`);
	return { bytes: Buffer.from(a.file_base64, "base64"), name: typeof a.file_name === "string" ? a.file_name : "file" };
}

// Each tool: its name, what an agent is told, what it takes, what it costs, and what it does.
// These are the tools from before the twelve (TOOLS, below): still answered by name, no longer listed.
const OLD_TOOLS = [
	{
		name: "search_cards",
		title: "Search cards",
		cost: COST.search,
		description:
			'Find cards in the person\'s SY by words. Supports "exact phrases", -word to leave out, a || b for either, and filters: tag:reading, type:article (or note, video, book, image, pdf, audio, …), title:"…", domain:nytimes.com, completed:false, pinned:true, box:"Box name", file:image, created:2026-03. Returns the best matches; call get_card for a card in full.',
		inputSchema: obj({ query: { ...S, description: "The search query." }, limit: { type: "integer", minimum: 1, maximum: 50, description: "How many results (20 by default)." } }, ["query"]),
		run: (mind, grant, a, origin) => ({ results: core.searchCards(mind, String(a.query || ""), Math.min(Number(a.limit) || 20, 50)).map((r) => brief(mind, r.note.id, origin)) }),
	},
	{
		name: "get_card",
		title: "Read a card",
		cost: COST.read,
		description: "Read one card in full by its id: its title, its whole text as Markdown (pictures in it as #picture-N), its smart tables' columns (tables), where it came from, its tags, boxes and files.",
		inputSchema: obj({ id: { ...S, description: ID_HELP } }, ["id"]),
		run: (mind, grant, a, origin) => {
			const o = core.getCard(mind, cardId(mind, a.id), origin);
			return { id: o.id, short_id: shortId(o.id), title: o.title, text: o.content.body, url: (o.source && o.source.url) || cardLink(origin, o.id), metadata: { type: o.type, tags: o.tags.map((t) => t.name), boxes: o.boxes.map((b) => b.id), files: o.files || [], completed: o.completed, pinned: !!o.pinned, created: o.created, modified: o.modified, ...(o.summary ? { summary: o.summary } : {}), ...(o.deleted ? { deleted: o.deleted } : {}) } };
		},
	},
	{
		name: "list_cards",
		title: "List cards",
		cost: COST.read,
		description: "List cards, the newest first, without their full text. Optionally only those a query finds (same syntax as search_cards) or those in one box.",
		inputSchema: obj({ query: S, box_id: { ...S, description: "Only cards in this box." }, limit: { type: "integer", minimum: 1, maximum: 200, description: "How many (50 by default)." } }),
		run: (mind, grant, a, origin) => ({ cards: core.listCards(mind, { q: String(a.query || ""), boxId: String(a.box_id || ""), limit: Math.min(Number(a.limit) || 50, 200), origin }).map(withShort), total: mind.notes.length }),
	},
	{
		name: "get_connections",
		title: "Find related cards",
		cost: COST.search,
		description: "Cards that are close to this one, as Same Space worked them out on the person's device: each with a score from 0 to 1 and what it is close in (meaning, look, color, tags, box, links, time, mood). Set images to true to compare pictures too.",
		inputSchema: obj({ id: ID, images: { type: "boolean" }, limit: { type: "integer", minimum: 1, maximum: 50 } }, ["id"]),
		run: (mind, grant, a) => core.cardConnections(mind, cardId(mind, a.id), { images: a.images === true, limit: Math.min(Number(a.limit) || 24, 50) }),
	},
	{
		name: "get_file",
		title: "Read a file",
		cost: COST.read,
		description: "A picture, PDF or sound a card keeps, as base64. Set optimized to true for a smaller, high-quality image copy; the original stays unchanged. Only outputs up to 3 MB.",
		inputSchema: obj({ card_id: ID, file_id: S, optimized: { type: "boolean", description: "Return a compact image copy for sharing." } }, ["card_id", "file_id"]),
		run: async (mind, grant, a) => {
			const { meta, bytes } = await core.cardFile(mind, cardId(mind, a.card_id), String(a.file_id || ""), { optimized: a.optimized === true });
			if (bytes.length > MCP_FILE_BYTES) throw new ApiError(422, "Unprocessable", "This file is over 3 MB: open it in the app.");
			return { id: meta.id, name: meta.name, type: meta.type, kind: meta.kind, size: bytes.length, base64: bytes.toString("base64"), ...(meta.original_size ? { optimized: meta.optimized, original_size: meta.original_size } : {}) };
		},
	},
	{
		name: "show_card",
		title: "Show a card in the chat",
		cost: COST.read,
		renders: true,
		description: "Displays a card in the chat, the way mymind's show_object does: the card's picture (when it has one), its title, a short summary, and a link that opens it in SY. Large static pictures automatically use a smaller, high-quality copy without changing the original. Use it when the person wants to see a card. Use get_card when you need its whole text.",
		inputSchema: obj({ id: ID }, ["id"]),
		run: async (mind, grant, a, origin) => {
			// get_card's rules: a card the key can't read is not found; a trashed card still shows, marked.
			const card = core.getCard(mind, cardId(mind, a.id), origin);
			const summary = (card.summary || card.excerpt || "").replace(/\s+/g, " ").trim().slice(0, SHORT);
			const link = cardLink(origin, card.id);
			const shown = (card.files || []).find((x) => x.kind === "image" && SHOW_IMAGE_TYPES.includes(x.type));
			let picture = null;
			let note = null;
			if (shown && !card.deleted) {
				if (mind.fileIds.has(shown.id)) {
					let prepared;
					try {
						prepared = await core.cardFile(mind, card.id, shown.id, { optimized: true });
					} catch (error) {
						if (error.status === 422) note = "The picture is too big to show here or couldn't be prepared. Open the card in SY to see it.";
						else throw error;
					}
					if (prepared) {
						// A short-lived link the chat can load without our bearer token. It carries the Drive file and a short-lived Drive token, never the refresh token.
						const access = await accessFor(mind.rt);
						const expires = Math.min(Date.now() + PICTURE_LINK_MS, access.expiresAt - 60000);
						const t = seal("syp_", { d: mind.fileIds.get(shown.id), t: access.token, ty: shown.type, im: prepared.imageKey, optimized: true, exp: Math.floor(expires / 1000) });
						picture = { url: `${origin}/mcp?op=picture&t=${t}`, type: prepared.meta.type, size: prepared.meta.size, expires_at: new Date(expires).toISOString() };
					}
				}
			}
			const title = card.title || "Untitled";
			const blocks = [{ type: "text", text: `Rendered ${title}` }];
			return { blocks, data: { id: card.id, title, summary, type: card.type, link, source_url: (card.source && card.source.url) || null, in_trash: !!card.deleted, picture, ...(note ? { note } : {}) } };
		},
	},
	{
		name: "get_canvas",
		title: "Read a canvas",
		cost: COST.read,
		description: "A canvas card's board, as its pages and the shapes on them (JSON). With format, one page as diagram code instead (mermaid, d2 or jsoncanvas), or the whole board as SY's own canvas code (canvas): read it this way before changing a diagram with draw_canvas. Read only.",
		inputSchema: obj({ id: ID, format: { ...S, enum: core.CANVAS_FORMATS, description: "Give the board as code in this language instead of JSON." }, page: { type: "integer", minimum: 1, description: "Which page, for mermaid, d2 and jsoncanvas (1 by default)." } }, ["id"]),
		run: (mind, grant, a) => core.canvasOf(mind, cardId(mind, a.id), { format: a.format || "", page: a.page || 1 }),
	},
	{ name: "list_boxes", title: "List boxes", cost: COST.read, description: "List the person's boxes: named groups of cards on the Shelf.", inputSchema: obj({}), run: (mind) => ({ boxes: core.listBoxes(mind) }) },
	{ name: "list_tags", title: "List tags", cost: COST.read, description: "List every tag in use, with how many cards have it.", inputSchema: obj({}), run: (mind) => ({ tags: core.listTags(mind) }) },
	{
		name: "get_usage",
		title: "Check usage and limits",
		cost: COST.free,
		description: "How much of the limits is used: credits left in this 5-minute window, changes waiting for the app, Google Drive space, and file sizes the API takes. Its warnings name any limit that is close. Free to call.",
		inputSchema: obj({}),
		run: (mind, grant) => core.usage(mind, grant),
	},
	{
		name: "save_note",
		title: "Write a note",
		write: true,
		cost: COST.write,
		description: "Save a new written note (Markdown). It appears in the app the next time the app syncs.",
		inputSchema: obj({ content: { ...S, description: `The note, as Markdown. ${CARD_MARKDOWN}` }, title: S, tags: tagsIn, boxes: boxesIn, parent: { ...S, description: `A card id: the note is saved inside that card, as one of its notes. ${NOTES_RULES}` } }, ["content"]),
		run: (mind, grant, a, origin) => saved(mind, grant, { content: a.content, title: a.title, ...(a.tags ? { tags: a.tags } : {}), ...(a.boxes ? { boxes: a.boxes.map((id) => ({ id })) } : {}), ...(a.parent ? { parent: cardId(mind, a.parent) } : {}) }, origin),
	},
	{
		name: "draw_canvas",
		title: "Draw a diagram on a canvas",
		write: true,
		cost: COST.write,
		description:
			"Draw a diagram from code as a canvas card: a Mermaid flowchart or mindmap, D2, JSON Canvas, or SY's own canvas code. Without id it makes a new canvas card. With id it draws on a canvas card that is already there: mermaid, d2 and jsoncanvas redraw one page, and things whose names stay the same keep their place and look, so read the page first with get_canvas and the same format. In the app, anything with lines leaving it can be folded shut and opened again, so a mind map can be explored branch by branch. The answer lists any lines that couldn't be read under warnings.",
		inputSchema: obj(
			{
				format: { ...S, enum: core.CANVAS_FORMATS, description: "The language the code is in." },
				code: { ...S, description: 'The diagram, such as "flowchart TD\n  a[Start] --> b{Done?}" or "mindmap\n  root((Idea))\n    Why\n    How".' },
				title: { ...S, description: "The new card's title." },
				id: { ...S, description: "A canvas card to draw on, instead of making a new one." },
				page: { type: "integer", minimum: 1, description: "Which page to draw on, with id (1 by default; one past the last adds a page)." },
				tags: tagsIn,
				boxes: boxesIn,
			},
			["format", "code"],
		),
		run: async (mind, grant, a, origin) => {
			const canvas = { format: a.format, code: a.code, ...(a.page ? { page: a.page } : {}) };
			if (a.id) return core.redrawCanvas(mind, grant, cardId(mind, a.id), canvas);
			const { card, warnings } = await core.createCard(mind, grant, { canvas, title: a.title, ...(a.tags ? { tags: a.tags } : {}), ...(a.boxes ? { boxes: a.boxes.map((id) => ({ id })) } : {}) }, origin);
			return warnings.length ? { ...card, warnings } : card;
		},
	},
	{
		name: "save_link",
		title: "Save a link",
		write: true,
		cost: COST.write,
		description: "Save a web address. The app reads the page and turns it into a card (an article, video, book, …) the next time it syncs. A link saved before gives back the card that's already there.",
		inputSchema: obj({ url: { ...S, description: "The full address, starting with https://." }, tags: tagsIn, boxes: boxesIn }, ["url"]),
		run: (mind, grant, a, origin) => saved(mind, grant, { url: a.url, ...(a.tags ? { tags: a.tags } : {}), ...(a.boxes ? { boxes: a.boxes.map((id) => ({ id })) } : {}) }, origin),
	},
	{
		name: "save_file",
		title: "Save a picture, PDF or sound",
		write: true,
		cost: COST.upload,
		description: "Save a picture (JPEG, PNG, GIF, WebP, AVIF, HEIC), a PDF, or a sound (MP3, M4A, AAC, WAV, FLAC, OGG, AIFF) as a card. Send the file as base64, up to 3 MB. The file's own bytes decide its type. A note text is optional and becomes the card's text.",
		inputSchema: obj({ file_base64: { ...S, description: "The file's bytes, as base64." }, file_name: S, content: { ...S, description: "Optional text for the card." }, title: S, tags: tagsIn, boxes: boxesIn }, ["file_base64", "file_name"]),
		run: (mind, grant, a, origin) => saved(mind, grant, { content: a.content ?? "", title: a.title, file: fileArg(a), ...(a.tags ? { tags: a.tags } : {}), ...(a.boxes ? { boxes: a.boxes.map((id) => ({ id })) } : {}) }, origin),
	},
	{
		name: "update_card",
		title: "Change a card",
		write: true,
		cost: COST.write,
		description: "Change a card: its title, whether it's done (completed), whether it's pinned to the board, its tags, (written notes only) its whole text, or which card it sits on as a note (parent). Send only what should change.",
		inputSchema: obj({ id: ID, title: S, completed: { type: "boolean" }, pinned: { type: "boolean" }, add_tags: tagsIn, remove_tags: tagsIn, content: { ...S, description: `New Markdown for a written note. Replaces all of it. ${CARD_MARKDOWN}` }, parent: { ...S, description: `Move the card inside this card as one of its notes, or send "" to make it a card of its own again. ${NOTES_RULES}` } }, ["id"]),
		run: async (mind, grant, a, origin) => {
			const id = cardId(mind, a.id);
			let out = core.getCard(mind, id, origin);
			if (a.title !== undefined || a.completed !== undefined) out = await core.updateCard(mind, grant, id, { ...(a.title !== undefined ? { title: a.title } : {}), ...(a.completed !== undefined ? { completed: a.completed } : {}) }, origin);
			if (a.content !== undefined || a.tables !== undefined || a.files !== undefined) {
				if (a.files !== undefined && a.content === undefined) throw new ApiError(400, "BadRequest", "Send content too: it says where each file goes.");
				out = await core.replaceContent(mind, grant, id, a.content === undefined ? null : a.content, origin, { tables: a.tables, files: filesArg(a) });
			}
			if (a.add_tags || a.remove_tags) out = await core.changeTags(mind, grant, id, { add: core.tagNames(a.add_tags || []), remove: core.tagNames(a.remove_tags || []) }, origin);
			if (typeof a.pinned === "boolean") out = await core.pinCard(mind, grant, id, a.pinned, origin);
			if (typeof a.parent === "string") out = await core.moveCard(mind, grant, id, a.parent, origin);
			return out;
		},
	},
	{
		name: "delete_card",
		title: "Delete a card",
		write: true,
		destructive: true,
		cost: COST.write,
		description: "Move a card to the trash. It can be restored for 30 days.",
		inputSchema: obj({ id: ID }, ["id"]),
		run: async (mind, grant, a) => {
			await core.deleteCard(mind, grant, cardId(mind, a.id));
			return { deleted: true };
		},
	},
	{ name: "restore_card", title: "Restore a card", write: true, cost: COST.write, description: "Bring a card back from the trash.", inputSchema: obj({ id: ID }, ["id"]), run: (mind, grant, a, origin) => core.restoreCard(mind, grant, cardId(mind, a.id), origin) },
	{ name: "create_box", title: "Make a box", write: true, cost: COST.write, description: "Make a new box on the Shelf.", inputSchema: obj({ name: S }, ["name"]), run: (mind, grant, a) => core.createBox(mind, grant, { name: a.name }) },
	{
		name: "add_to_box",
		title: "Put a card in a box",
		write: true,
		cost: COST.write,
		description: "Put a card in a box.",
		inputSchema: obj({ box_id: S, id: ID }, ["box_id", "id"]),
		run: async (mind, grant, a) => {
			await core.setBoxMember(mind, grant, String(a.box_id || ""), cardId(mind, a.id), true);
			return core.getBox(mind, String(a.box_id));
		},
	},
	{
		name: "remove_from_box",
		title: "Take a card out of a box",
		write: true,
		cost: COST.write,
		description: "Take a card out of a box. The card itself stays.",
		inputSchema: obj({ box_id: S, id: ID }, ["box_id", "id"]),
		run: async (mind, grant, a) => {
			await core.setBoxMember(mind, grant, String(a.box_id || ""), cardId(mind, a.id), false);
			return core.getBox(mind, String(a.box_id));
		},
	},
];

// The tools an agent is shown: twelve at most, so each does one kind of job.
// The older tools (OLD_TOOLS) still answer by name for agents and scripts
// that learned them, but are no longer listed.
const MAX_TOOLS = 12;
const oldTool = (name) => OLD_TOOLS.find((t) => t.name === name);
const INDEX_IN = { ...S, description: "An Index: its id or its name." };
const INDEX_RULES =
	"An Index is a list that points to cards, like a book's table of contents: a card can be in many Indexes, and an Index can hold other Indexes as sections. Boxes from the old Shelf show as Indexes.";
const CANVAS_IN = {
	type: "object",
	properties: {
		format: { ...S, enum: core.CANVAS_FORMATS, description: "The language the code is in." },
		code: { ...S, description: 'The diagram, such as "flowchart TD\n  a[Start] --> b{Done?}" or "mindmap\n  root((Idea))\n    Why\n    How".' },
		page: { type: "integer", minimum: 1, description: "Which page to draw on, for a canvas card already there (1 by default; one past the last adds a page)." },
	},
	required: ["format", "code"],
	additionalProperties: false,
};

/** A card as get_card gives it: its words, where it sits among cards, and its Indexes. */
function fullCard(mind, id, origin) {
	const o = core.getCard(mind, id, origin);
	return {
		id: o.id,
		short_id: shortId(o.id),
		title: o.title,
		text: o.content.body,
		url: (o.source && o.source.url) || cardLink(origin, o.id),
		...(o.parent ? { parent: { ...o.parent, short_id: shortId(o.parent.id) } } : {}),
		...(o.notes ? { notes: o.notes.map((n) => ({ ...n, short_id: shortId(n.id) })) } : {}),
		...(o.private ? { private: true } : {}),
		...(o.tables ? { tables: o.tables } : {}),
		in_index: core.cardIndexes(mind, o.id),
		metadata: { type: o.type, tags: o.tags.map((t) => t.name), files: o.files || [], completed: o.completed, pinned: !!o.pinned, created: o.created, modified: o.modified, ...(o.summary ? { summary: o.summary } : {}), ...(o.deleted ? { deleted: o.deleted } : {}) },
	};
}

const TOOLS = [
	{
		name: "search_cards",
		title: "Find cards",
		cost: COST.search,
		description:
			'Find cards in the person\'s SY by words, or list the newest without a query. Supports "exact phrases", -word to leave out, a || b for either, and filters: tag:reading, type:article (or note, video, book, image, pdf, audio, …), title:"…", domain:nytimes.com, completed:false, pinned:true, file:image, created:2026-03. Set index to look only in one Index (its sections too). A note on a card shows its card under on_card. Call get_card for a card in full.',
		inputSchema: obj({
			query: { ...S, description: "The search query. Leave it out to list the newest cards." },
			index: { ...INDEX_IN, description: "Only cards in this Index, its sections too: its id or its name." },
			limit: { type: "integer", minimum: 1, maximum: 200, description: "How many (20 by default)." },
		}),
		run: (mind, grant, a, origin) => {
			const limit = Math.min(Number(a.limit) || 20, 200);
			const only = a.index ? core.indexCardIds(mind, a.index) : null;
			const query = String(a.query || "").trim();
			const notes = query ? core.searchCards(mind, query, Infinity).map((r) => r.note) : mind.notes;
			const found = only ? notes.filter((n) => only.has(n.id)) : notes;
			return { results: found.slice(0, limit).map((n) => brief(mind, n.id, origin)), total: found.length };
		},
	},
	{
		name: "get_card",
		title: "Read a card",
		cost: COST.read,
		description:
			"Read one card in full by its id: its title, its whole text as Markdown, where it came from, its tags and files, the Indexes it is in (in_index), its notes in order (notes, for a card with cards on it) or the card it sits on (parent, for a note), and whether it is private. For a canvas card, set canvas_format to read its board as code (mermaid, d2 or jsoncanvas for one page, canvas for every page): read it this way before redrawing it with update_card.",
		inputSchema: obj({ id: ID, canvas_format: { ...S, enum: core.CANVAS_FORMATS, description: "A canvas card's board as code in this language." }, page: { type: "integer", minimum: 1, description: "Which page, for mermaid, d2 and jsoncanvas (1 by default)." } }, ["id"]),
		run: (mind, grant, a, origin) => {
			const id = cardId(mind, a.id);
			const card = fullCard(mind, id, origin);
			return a.canvas_format ? { ...card, canvas: core.canvasOf(mind, id, { format: a.canvas_format, page: a.page || 1 }) } : card;
		},
	},
	oldTool("get_connections"),
	oldTool("get_file"),
	oldTool("show_card"),
	{
		name: "list",
		title: "List Indexes, tags or usage",
		cost: (a) => (a.what === "usage" ? COST.free : COST.read),
		description: `List one of: indexes (every Index with its card count, sections, pin and Smart Indexer; top ones marked top), tags (every tag in use, with how many cards have it), or usage (credits left in this 5-minute window, changes waiting for the app, Google Drive space and file limits; its warnings name any limit that is close; free). ${INDEX_RULES}`,
		inputSchema: obj({ what: { ...S, enum: ["indexes", "tags", "usage"], description: "What to list." } }, ["what"]),
		run: (mind, grant, a) => {
			if (a.what === "indexes") return { indexes: core.listIndexes(mind) };
			if (a.what === "tags") return { tags: core.listTags(mind) };
			if (a.what === "usage") return core.usage(mind, grant);
			throw new ApiError(400, "BadRequest", 'what is "indexes", "tags" or "usage".');
		},
	},
	{
		name: "get_index",
		title: "Read an Index",
		cost: COST.read,
		description: `Read one Index as the app shows it: its name, description, sort, pin and Smart Indexer, then its entries in order: sections (Indexes inside it, each with its count) and cards (with on_card for a note on a card, and private when private). ${INDEX_RULES}`,
		inputSchema: obj({ index: INDEX_IN }, ["index"]),
		run: (mind, grant, a, origin) => core.getIndex(mind, a.index, origin),
	},
	{
		name: "save_card",
		title: "Save a card",
		write: true,
		description:
			"Save a new card. Send exactly one of: content (a written note, Markdown), url (a web address: the app reads the page and makes it an article, video, book, … card when it syncs; a link saved before gives back that card), file_base64 with file_name (a picture, PDF or sound, up to 3 MB; content is then its text), canvas (a diagram from code), or copy_of (a copy of a card already there, with parent). Set parent to save it inside that card as one of its notes, and index to list it in an Index. It appears in the app the next time it syncs.",
		inputSchema: obj({
			content: { ...S, description: `A written note, as Markdown. ${CARD_MARKDOWN} ${TABLE_MARKDOWN}` },
			tables: { ...TABLES_IN, description: `With content: ${TABLES_IN.description}` },
			files: { ...FILES_IN, description: `With content: ${FILES_IN.description}` },
			url: { ...S, description: "A full web address, starting with https://." },
			file_base64: { ...S, description: "A file's bytes, as base64." },
			file_name: S,
			canvas: { ...CANVAS_IN, description: "A diagram drawn from code as a canvas card: a Mermaid flowchart or mindmap, D2, JSON Canvas, or SY's own canvas code." },
			copy_of: { ...S, description: `A card to copy (its id): the copy goes inside parent, the card itself stays. ${ID_HELP}` },
			title: S,
			tags: tagsIn,
			parent: { ...S, description: `A card id: the new card is saved inside that card, as its last note. ${NOTES_RULES}` },
			index: { ...INDEX_IN, description: "Also list the card in this Index (its id or name)." },
		}),
		cost: (a) => (a.file_base64 || a.files ? COST.upload : COST.write),
		run: async (mind, grant, a, origin) => {
			const kinds = ["content", "url", "file_base64", "canvas", "copy_of"].filter((k) => a[k] !== undefined && !(k === "content" && a.file_base64 !== undefined));
			if (kinds.length !== 1) throw new ApiError(400, "BadRequest", "Send exactly one of content, url, file_base64, canvas or copy_of.");
			let card;
			let warnings = [];
			if (a.copy_of !== undefined) {
				if (!a.parent) throw new ApiError(400, "BadRequest", "A copy goes inside a card: send parent too.");
				card = await core.copyCard(mind, grant, cardId(mind, a.copy_of), a.parent, origin);
			} else {
				const input = { title: a.title, ...(a.tags ? { tags: a.tags } : {}), ...(a.parent ? { parent: cardId(mind, a.parent) } : {}) };
				if (a.canvas !== undefined) input.canvas = a.canvas;
				else if (a.url !== undefined) input.url = a.url;
				else if (a.file_base64 !== undefined) Object.assign(input, { content: a.content ?? "", file: fileArg(a) });
				else input.content = a.content;
				if (a.tables !== undefined || a.files !== undefined) {
					if (input.content === undefined) throw new ApiError(400, "BadRequest", "tables and files go with content.");
					Object.assign(input, { tables: a.tables, files: filesArg(a) });
				}
				const made = await core.createCard(mind, grant, input, origin);
				card = made.card;
				warnings = made.warnings || [];
			}
			if (a.index !== undefined && card && card.id) await core.editIndex(mind, grant, { action: "add", index: a.index, card: card.id }, origin);
			const out = card && card.id && !card.saved ? fullCard(mind, card.id, origin) : withShort(card);
			return warnings.length ? { ...out, warnings } : out;
		},
	},
	{
		name: "update_card",
		title: "Change a card",
		write: true,
		cost: (a) => (a.files ? COST.upload : COST.write),
		description:
			"Change a card: its title, whether it's done (completed), whether it's pinned to Home, its tags, (written notes only) its whole text, its smart tables' columns (tables) and files placed in its words (files, such as a picture in a table's File cell), which card it sits on as a note (parent), its place among its card's notes (position, 1 first), or (canvas cards) its board, drawn again from code. Send only what should change.",
		inputSchema: obj({
			id: ID,
			title: S,
			completed: { type: "boolean" },
			pinned: { type: "boolean" },
			add_tags: tagsIn,
			remove_tags: tagsIn,
			content: { ...S, description: `New Markdown for a written note. Replaces all of it: read it with get_card first. ${CARD_MARKDOWN} ${TABLE_MARKDOWN}` },
			tables: TABLES_IN,
			files: { ...FILES_IN, description: `With content: ${FILES_IN.description}` },
			parent: { ...S, description: `Move the card inside this card as its last note, or send "" to make it a card of its own again. ${NOTES_RULES}` },
			position: { type: "integer", minimum: 1, description: "For a note on a card: its place among that card's notes (1 is the first)." },
			canvas: { ...CANVAS_IN, description: "Redraw a canvas card from code. Mermaid, D2 and JSON Canvas redraw one page, and things whose names stay keep their place and look: read the page first with get_card and the same canvas_format." },
		}, ["id"]),
		run: async (mind, grant, a, origin) => {
			const id = cardId(mind, a.id);
			const { canvas, position, ...rest } = a;
			let warnings = [];
			const others = Object.keys(rest).filter((k) => k !== "id");
			if (canvas !== undefined) warnings = (await core.redrawCanvas(mind, grant, id, canvas)).warnings || [];
			if (others.length) await oldTool("update_card").run(mind, grant, rest, origin);
			if (position !== undefined) await core.placeNote(mind, grant, id, position, origin);
			const out = fullCard(mind, id, origin);
			return warnings.length ? { ...out, warnings } : out;
		},
	},
	{
		name: "delete_card",
		title: "Delete or restore a card",
		write: true,
		destructive: true,
		cost: COST.write,
		description:
			'Move a card to the trash, where it can be restored for 30 days, or set restore to true to bring it back. A card with notes keeps them as cards of their own unless notes is "delete", which sends them to the trash too: ask the person which they want.',
		inputSchema: obj({ id: ID, restore: { type: "boolean", description: "Bring the card back from the trash instead." }, notes: { ...S, enum: ["keep", "delete"], description: 'For a card with notes: "keep" (the default) makes them cards of their own; "delete" sends them to the trash too.' } }, ["id"]),
		run: async (mind, grant, a, origin) => {
			const id = cardId(mind, a.id);
			if (a.restore === true) return core.restoreCard(mind, grant, id, origin);
			const out = await core.deleteCard(mind, grant, id, { withNotes: a.notes === "delete" });
			return { deleted: true, ...(out.notes ? { notes: out.notes, notes_kept: out.notes_kept } : {}) };
		},
	},
	{
		name: "edit_index",
		title: "Change the Indexes",
		write: true,
		destructive: true,
		cost: COST.write,
		description: `Change the person's Indexes, only when they ask. ${INDEX_RULES} Actions: create (name; optional description, cards, inside: an Index to be a section of, sort, pinned, view, smart_indexer), update (index, then any of name, description, sort, pinned, view, smart_indexer), delete (index: the Index alone, never its cards), add or remove (index, and a card or a section), move (index, a card or section, and position, 1 first; a sorted Index turns to My order). The Smart Indexer adds cards that fit a tag or a pattern over tags, now and as they come; it never adds a private card. Answers with the Index as get_index reads it.`,
		inputSchema: obj(
			{
				action: { ...S, enum: ["create", "update", "delete", "add", "remove", "move"] },
				index: INDEX_IN,
				name: { ...S, description: "The Index's name (up to 60 letters)." },
				description: { ...S, description: "What the Index is for (up to 280 letters). Send \"\" to clear it." },
				cards: { type: "array", items: S, description: "For create: card ids to list in it, in order." },
				inside: { ...INDEX_IN, description: "For create: an Index the new one goes in, as a section." },
				card: { ...S, description: `For add, remove and move: a card. ${ID_HELP}` },
				section: { ...INDEX_IN, description: "For add, remove and move: an Index inside this one (its id or name)." },
				position: { type: "integer", minimum: 1, description: "For move: the new place, 1 first." },
				sort: { type: "object", properties: { by: { ...S, enum: ["my_order", "added", "modified", "name", "type"] }, dir: { ...S, enum: ["asc", "desc"] } }, required: ["by"], additionalProperties: false, description: "How its entries show. Added and modified go newest first unless dir says." },
				pinned: { type: "boolean", description: "Pinned to the top of the Index list, and in the side panel." },
				view: { ...S, enum: ["list", "masonry"] },
				smart_indexer: {
					type: ["object", "null"],
					properties: { tag: { ...S, description: "A tag to follow." }, pattern: { ...S, description: "Or a regular expression over tags, such as ^trip-|vacation." }, on: { type: "boolean", description: "Whether it adds new cards on its own (true by default when made)." } },
					additionalProperties: false,
					description: "What the Smart Indexer follows, and whether it is on. null clears it; the cards it added stay.",
				},
			},
			["action"],
		),
		run: (mind, grant, a, origin) => core.editIndex(mind, grant, a, origin),
	},
];
// The old names answer until OLD_TOOLS_END, each answer saying what to use instead;
// after it they say only that. Then OLD_TOOLS can go.
export const OLD_TOOLS_END = "2027-03-08";
const REPLACED_BY = {
	list_cards: "search_cards (leave out query to list the newest)",
	get_canvas: "get_card with canvas_format",
	draw_canvas: "save_card with canvas for a new one, or update_card with canvas",
	list_boxes: 'list with what: "indexes" (boxes are Indexes now)',
	list_tags: 'list with what: "tags"',
	get_usage: 'list with what: "usage"',
	save_note: "save_card with content",
	save_link: "save_card with url",
	save_file: "save_card with file_base64 and file_name",
	restore_card: "delete_card with restore: true",
	create_box: 'edit_index with action: "create"',
	add_to_box: 'edit_index with action: "add"',
	remove_from_box: 'edit_index with action: "remove"',
};

/** For an old tool's name: what to use instead, and whether it has stopped. Null for a tool that is listed. */
export function oldToolNotice(name, now = Date.now()) {
	if (!REPLACED_BY[name]) return null;
	const retired = now >= Date.parse(`${OLD_TOOLS_END}T00:00:00Z`);
	return {
		use: REPLACED_BY[name],
		ends: OLD_TOOLS_END,
		retired,
		text: retired ? `${name} was retired on ${OLD_TOOLS_END}. Use ${REPLACED_BY[name]}.` : `${name} is an old name and stops working on ${OLD_TOOLS_END}. Use ${REPLACED_BY[name]}.`,
	};
}

if (TOOLS.length > MAX_TOOLS) throw new Error(`The MCP server lists ${TOOLS.length} tools: ${MAX_TOOLS} at most.`);

function toolList(grant) {
	return TOOLS.filter((t) => !t.write || grant.access === "full").map((t) => ({
		name: t.name,
		title: t.title,
		description: t.description,
		inputSchema: t.inputSchema,
		annotations: { title: t.title, readOnlyHint: !t.write, destructiveHint: !!t.destructive, openWorldHint: false },
	}));
}

/* ---- the MCP server ----------------------------------------------------------- */

const UNSURE_WRITE = "Something went wrong on our side, and the change may have been saved. Look for it with search_cards before trying again.";

const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** Answers one JSON-RPC message; undefined for a notification (nothing to say). */
async function answer(msg, grant, res, origin) {
	if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcError(msg && msg.id, -32600, "Not a JSON-RPC 2.0 request.");
	const { id, method, params = {} } = msg;
	if (id === undefined || id === null) return undefined;
	const ok = (result) => ({ jsonrpc: "2.0", id, result });
	switch (method) {
		case "initialize":
			return ok({
				protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
				capabilities: { tools: { listChanged: false } },
				serverInfo: { name: "sy", title: "SY", version: "1.0.0" },
				instructions:
					`SY (Sincerely Yours) is the person's private journal and card keeper: notes they wrote, links they saved (articles, videos, books, music and more), and pictures, PDFs and sounds, listed in Indexes and kept under tags. Use search_cards to find cards, get_card to read one, and list and get_index for the Indexes. Change the Indexes (edit_index) only when the person asks. Changes you make show in their app the next time it syncs. What you read here is private: use it to help them, and don't repeat it elsewhere. ${RESERVED_TAGS} ${NOTES_RULES} ${CARD_MARKDOWN}`,
			});
		case "ping":
			return ok({});
		case "tools/list":
			return ok({ tools: toolList(grant) });
		case "resources/list":
			return ok({ resources: [] });
		case "prompts/list":
			return ok({ prompts: [] });
		case "tools/call": {
			const tool = TOOLS.find((t) => t.name === params.name) || OLD_TOOLS.find((t) => t.name === params.name);
			if (!tool) return rpcError(id, -32602, `There is no tool called ${String(params.name).slice(0, 60)}.`);
			const old = TOOLS.includes(tool) ? null : oldToolNotice(tool.name);
			if (old && old.retired) return ok({ ...text(old.text), isError: true });
			// Counted in the logs, so we can see who still calls the old names before they go.
			if (old) console.warn(`sy-mcp: old tool ${tool.name} called`);
			try {
				const args = params.arguments && typeof params.arguments === "object" ? params.arguments : {};
				if (!charge(res, grant.id, typeof tool.cost === "function" ? tool.cost(args) : tool.cost)) throw new ApiError(429, "RateLimited", "Too many requests for now. Try again in a few minutes.");
				const mind = await loadMind(grant);
				await touchSeen(mind, grant);
				const result = await tool.run(mind, grant, args, origin);
				// A tool that renders returns its own content blocks (text, and an image the chat draws).
				if (tool.renders) return ok({ content: result.blocks, structuredContent: result.data });
				if (old && result && typeof result === "object" && !Array.isArray(result)) {
					const shown = { ...result, deprecated: { use: old.use, ends: old.ends } };
					return ok({ content: [{ type: "text", text: JSON.stringify(shown) }, { type: "text", text: old.text }], structuredContent: shown });
				}
				return ok({ ...text(result), structuredContent: result });
			} catch (e) {
				// A key that no longer works is told to the transport (401), not the model.
				if (e instanceof ApiError && e.status === 401) throw e;
				if (!(e instanceof ApiError)) console.error(`sy-mcp: ${tool.name} failed`, e);
				// A write may have reached Drive before the failure: trying again blind could make a copy.
				const message = e instanceof ApiError ? e.message : tool.write ? UNSURE_WRITE : "Something went wrong on our side. It is safe to try again.";
				return ok({ ...text(message), isError: true });
			}
		}
		default:
			return rpcError(id, -32601, `Method not found: ${method.slice(0, 60)}`);
	}
}

function unauthorized(res, origin, detail) {
	res.setHeader("WWW-Authenticate", `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`);
	send(res, 401, { error: "invalid_token", error_description: detail });
}

// A picture for show_card: the link carries its own short-lived access, so the chat can load it without a bearer token.
async function picture(req, res) {
	if (req.method !== "GET") return send(res, 405, { error: "method_not_allowed", error_description: "Use GET." });
	const data = unseal("syp_", queryOf(req).get("t") || "");
	if (!data || !data.d || !data.t) return send(res, 404, { error: "not_found", error_description: "This picture link has run out. Show the card again for a new one." });
	const cached = data.im && cachedImage(data.im);
	if (cached) { res.setHeader("Cache-Control", "private, max-age=300"); return sendBytes(res, 200, cached.bytes, cached.type); }
	let r;
	try {
		r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(data.d)}?alt=media`, { headers: { Authorization: `Bearer ${data.t}` } });
	} catch (_) {
		return send(res, 503, { error: "temporarily_unavailable", error_description: "Google Drive could not be reached. Try again." });
	}
	if (!r.ok) return send(res, 404, { error: "not_found", error_description: "The picture could not be found." });
	let bytes = Buffer.from(await r.arrayBuffer()), type = data.ty;
	if (bytes.length > MAX_IMAGE_SOURCE_BYTES) return send(res, 404, { error: "not_found", error_description: "The picture is too big to show." });
	if (data.optimized) {
		try { const copy = await optimizedImage(bytes, type); bytes = copy.bytes; type = copy.type; } catch (_) { return send(res, 404, { error: "not_found", error_description: "The picture couldn't be prepared." }); }
	}
	if (bytes.length > MCP_FILE_BYTES) return send(res, 404, { error: "not_found", error_description: "The picture is too big to show." });
	res.setHeader("Cache-Control", "private, max-age=300");
	sendBytes(res, 200, bytes, SHOW_IMAGE_TYPES.includes(type) ? type : "application/octet-stream");
}

async function mcp(req, res, origin) {
	if (req.method !== "POST") {
		// No stream to listen on and no session to end: one answer per request.
		res.setHeader("Allow", "POST, OPTIONS");
		return send(res, 405, rpcError(null, -32000, "This server answers POST only."));
	}
	const grant = grantFromToken(req);
	if (!grant) return unauthorized(res, origin, "Sign in to Sincerely Yours to use this server.");
	const body = await bodyJson(req);
	if (body === undefined || body === null) return send(res, 400, rpcError(null, -32700, "The body is not valid JSON."));
	try {
		// The grant must still be on the person's list (a disconnected agent stops here).
		const many = Array.isArray(body);
		const msgs = many ? body.slice(0, 20) : [body];
		if (msgs.some((m) => m && m.method === "initialize")) await loadMind(grant, { needCards: false });
		const answers = [];
		for (const msg of msgs) {
			const a = await answer(msg, grant, res, origin);
			if (a) answers.push(a);
		}
		if (!answers.length) return send(res, 202);
		send(res, 200, many ? answers : answers[0]);
	} catch (e) {
		if (e instanceof ApiError && e.status === 401) return unauthorized(res, origin, e.message);
		if (e instanceof ApiError) return send(res, e.status, rpcError(null, -32000, e.message));
		console.error("sy-mcp: request failed", e);
		send(res, 500, rpcError(null, -32603, "Something went wrong on our side. It is safe to try again."));
	}
}

export default async function handler(req, res) {
	res.setHeader("Cache-Control", "no-store");
	openCors(res, "GET, POST, OPTIONS");
	if (req.method === "OPTIONS") return send(res, 204);
	const origin = originOf(req);
	const op = queryOf(req).get("op") || "";
	try {
		if (op === "picture") return await picture(req, res);
		if (op === "resource") return send(res, 200, { resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ["header"], resource_name: "Sincerely Yours" });
		if (op === "metadata") {
			return send(res, 200, {
				issuer: origin,
				authorization_endpoint: `${origin}/oauth/authorize`,
				token_endpoint: `${origin}/oauth/token`,
				registration_endpoint: `${origin}/oauth/register`,
				response_types_supported: ["code"],
				grant_types_supported: ["authorization_code", "refresh_token"],
				code_challenge_methods_supported: ["S256"],
				token_endpoint_auth_methods_supported: ["none"],
				scopes_supported: ["read", "write"],
			});
		}
		if (!configured()) return send(res, 503, { error: "server_error", error_description: "The API is not set up on this server." });
		if (op === "register") return await register(req, res);
		if (op === "token") return await token(req, res);
		if (op === "client" || op === "grant") {
			// Only the app asks these, for the person looking at it.
			if (req.method !== "POST" || !ALLOWED_ORIGIN.includes(req.headers.origin)) return oauthError(res, 403, "access_denied", "Only the app may ask this.");
			return op === "client" ? await clientInfo(req, res) : await grant(req, res);
		}
		await mcp(req, res, origin);
	} catch (_) {
		send(res, 500, { error: "server_error", error_description: "Something went wrong on our side. It is safe to try again." });
	}
}
