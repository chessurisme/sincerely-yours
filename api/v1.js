// Vercel serverless function: the SY API (Sincerely Yours' Extensions API).
//
//   https://<the app>/api/v1/cards, /boxes, /tags, /search, /usage, /sessions/current
//
// (vercel.json sends /api/v1/<path> here as ?path=<path>.) The reference is
// docs/api.md, shown at /api. A request is signed with an access key made on
// the app's Extensions page; the key carries what the server needs to read
// that person's own Google Drive backup (api/_api-auth.js), so the server
// keeps nothing of anyone's.
//
// One route is the app's own: POST /api/v1/keys makes a key. Only the app
// may call it (its Origin), with the Google token the person's device holds.
import { ALLOWED_ORIGIN } from "./_origin.js";
import { configured, grantFromJwt, makeKey } from "./_api-auth.js";
import * as core from "./_api-core.js";
import { COST } from "./_api-core.js";
import { ApiError, loadMind, touchSeen } from "./_api-drive.js";
import { boundaryOf, parseMultipart } from "./_api-files.js";
import { bodyBuffer, bodyJson, bodyText, charge, openCors, originOf, problem, queryOf, send, sendBytes } from "./_api-http.js";

// Reading a large backup the first time takes a while.
export const config = { maxDuration: 60 };

async function jsonBody(req) {
	const body = await bodyJson(req);
	if (body === undefined) throw new ApiError(400, "BadRequest", "The body is not valid JSON.");
	return body;
}

async function markdownBody(req) {
	const type = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
	if (type !== "text/markdown" && type !== "text/plain") throw new ApiError(415, "UnsupportedMediaType", "Content-Type must be text/markdown.");
	return bodyText(req);
}

const isMultipart = (req) => /multipart\/form-data/i.test(String(req.headers["content-type"] || ""));

/** A form upload's fields and file: { fields, file: { bytes, name, type } | null }. */
async function formBody(req) {
	const form = parseMultipart(await bodyBuffer(req), boundaryOf(req.headers["content-type"]));
	if (!form) throw new ApiError(400, "BadRequest", "The form could not be read. Send multipart/form-data with a file part named file.");
	const part = form.files.file || null;
	return { fields: form.fields, file: part ? { bytes: part.data, name: part.filename, type: part.type } : null };
}

/** A JSON list sent inside a form, as its text: [] when it's missing. */
function formList(text, name) {
	if (text === undefined || text === "") return [];
	try {
		const list = JSON.parse(text);
		if (!Array.isArray(list)) throw new Error();
		return list;
	} catch (_) {
		throw new ApiError(400, "BadRequest", `${name} must be a JSON list.`);
	}
}

// The app asking for a new key for the person signed in on that device.
async function makeKeyForApp(req, res) {
	if (req.method !== "POST") return problem(res, 405, "MethodNotAllowed", "Use POST.");
	if (!ALLOWED_ORIGIN.includes(req.headers.origin)) return problem(res, 403, "Forbidden", "Keys are made on the app's Extensions page.");
	const body = (await bodyJson(req)) || {};
	if (typeof body.refresh_token !== "string" || !body.refresh_token) return problem(res, 400, "BadRequest", "Sign in with Google first.");
	const key = makeKey(body.refresh_token, body.access);
	send(res, 201, { id: key.id, kid: key.kid, secret: key.secret, access: body.access === "full" ? "full" : "read" });
}

/** The cost of a request, before it's read: uploads cost more than other writes. */
function costOf(req, parts, query) {
	const method = req.method;
	if (method === "GET" && parts[0] === "usage") return COST.free;
	if (parts[0] === "search" || (parts[0] === "cards" && parts.length === 1 && method === "GET" && query.get("q")) || (parts[2] === "connections")) return COST.search;
	if (method === "POST" && parts[0] === "cards" && parts.length === 1 && isMultipart(req)) return COST.upload;
	if (method === "POST" && parts[0] === "cards" && parts[2] === "files") return COST.upload;
	return method === "GET" ? COST.read : COST.write;
}

