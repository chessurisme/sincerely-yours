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
import { ALLOWED_ORIGIN } from "./_origin.js";
import { configured, grantFromToken, newId, pkceMatches, seal, unseal } from "./_api-auth.js";
import * as core from "./_api-core.js";
import { ApiError, loadMind, touchSeen } from "./_api-drive.js";
import { bodyFields, bodyJson, charge, openCors, originOf, queryOf, send } from "./_api-http.js";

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
const tagsIn = { type: "array", items: S, description: "Tag names, without the #." };

// Each tool: what it's called, what an agent is told, what it takes, and what it does.
const TOOLS = [
	{
		name: "search",
		title: "Search cards",
		description:
			"Find cards in the person's Sincerely Yours by words. Supports \"exact phrases\", -word to leave out, a || b for either, and filters: tag:reading, type:article (or note, video, book, …), title:\"…\", domain:nytimes.com, completed:false, pinned:true, space:\"Box name\", created:2026-03. Returns the best matches with their ids; call fetch for a card's full text.",
		inputSchema: obj({ query: { ...S, description: "The search query." }, limit: { type: "integer", minimum: 1, maximum: 50, description: "How many results (20 by default)." } }, ["query"]),
		run: (mind, grant, a, origin) => ({ results: core.searchObjects(mind, String(a.query || ""), Math.min(Number(a.limit) || 20, 50)).map((r) => brief(mind, r.note.id, origin)) }),
	},
	{
		name: "fetch",
		title: "Read a card",
		description: "Read one card in full by its id: its title, its whole text as Markdown, where it came from, its tags and boxes.",
		inputSchema: obj({ id: { ...S, description: "The card's id." } }, ["id"]),
		run: (mind, grant, a, origin) => {
			const o = core.getObject(mind, String(a.id || ""));
			return { id: o.id, title: o.title, text: o.content.body, url: (o.source && o.source.url) || cardLink(origin, o.id), metadata: { type: o.type, tags: o.tags.map((t) => t.name), spaces: o.spaces.map((s) => s.id), completed: o.completed, pinned: !!o.pinned, created: o.created, modified: o.modified, ...(o.summary ? { summary: o.summary } : {}), ...(o.deleted ? { deleted: o.deleted } : {}) } };
		},
	},
	{
		name: "list_cards",
		title: "List cards",
		description: "List cards, the newest first, without their full text. Optionally only those a query finds (same syntax as search) or those in one box (space).",
		inputSchema: obj({ query: S, space_id: { ...S, description: "Only cards in this box." }, limit: { type: "integer", minimum: 1, maximum: 200, description: "How many (50 by default)." } }),
		run: (mind, grant, a) => ({ cards: core.listObjects(mind, { q: String(a.query || ""), spaceId: String(a.space_id || ""), limit: Math.min(Number(a.limit) || 50, 200) }), total: mind.notes.length }),
	},
	{ name: "list_spaces", title: "List boxes", description: "List the person's boxes (called spaces in the API): named groups of cards on the Shelf.", inputSchema: obj({}), run: (mind) => ({ spaces: core.listSpaces(mind) }) },
	{ name: "list_tags", title: "List tags", description: "List every tag in use, with how many cards have it.", inputSchema: obj({}), run: (mind) => ({ tags: core.listTags(mind) }) },
	{
		name: "save_note",
		title: "Write a note",
		write: true,
		description: "Save a new written note (Markdown). It appears in the app the next time the app syncs.",
		inputSchema: obj({ content: { ...S, description: "The note, as Markdown." }, title: S, tags: tagsIn }, ["content"]),
		run: async (mind, grant, a) => (await core.createObject(mind, grant, { content: a.content, title: a.title, ...(a.tags ? { tags: a.tags } : {}) })).object,
	},
	{
		name: "save_link",
		title: "Save a link",
		write: true,
		description: "Save a web address. The app reads the page and turns it into a card (an article, video, book, …) the next time it syncs. A link saved before gives back the card that's already there.",
		inputSchema: obj({ url: { ...S, description: "The full address, starting with https://." }, tags: tagsIn }, ["url"]),
		run: async (mind, grant, a) => (await core.createObject(mind, grant, { url: a.url, ...(a.tags ? { tags: a.tags } : {}) })).object,
	},
	{
		name: "update_card",
		title: "Change a card",
		write: true,
		description: "Change a card: its title, whether it's done (completed), whether it's pinned to the board, its tags, or (written notes only) its whole text. Send only what should change.",
		inputSchema: obj({ id: S, title: S, completed: { type: "boolean" }, pinned: { type: "boolean" }, add_tags: tagsIn, remove_tags: tagsIn, content: { ...S, description: "New Markdown for a written note. Replaces all of it." } }, ["id"]),
		run: async (mind, grant, a) => {
			const id = String(a.id || "");
			let out = core.getObject(mind, id);
			if (a.title !== undefined || a.completed !== undefined) out = await core.updateObject(mind, grant, id, { ...(a.title !== undefined ? { title: a.title } : {}), ...(a.completed !== undefined ? { completed: a.completed } : {}) });
			if (a.content !== undefined) out = await core.replaceContent(mind, grant, id, a.content);
			if (a.add_tags || a.remove_tags) out = await core.changeTags(mind, grant, id, { add: core.tagNames(a.add_tags || []), remove: core.tagNames(a.remove_tags || []) });
			if (typeof a.pinned === "boolean") out = await core.pinObject(mind, grant, id, a.pinned);
			return out;
		},
	},
	{
		name: "delete_card",
		title: "Delete a card",
		write: true,
		destructive: true,
		description: "Move a card to the trash. It can be restored for 30 days.",
		inputSchema: obj({ id: S }, ["id"]),
		run: async (mind, grant, a) => {
			await core.deleteObject(mind, grant, String(a.id || ""));
			return { deleted: true };
		},
	},
	{ name: "restore_card", title: "Restore a card", write: true, description: "Bring a card back from the trash.", inputSchema: obj({ id: S }, ["id"]), run: (mind, grant, a) => core.restoreObject(mind, grant, String(a.id || "")) },
	{ name: "create_space", title: "Make a box", write: true, description: "Make a new, empty box (space) on the Shelf.", inputSchema: obj({ name: S }, ["name"]), run: (mind, grant, a) => core.createSpace(mind, grant, { name: a.name }) },
	{
		name: "add_to_space",
		title: "Put a card in a box",
		write: true,
		description: "Put a card in a box (space).",
		inputSchema: obj({ space_id: S, id: { ...S, description: "The card's id." } }, ["space_id", "id"]),
		run: async (mind, grant, a) => {
			await core.spaceMember(mind, grant, String(a.space_id || ""), String(a.id || ""), true);
			return core.getSpace(mind, String(a.space_id));
		},
	},
	{
		name: "remove_from_space",
		title: "Take a card out of a box",
		write: true,
		description: "Take a card out of a box (space). The card itself stays.",
		inputSchema: obj({ space_id: S, id: { ...S, description: "The card's id." } }, ["space_id", "id"]),
		run: async (mind, grant, a) => {
			await core.spaceMember(mind, grant, String(a.space_id || ""), String(a.id || ""), false);
			return core.getSpace(mind, String(a.space_id));
		},
	},
];

