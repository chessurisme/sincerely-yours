// Vercel serverless function: the Sincerely Yours Extensions API.
//
//   https://<the app>/api/v1/objects, /spaces, /tags, /search, /sessions/current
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
import { ApiError, loadMind, touchSeen } from "./_api-drive.js";
import { bodyJson, bodyText, charge, openCors, problem, queryOf, send } from "./_api-http.js";

// Reading a large backup the first time takes a while.
export const config = { maxDuration: 60 };

const COST = { read: 1, search: 3, write: 5 };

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

// The app asking for a new key for the person signed in on that device.
async function makeKeyForApp(req, res) {
	if (req.method !== "POST") return problem(res, 405, "MethodNotAllowed", "Use POST.");
	if (!ALLOWED_ORIGIN.includes(req.headers.origin)) return problem(res, 403, "Forbidden", "Keys are made on the app's Extensions page.");
	const body = (await bodyJson(req)) || {};
	if (typeof body.refresh_token !== "string" || !body.refresh_token) return problem(res, 400, "BadRequest", "Sign in with Google first.");
	const key = makeKey(body.refresh_token, body.access);
	send(res, 201, { id: key.id, kid: key.kid, secret: key.secret, access: body.access === "full" ? "full" : "read" });
}

/** Answers one API request for `grant`. Throws ApiError. */
async function route(req, res, grant, method, parts, query) {
	const [root, a, b, c] = parts;
	const write = method !== "GET";
	const cost = root === "search" || (root === "objects" && !a && query.get("q")) ? COST.search : write ? COST.write : COST.read;
	if (!charge(res, grant.id, cost)) throw new ApiError(429, "RateLimited", "Out of credits for now. The RateLimit header says when they come back.");
	const mind = await loadMind(grant);
	await touchSeen(mind, grant);
	const is = (m, ...shape) => method === m && shape.length === parts.length && shape.every((s, i) => s === "*" || s === parts[i]);

	if (is("GET", "sessions", "current")) return send(res, 200, core.session(mind, grant));
	if (is("GET", "tags")) return list(req, res, core.listTags(mind));
	if (is("GET", "search")) {
		const q = query.get("q") || "";
		if (!q.trim()) throw new ApiError(400, "BadRequest", "q is required.");
		const limit = clamp(query.get("limit"), 100, 2500);
		return send(res, 200, { matches: core.searchObjects(mind, q, limit).map((r) => ({ id: r.note.id, score: r.score })) });
	}

	if (root === "objects") {
		if (is("GET", "objects")) {
			const q = query.get("q") || "";
			const stream = wantsLines(req);
			const limit = stream ? Infinity : clamp(query.get("limit"), 1000, q ? 1000 : 10000);
			const content = (query.get("include") || "").split(",").includes("content");
			return list(req, res, core.listObjects(mind, { q, ids: query.getAll("id"), spaceId: query.get("spaceId") || "", limit, content }));
		}
		if (is("POST", "objects")) {
			const { object, created } = await core.createObject(mind, grant, await jsonBody(req));
			return send(res, created ? 201 : 200, object);
		}
		if (is("GET", "objects", "*")) return send(res, 200, core.getObject(mind, a));
		if (is("PATCH", "objects", "*")) return send(res, 200, await core.updateObject(mind, grant, a, await jsonBody(req)));
		if (is("DELETE", "objects", "*")) {
			await core.deleteObject(mind, grant, a);
			return send(res, 204);
		}
		if (is("POST", "objects", "*", "restore")) return send(res, 200, await core.restoreObject(mind, grant, a));
		if (is("GET", "objects", "*", "content")) {
			const accept = String(req.headers.accept || "");
			if (accept && !/text\/markdown|text\/\*|\*\/\*/.test(accept)) throw new ApiError(406, "NotAcceptable", "Content is given as text/markdown.");
			return send(res, 200, core.getObject(mind, a).content.body, "text/markdown");
		}
		if (is("PUT", "objects", "*", "content")) return send(res, 200, await core.replaceContent(mind, grant, a, await markdownBody(req)));
		if (b === "tags" && parts.length === 3 && (method === "POST" || method === "DELETE")) {
			const names = core.tagNames(await jsonBody(req));
			return send(res, 200, await core.changeTags(mind, grant, a, method === "POST" ? { add: names } : { remove: names }));
		}
		if (is("POST", "objects", "*", "spaces")) {
			const spaces = await jsonBody(req);
			if (!Array.isArray(spaces)) throw new ApiError(400, "BadRequest", "Send an array of spaces, like [{ \"id\": \"…\" }].");
			for (const s of spaces) await core.spaceMember(mind, grant, s && s.id, a, true);
			return send(res, 200, core.getObject(mind, a));
		}
		if (is("POST", "objects", "*", "pin")) return send(res, 200, await core.pinObject(mind, grant, a, true));
		if (is("DELETE", "objects", "*", "pin")) return send(res, 200, await core.pinObject(mind, grant, a, false));
	}

	if (root === "spaces") {
		if (is("GET", "spaces")) return list(req, res, core.listSpaces(mind));
		if (is("POST", "spaces")) return send(res, 201, await core.createSpace(mind, grant, await jsonBody(req)));
		if (is("GET", "spaces", "*")) return send(res, 200, core.getSpace(mind, a));
		if (b === "objects" && parts.length === 4 && (method === "PUT" || method === "DELETE")) {
			await core.spaceMember(mind, grant, a, c, method === "PUT");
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
		if (!parts.length) return send(res, 200, { name: "Sincerely Yours Extensions API", version: 1, docs: "/api" });
		if (!String(req.headers["user-agent"] || "").trim()) return problem(res, 400, "BadRequest", "Send a User-Agent header naming your app.");
		const grant = grantFromJwt(req, method, [`/api/v1/${path}`, `/${path}`]);
		if (!grant) return problem(res, 401, "Unauthorized", "The token is missing, has run out, or is not signed for this method and path.");
		await route(req, res, grant, method, parts, query);
	} catch (e) {
		if (e instanceof ApiError) return problem(res, e.status, e.type, e.message);
		if (e instanceof URIError) return problem(res, 400, "BadRequest", "The address is not valid.");
		// Never the error itself: it could name a file or a token.
		problem(res, 500, "InternalServerError", "Something went wrong on our side. It is safe to try again.");
	}
}