/** Answers one API request for `grant`. Throws ApiError. */
async function route(req, res, grant, method, parts, query, origin) {
	const [root, a, b, c] = parts;
	const cost = costOf(req, parts, query);
	if (!charge(res, grant.id, cost)) throw new ApiError(429, "RateLimited", "Out of credits for now. The RateLimit header says when they come back.");
	const mind = await loadMind(grant);
	await touchSeen(mind, grant);
	const is = (m, ...shape) => method === m && shape.length === parts.length && shape.every((s, i) => s === "*" || s === parts[i]);

	if (is("GET", "usage")) return send(res, 200, await core.usage(mind, grant));
	if (is("GET", "sessions", "current")) return send(res, 200, core.session(mind, grant));
	if (is("GET", "tags")) return list(req, res, core.listTags(mind));
	if (is("GET", "search")) {
		const q = query.get("q") || "";
		if (!q.trim()) throw new ApiError(400, "BadRequest", "q is required.");
		const limit = clamp(query.get("limit"), 100, 2500);
		return send(res, 200, { matches: core.searchCards(mind, q, limit).map((r) => ({ id: r.note.id, score: r.score })) });
	}

	if (root === "cards") {
		if (is("GET", "cards")) {
			const q = query.get("q") || "";
			const limit = wantsLines(req) ? Infinity : clamp(query.get("limit"), 1000, q ? 1000 : 10000);
			const content = (query.get("include") || "").split(",").includes("content");
			return list(req, res, core.listCards(mind, { q, ids: query.getAll("id"), boxId: query.get("boxId") || "", limit, content, origin }));
		}
		if (is("POST", "cards")) {
			if (isMultipart(req)) {
				const { fields, file } = await formBody(req);
				const { card, created } = await core.createCard(mind, grant, { content: fields.content ?? "", title: fields.title, tags: formList(fields.tags, "tags"), boxes: formList(fields.boxes, "boxes"), file }, origin);
				return send(res, created ? 201 : 200, card);
			}
			const { card, created, warnings } = await core.createCard(mind, grant, await jsonBody(req), origin);
			// A canvas drawn from code says which lines it couldn't read.
			return send(res, created ? 201 : 200, warnings && warnings.length ? { ...card, warnings } : card);
		}
		if (is("GET", "cards", "*")) return send(res, 200, core.getCard(mind, a, origin));
		if (is("PATCH", "cards", "*")) return send(res, 200, await core.updateCard(mind, grant, a, await jsonBody(req), origin));
		if (is("DELETE", "cards", "*")) {
			await core.deleteCard(mind, grant, a);
			return send(res, 204);
		}
		if (is("POST", "cards", "*", "restore")) return send(res, 200, await core.restoreCard(mind, grant, a, origin));
		if (is("GET", "cards", "*", "content")) {
			const accept = String(req.headers.accept || "");
			if (accept && !/text\/markdown|text\/\*|\*\/\*/.test(accept)) throw new ApiError(406, "NotAcceptable", "Content is given as text/markdown.");
			const card = core.getCard(mind, a);
			return send(res, 200, card.content.body, "text/markdown");
		}
		if (is("PUT", "cards", "*", "content")) return send(res, 200, await core.replaceContent(mind, grant, a, await markdownBody(req), origin));
		if (b === "tags" && parts.length === 3 && (method === "POST" || method === "DELETE")) {
			const names = core.tagNames(await jsonBody(req));
			return send(res, 200, await core.changeTags(mind, grant, a, method === "POST" ? { add: names } : { remove: names }, origin));
		}
		if (is("POST", "cards", "*", "boxes")) {
			const boxes = await jsonBody(req);
			if (!Array.isArray(boxes)) throw new ApiError(400, "BadRequest", 'Send an array of boxes, like [{ "id": "…" }].');
			for (const s of boxes) await core.setBoxMember(mind, grant, s && s.id, a, true);
			return send(res, 200, core.getCard(mind, a, origin));
		}
		if (is("POST", "cards", "*", "pin")) return send(res, 200, await core.pinCard(mind, grant, a, true, origin));
		if (is("DELETE", "cards", "*", "pin")) return send(res, 200, await core.pinCard(mind, grant, a, false, origin));
		if (is("POST", "cards", "*", "files")) {
			const { file } = await formBody(req);
			return send(res, 201, await core.addFile(mind, grant, a, file, origin));
		}
		if (is("GET", "cards", "*", "files", "*")) {
			const { meta, bytes } = await core.cardFile(mind, a, c, { optimized: ["1", "true"].includes(query.get("optimized")) });
			if (meta.original_size) { res.setHeader("X-Original-Size", String(meta.original_size)); res.setHeader("X-Image-Optimized", String(meta.optimized)); }
			return sendBytes(res, 200, bytes, meta.type, meta.name);
		}
		if (is("GET", "cards", "*", "connections")) {
			const images = query.get("images") === "1" || query.get("images") === "true";
			return send(res, 200, core.cardConnections(mind, a, { images, limit: clamp(query.get("limit"), 24, 100) }));
		}
		if (is("GET", "cards", "*", "canvas")) return send(res, 200, core.canvasOf(mind, a, { format: query.get("format") || "", page: query.get("page") || 1 }));
		if (is("PUT", "cards", "*", "canvas")) return send(res, 200, await core.redrawCanvas(mind, grant, a, await jsonBody(req)));
	}

	if (root === "boxes") {
		if (is("GET", "boxes")) return list(req, res, core.listBoxes(mind));
		if (is("POST", "boxes")) return send(res, 201, await core.createBox(mind, grant, await jsonBody(req)));
		if (is("GET", "boxes", "*")) return send(res, 200, core.getBox(mind, a));
		if (b === "cards" && parts.length === 4 && (method === "PUT" || method === "DELETE")) {
			await core.setBoxMember(mind, grant, a, c, method === "PUT");
			return send(res, 204);
		}
	}

	throw new ApiError(404, "NotFound", `There is no ${method} /${parts.join("/")} in this API.`);
}