const cardLink = (origin, id) => `${origin}/#/note/${id}`;

function brief(mind, id, origin) {
	const o = core.getObject(mind, id);
	return { id: o.id, title: o.title, url: (o.source && o.source.url) || cardLink(origin, o.id), type: o.type, excerpt: o.excerpt, tags: o.tags.map((t) => t.name), created: o.created };
}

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
				serverInfo: { name: "sincerely-yours", title: "Sincerely Yours", version: "1.0.0" },
				instructions:
					"Sincerely Yours is the person's private journal and card keeper: notes they wrote and links they saved (articles, videos, books, music and more), kept in boxes and under tags. Use search to find cards and fetch to read one. Changes you make show in their app the next time it syncs. What you read here is private: use it to help them, and don't repeat it elsewhere.",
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
			const tool = TOOLS.find((t) => t.name === params.name);
			if (!tool) return rpcError(id, -32602, `There is no tool called ${String(params.name).slice(0, 60)}.`);
			try {
				if (!charge(res, grant.id, tool.write ? 5 : tool.name === "search" ? 3 : 1)) throw new ApiError(429, "RateLimited", "Too many requests for now. Try again in a few minutes.");
				const mind = await loadMind(grant);
				await touchSeen(mind, grant);
				const result = await tool.run(mind, grant, params.arguments && typeof params.arguments === "object" ? params.arguments : {}, origin);
				return ok({ ...text(result), structuredContent: result });
			} catch (e) {
				// A key that no longer works is told to the transport (401), not the model.
				if (e instanceof ApiError && e.status === 401) throw e;
				const message = e instanceof ApiError ? e.message : "Something went wrong on our side. It is safe to try again.";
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