function clamp(value, fallback, max) {
	const n = Number.parseInt(value, 10);
	return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback;
}

const wantsLines = (req) => /application\/jsonl/i.test(String(req.headers.accept || ""));

// A list: one JSON array, or a line of JSON for each when the caller asks for jsonl.
function list(req, res, items) {
	if (wantsLines(req)) return send(res, 200, items.map((i) => JSON.stringify(i)).join("\n") + (items.length ? "\n" : ""), "application/jsonl");
	send(res, 200, items);
}

export default async function handler(req, res) {
	res.setHeader("Cache-Control", "no-store");
	openCors(res);
	if (req.method === "OPTIONS") return send(res, 204);
	try {
		const query = queryOf(req);
		// vercel.json passes the rest of the address as ?path=; without that rewrite it's still in the address.
		const raw = query.get("path") ?? new URL(req.url || "/", "http://x").pathname.replace(/^\/api\/v1\/?/, "");
		const path = raw.replace(/^\/+|\/+$/g, "");
		const parts = path ? path.split("/").map(decodeURIComponent) : [];
		const method = String(req.method || "GET").toUpperCase();
		if (!configured()) return problem(res, 503, "Unavailable", "The API is not set up on this server.");
		if (parts.length === 1 && parts[0] === "keys") return await makeKeyForApp(req, res);
		if (!parts.length) return send(res, 200, { name: "SY API", version: 1, docs: "/api" });
		if (!String(req.headers["user-agent"] || "").trim()) return problem(res, 400, "BadRequest", "Send a User-Agent header naming your app.");
		const grant = grantFromJwt(req, method, [`/api/v1/${path}`, `/${path}`]);
		if (!grant) return problem(res, 401, "Unauthorized", "The token is missing, has run out, or is not signed for this method and path.");
		await route(req, res, grant, method, parts, query, originOf(req));
	} catch (e) {
		if (e instanceof ApiError) return problem(res, e.status, e.type, e.message);
		if (e instanceof URIError) return problem(res, 400, "BadRequest", "The address is not valid.");
		// Never the error itself in the answer: it could name a file or a token. The log is ours alone.
		console.error("sy-api: request failed", e);
		// A write may have reached Drive before the failure: trying again blind could make a copy.
		const write = !["GET", "HEAD"].includes(String(req.method || "GET").toUpperCase());
		problem(res, 500, "InternalServerError", write ? "Something went wrong on our side, and the change may have been saved. Check before trying again." : "Something went wrong on our side. It is safe to try again.");
	}
}
