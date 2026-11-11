// The Extensions API: its ops (models/api-ops.js), its search and keys, and
// the two servers end to end against a pretend Google Drive.
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { Readable } from "node:stream";
import { test } from "node:test";
import { gzipSync } from "node:zlib";

process.env.GOOGLE_CLIENT_ID = "client";
process.env.GOOGLE_CLIENT_SECRET = "a-secret-for-tests";

const { applyOps, normalizeOp, KEYS_FILE, OP_PREFIX } = await import("../src/models/api-ops.js");
const { parseQuery, search, dateRange, sameLink } = await import("../api/_api-objects.js");
const auth = await import("../api/_api-auth.js");
const { default: v1 } = await import("../api/v1.js");
const { default: mcp } = await import("../api/mcp.js");

const note = (id, body, extra = {}) => ({ id, title: "", body, createdAt: `2026-01-0${id.length}T00:00:00.000Z`, updatedAt: `2026-01-0${id.length}T00:00:00.000Z`, dayKey: "2026-01-01", ...extra });
const op = (n, type, rest) => ({ id: `op${n}`, at: `2026-02-0${n}T00:00:00.000Z`, by: "k", type, ...rest });

/* ---- ops ---------------------------------------------------------------------- */

test("ops: a card is made, changed, tagged, pinned, trashed and brought back", () => {
	const mind = { notes: [note("a", "first")], boxes: [], trash: [], deleted: {} };
	const out = applyOps(mind, [
		op(1, "create", { note: { id: "new", title: "T", body: "hello", tags: ["#Work", "work"] } }),
		op(2, "update", { noteId: "new", title: "Better", completed: true }),
		op(3, "tag", { noteId: "a", add: ["x"], remove: [] }),
		op(4, "pin", { noteId: "a", on: true }),
		op(5, "delete", { noteId: "a" }),
		op(6, "restore", { noteId: "a" }),
	]);
	const made = out.notes.find((n) => n.id === "new");
	assert.deepEqual(made.tags, ["work"]);
	assert.equal(made.title, "Better");
	assert.equal(made.doneAt, "2026-02-02T00:00:00.000Z");
	const a = out.notes.find((n) => n.id === "a");
	assert.deepEqual(a.tags, ["x"]);
	assert.equal(a.pinnedAt, "2026-02-04T00:00:00.000Z");
	assert.equal(a.updatedAt, "2026-02-06T00:00:00.000Z");
	assert.equal(out.trash.length, 0);
	assert.equal(out.deleted.a, undefined);
	// What was passed in is untouched: a changed card is a new object.
	assert.equal(mind.notes[0].tags, undefined);
	assert.equal(mind.notes.length, 1);
});

test("ops: a delete leaves a tombstone and a place in the trash", () => {
	const out = applyOps({ notes: [note("a", "x")], boxes: [], trash: [], deleted: {} }, [op(1, "delete", { noteId: "a" })]);
	assert.equal(out.notes.length, 0);
	assert.equal(out.deleted.a, "2026-02-01T00:00:00.000Z");
	assert.equal(out.trash[0].trashedAt, out.deleted.a);
	assert.deepEqual([...out.removed], ["a"]);
});

test("ops: the same op twice makes one card, and a link card's text is not replaced", () => {
	const create = op(1, "create", { note: { id: "n", title: "", body: "b", tags: [] } });
	const once = applyOps({ notes: [], boxes: [], trash: [], deleted: {} }, [create]);
	const twice = applyOps(once, [create]);
	assert.equal(twice.notes.length, 1);
	const link = note("l", "read text", { article: { url: "https://e.com" } });
	const out = applyOps({ notes: [link], boxes: [], trash: [], deleted: {} }, [op(2, "update", { noteId: "l", body: "gone", title: "New" })]);
	assert.equal(out.notes[0].body, "read text");
	assert.equal(out.notes[0].title, "New");
});

test("ops: boxes, and a smart box's tagged card taken out by hand", () => {
	const tagged = note("a", "x", { tags: ["read"] });
	const smart = { id: "s", name: "Smart", cards: [], tag: "read", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
	const out = applyOps({ notes: [tagged, note("bb", "y")], boxes: [smart], trash: [], deleted: {} }, [
		op(1, "space.create", { box: { id: "p", name: "Plain" } }),
		op(2, "space.add", { boxId: "p", noteId: "bb" }),
		op(3, "space.remove", { boxId: "s", noteId: "a" }),
		op(4, "space.create", { box: { id: "q", name: "plain" } }),
	]);
	assert.deepEqual(out.boxes.find((b) => b.id === "p").cards, ["bb"]);
	assert.deepEqual(out.boxes.find((b) => b.id === "s").skip, ["a"]);
	assert.equal(out.boxes.some((b) => b.id === "q"), false);
});

test("ops: the board holds ten, and a bad op is turned away", () => {
	const notes = Array.from({ length: 11 }, (_, i) => ({ ...note("a", "x"), id: `n${i}`, ...(i < 10 ? { pinnedAt: "2026-01-01" } : {}) }));
	const out = applyOps({ notes, boxes: [], trash: [], deleted: {} }, [op(1, "pin", { noteId: "n10", on: true })]);
	assert.equal(out.notes.find((n) => n.id === "n10").pinnedAt, undefined);
	assert.equal(normalizeOp({ id: "x", at: "nope", type: "delete", noteId: "a" }), null);
	assert.equal(normalizeOp(op(1, "create", { note: { id: "../x", body: "b" } })), null);
	assert.equal(normalizeOp(op(1, "explode", {})), null);
});

/* ---- search ------------------------------------------------------------------- */

test("search: words, phrases, not, either, and fields", () => {
	const notes = [
		note("a", "Design tools for plain text", { title: "Tools", tags: ["design"] }),
		note("bb", "A sketch of the garden", { doneAt: "2026-01-05" }),
		note("ccc", "long read", { article: { kind: "web", type: "article", url: "https://www.nytimes.com/x", title: "Design in Figma" }, pinnedAt: "2026-01-03" }),
	];
	const boxes = [{ id: "box1", name: "Ideas", cards: ["bb"] }];
	const ids = (q) => search(notes, boxes, q).map((r) => r.note.id).sort();
	assert.deepEqual(ids("design"), ["a", "ccc"]);
	assert.deepEqual(ids('"design tools"'), ["a"]);
	assert.deepEqual(ids("design -figma"), ["a"]);
	assert.deepEqual(ids("garden || figma"), ["bb", "ccc"]);
	assert.deepEqual(ids("tag:design"), ["a"]);
	assert.deepEqual(ids("domain:nytimes.com"), ["ccc"]);
	assert.deepEqual(ids("completed:true"), ["bb"]);
	assert.deepEqual(ids("pinned:true"), ["ccc"]);
	assert.deepEqual(ids("space:ideas"), ["bb"]);
	assert.deepEqual(ids("created:2026-01-02"), ["bb"]);
	assert.deepEqual(ids("type:note des*"), ["a"]);
	assert.deepEqual(ids(""), []);
	assert.equal(search(notes, boxes, "design")[0].note.id, "ccc"); // in the title: best
	assert.deepEqual(parseQuery("https://x.com a"), [[{ not: false, field: "", value: "https://x.com" }, { not: false, field: "", value: "a" }]]);
	assert.deepEqual(dateRange("2026-03"), ["2026-03-01T00:00:00.000Z", "2026-04-01T00:00:00.000Z"]);
	assert.deepEqual(dateRange("2026-03-01T00:00:00Z/P7D"), ["2026-03-01T00:00:00.000Z", "2026-03-08T00:00:00.000Z"]);
	assert.equal(sameLink(notes, "http://nytimes.com/x/").id, "ccc");
});

/* ---- keys --------------------------------------------------------------------- */

function jwt(key, method, path, { exp = 300, secret = key.secret } = {}) {
	const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
	const iat = Math.floor(Date.now() / 1000);
	const data = `${b({ alg: "HS256", kid: key.kid })}.${b({ method, path, iat, exp: iat + exp })}`;
	return `${data}.${createHmac("sha256", Buffer.from(secret, "base64")).update(data).digest("base64url")}`;
}

test("keys: a signed request is good only for its method and path, and only while it lasts", () => {
	const key = auth.makeKey("google-refresh", "full");
	const req = (token) => ({ headers: { authorization: `Bearer ${token}` } });
	const grant = auth.grantFromJwt(req(jwt(key, "GET", "/api/v1/objects")), "GET", ["/api/v1/objects"]);
	assert.equal(grant.rt, "google-refresh");
	assert.equal(grant.access, "full");
	assert.equal(auth.grantFromJwt(req(jwt(key, "GET", "/api/v1/objects")), "POST", ["/api/v1/objects"]), null);
	assert.equal(auth.grantFromJwt(req(jwt(key, "GET", "/api/v1/objects")), "GET", ["/api/v1/tags"]), null);
	assert.equal(auth.grantFromJwt(req(jwt(key, "GET", "/api/v1/objects", { exp: -120 })), "GET", ["/api/v1/objects"]), null);
	assert.equal(auth.grantFromJwt(req(jwt(key, "GET", "/api/v1/objects", { exp: 86400 })), "GET", ["/api/v1/objects"]), null);
	assert.equal(auth.grantFromJwt(req(jwt(key, "GET", "/api/v1/objects", { secret: Buffer.alloc(32).toString("base64") })), "GET", ["/api/v1/objects"]), null);
	// The key id can't be read or changed by its holder.
	assert.equal(key.kid.includes("google-refresh"), false);
	assert.equal(auth.unseal("sy_", key.kid.slice(0, -2) + "AA"), null);
	assert.equal(auth.grantFromToken(req(`${key.kid}:${key.secret}`)).rt, "google-refresh");
	assert.equal(auth.grantFromToken(req(`${key.kid}:wrong`)), null);
});

/* ---- the servers, against a pretend Drive --------------------------------------- */

// A Drive that keeps files in memory and answers the few calls the server makes.
function pretendDrive() {
	const files = new Map(); // id → { id, name, modifiedTime, body (Buffer) }
	let n = 0;
	const put = (name, data, { gz = false } = {}) => {
		const id = `f${++n}`;
		const text = JSON.stringify(data);
		files.set(id, { id, name, modifiedTime: `t${n}`, body: gz ? gzipSync(text) : Buffer.from(text) });
		return id;
	};
	const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
	const fetcher = async (url, init = {}) => {
		const u = new URL(url);
		if (u.hostname === "oauth2.googleapis.com") {
			const rt = new URLSearchParams(init.body).get("refresh_token");
			return rt === "revoked" ? json({ error: "invalid_grant" }, 400) : json({ access_token: `at-${rt}`, expires_in: 3600 });
		}
		const id = u.pathname.split("/").pop();
		if (u.pathname === "/drive/v3/files") return json({ files: [...files.values()].map(({ id: fid, name, modifiedTime }) => ({ id: fid, name, modifiedTime })) });
		if (u.pathname.startsWith("/drive/v3/files/")) return files.has(id) ? new Response(files.get(id).body) : json({}, 404);
		if (u.pathname === "/upload/drive/v3/files") {
			const text = String(init.body);
			const name = JSON.parse(/\r\n\r\n(\{.*?\})\r\n--/s.exec(text)[1]).name;
			const data = JSON.parse(text.split("\r\n\r\n")[2].split("\r\n--")[0]);
			return json({ id: put(name, data) });
		}
		if (u.pathname.startsWith("/upload/drive/v3/files/")) {
			files.set(id, { ...files.get(id), body: Buffer.from(String(init.body)), modifiedTime: `t${++n}` });
			return json({ id });
		}
		return json({}, 500);
	};
	return { files, put, fetcher };
}

/** Calls a handler the way Vercel would; resolves { status, headers, json, text }. */
async function call(handler, method, url, { headers = {}, body } = {}) {
	const req = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === "string" ? body : JSON.stringify(body))]);
	Object.assign(req, { method, url, headers: Object.fromEntries(Object.entries({ host: "app.test", "x-forwarded-proto": "https", "user-agent": "test/1.0", ...(body !== undefined && typeof body !== "string" ? { "content-type": "application/json" } : {}), ...headers }).map(([k, v]) => [k.toLowerCase(), v])) });
	const out = { status: 200, headers: {}, text: "" };
	const res = {
		set statusCode(v) {
			out.status = v;
		},
		setHeader: (k, v) => (out.headers[k.toLowerCase()] = v),
		end: (t = "") => (out.text = t),
	};
	await handler(req, res);
	try {
		out.json = JSON.parse(out.text);
	} catch (_) {
		out.json = null;
	}
	return out;
}

test("the API: read, search, write and see it, then a deleted key stops", async (t) => {
	const drive = pretendDrive();
	t.mock.method(globalThis, "fetch", drive.fetcher);
	const made = await call(v1, "POST", "/api/v1?path=keys", { headers: { origin: "https://sincerely-yours-murex.vercel.app" }, body: { refresh_token: "rt-ada", access: "full" } });
	assert.equal(made.status, 201);
	const key = made.json;
	assert.equal((await call(v1, "POST", "/api/v1?path=keys", { headers: { origin: "https://evil.example" }, body: { refresh_token: "x" } })).status, 403);

	const api = (method, path, opts = {}) => {
		const [p, qs] = path.split("?");
		return call(v1, method, `/api/v1?path=${encodeURIComponent(p)}${qs ? `&${qs}` : ""}`, { ...opts, headers: { authorization: `Bearer ${jwt(opts.key || key, method, `/api/v1/${p}`)}`, ...opts.headers } });
	};

	// Not on the person's list yet: no way in.
	assert.equal((await api("GET", "objects")).status, 401);
	const keysId = drive.put(KEYS_FILE, { keys: [{ id: key.id, name: "Test", access: "full", kind: "key", createdAt: "2026-01-01T00:00:00.000Z" }] }, { gz: true });

	// The backup as the app writes it: a list of volumes, the cards in the volume, both gzipped.
	const cards = [
		note("a", "Plain text is the most portable format.\n\n![p](data:image/png;base64,AAAA)", { title: "Plain text", tags: ["writing"] }),
		note("bb", "body", { article: { kind: "web", type: "article", url: "https://example.com/post", title: "A post", description: "About posts" } }),
	];
	drive.put("sincerely-yours-volume-0001.json", { app: "sincerely-yours", kind: "volume", n: 1, notes: cards }, { gz: true });
	drive.put("sincerely-yours-backup.json", { app: "sincerely-yours", version: 2, name: "Ada", notes: [], volumes: [{ n: 1, ids: ["a", "bb"], rev: "r", bytes: 1 }], boxes: [{ id: "box", name: "Ideas", cards: ["a"], createdAt: "2026-01-01", updatedAt: "2026-01-01" }], deleted: {}, trash: [] }, { gz: true });

	const list = await api("GET", "objects");
	assert.equal(list.status, 200);
	assert.deepEqual(list.json.map((o) => o.id), ["bb", "a"]);
	assert.equal(list.json[0].type, "article");
	assert.equal(list.json[0].source.url, "https://example.com/post");
	assert.equal(list.json[1].content, undefined);
	assert.deepEqual(list.json[1].spaces, [{ id: "box" }]);
	assert.match(list.headers.ratelimit, /"burst";r=\d+;t=\d+/);

	const one = await api("GET", "objects/a");
	assert.equal(one.json.content.body.includes("data:image"), false);
	assert.equal((await api("GET", "objects/a/content")).text.startsWith("Plain text is"), true);
	assert.equal((await api("GET", "objects/nope")).json.type, "NotFound");
	assert.deepEqual((await api("GET", "search?q=portable")).json.matches, [{ id: "a", score: 1 }]);
	assert.equal((await api("GET", "sessions/current")).json.account.name, "Ada");
	assert.equal((await api("GET", "objects", { headers: { accept: "application/jsonl" } })).text.trim().split("\n").length, 2);
	assert.equal((await api("GET", "objects", { headers: { "user-agent": "" } })).status, 400);

	// A write waits on Drive as an op, and reads show it at once.
	const saved = await api("POST", "objects", { body: { content: "# Idea\n\nwrite an API", tags: [{ name: "Work" }], spaces: [{ id: "box" }] } });
	assert.equal(saved.status, 201);
	assert.equal(saved.json.title, "Idea");
	assert.deepEqual(saved.json.tags, [{ name: "work" }]);
	assert.deepEqual(saved.json.spaces, [{ id: "box" }]);
	const waiting = [...drive.files.values()].filter((f) => f.name.startsWith(OP_PREFIX));
	assert.equal(waiting.length, 2);
	assert.equal((await api("GET", "objects")).json.length, 3);
	assert.equal((await api("GET", "tags")).json.find((x) => x.name === "work").count, 1);

	// The same link again gives the card that's there.
	const again = await api("POST", "objects", { body: { url: "https://www.example.com/post/" } });
	assert.equal(again.status, 200);
	assert.equal(again.json.id, "bb");
	assert.equal((await api("POST", "objects", { body: { url: "https://x.com", content: "both" } })).status, 400);

	const id = saved.json.id;
	assert.equal((await api("PATCH", `objects/${id}`, { body: { completed: true } })).json.completed, true);
	assert.equal((await api("PUT", `objects/${id}/content`, { body: "new words", headers: { "content-type": "text/markdown" } })).json.content.body, "new words");
	assert.equal((await api("PUT", "objects/bb/content", { body: "x", headers: { "content-type": "text/markdown" } })).status, 422);
	assert.deepEqual((await api("DELETE", `objects/${id}/tags`, { body: [{ name: "work" }] })).json.tags, []);
	assert.ok((await api("POST", `objects/${id}/pin`)).json.pinned);
	assert.equal((await api("DELETE", `objects/${id}`)).status, 204);
	assert.ok((await api("GET", `objects/${id}`)).json.deleted);
	assert.equal((await api("GET", "objects")).json.length, 2);
	assert.equal((await api("POST", `objects/${id}/restore`)).json.id, id);
	assert.equal((await api("POST", "spaces", { body: { name: "ideas" } })).status, 409);
	const space = await api("POST", "spaces", { body: { name: "New box", objects: [{ id: "bb" }] } });
	assert.deepEqual(space.json.objects, [{ id: "bb" }]);
	assert.equal((await api("DELETE", `spaces/${space.json.id}/objects/bb`)).status, 204);
	assert.deepEqual((await api("GET", `spaces/${space.json.id}`)).json.objects, []);

	// A read-only key reads and can't write.
	const reader = (await call(v1, "POST", "/api/v1?path=keys", { headers: { origin: "https://sincerely-yours-murex.vercel.app" }, body: { refresh_token: "rt-ada", access: "read" } })).json;
	drive.files.get(keysId).body = Buffer.from(JSON.stringify({ keys: [{ id: key.id }, { id: reader.id }] }));
	drive.files.get(keysId).modifiedTime = "changed";
	assert.equal((await api("GET", "objects", { key: reader })).status, 200);
	assert.equal((await api("POST", "objects", { key: reader, body: { content: "x" } })).status, 403);

	// Taken off the list: dead at once.
	drive.files.get(keysId).body = Buffer.from(JSON.stringify({ keys: [{ id: reader.id }] }));
	drive.files.get(keysId).modifiedTime = "changed again";
	assert.equal((await api("GET", "objects")).status, 401);

	// A locked backup can't be read by anyone but the person's devices.
	const backup = [...drive.files.values()].find((f) => f.name === "sincerely-yours-backup.json");
	backup.body = Buffer.from(JSON.stringify({ app: "sincerely-yours", locked: 1, salt: "s", iv: "i", data: "d" }));
	backup.modifiedTime = "locked";
	assert.equal((await api("GET", "objects", { key: reader })).status, 403);
});

test("MCP: an agent signs in, lists its tools and uses them", async (t) => {
	const drive = pretendDrive();
	t.mock.method(globalThis, "fetch", drive.fetcher);
	const app = { origin: "https://sincerely-yours-murex.vercel.app" };
	const redirect = "https://claude.ai/api/mcp/auth_callback";

	const noToken = await call(mcp, "POST", "/api/mcp", { body: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} } });
	assert.equal(noToken.status, 401);
	assert.match(noToken.headers["www-authenticate"], /resource_metadata="https:\/\/app\.test\/\.well-known\/oauth-protected-resource\/mcp"/);
	assert.equal((await call(mcp, "GET", "/api/mcp?op=resource")).json.resource, "https://app.test/mcp");
	const meta = (await call(mcp, "GET", "/api/mcp?op=metadata")).json;
	assert.equal(meta.authorization_endpoint, "https://app.test/oauth/authorize");

	assert.equal((await call(mcp, "POST", "/api/mcp?op=register", { body: { redirect_uris: ["http://evil.example/cb"] } })).status, 400);
	const client = (await call(mcp, "POST", "/api/mcp?op=register", { body: { client_name: "Claude", redirect_uris: [redirect] } })).json;
	assert.equal((await call(mcp, "POST", "/api/mcp?op=client", { headers: app, body: { client_id: client.client_id, redirect_uri: redirect } })).json.name, "Claude");
	assert.equal((await call(mcp, "POST", "/api/mcp?op=client", { headers: app, body: { client_id: client.client_id, redirect_uri: "https://elsewhere.example/" } })).status, 400);
	assert.equal((await call(mcp, "POST", "/api/mcp?op=grant", { headers: { origin: "https://evil.example" }, body: {} })).status, 403);

	const verifier = "v".repeat(50);
	const challenge = createHash("sha256").update(verifier).digest("base64url");
	const granted = (await call(mcp, "POST", "/api/mcp?op=grant", { headers: app, body: { client_id: client.client_id, redirect_uri: redirect, refresh_token: "rt-ada", code_challenge: challenge, code_challenge_method: "S256", access: "read" } })).json;
	const form = (fields) => ({ headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
	const ask = { grant_type: "authorization_code", code: granted.code, client_id: client.client_id, redirect_uri: redirect };
	assert.equal((await call(mcp, "POST", "/api/mcp?op=token", form({ ...ask, code_verifier: "w".repeat(50) }))).json.error, "invalid_grant");
	const tokens = (await call(mcp, "POST", "/api/mcp?op=token", form({ ...ask, code_verifier: verifier }))).json;
	assert.equal(tokens.token_type, "Bearer");
	const renewed = (await call(mcp, "POST", "/api/mcp?op=token", form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token }))).json;
	assert.ok(renewed.access_token.startsWith("syt_"));

	const rpc = (method, params, token = tokens.access_token) => call(mcp, "POST", "/api/mcp", { headers: { authorization: `Bearer ${token}` }, body: { jsonrpc: "2.0", id: 7, method, params } });
	// Allowed by the person, but not on their list yet (the app adds it): still out.
	assert.equal((await rpc("initialize", {})).status, 401);
	drive.put(KEYS_FILE, { keys: [{ id: granted.id, name: "Claude", access: "read", kind: "agent" }] });
	drive.put("sincerely-yours-backup.json", { app: "sincerely-yours", name: "Ada", notes: [note("a", "The garden in spring", { title: "Garden" })], boxes: [], deleted: {}, trash: [] });

	const hello = (await rpc("initialize", { protocolVersion: "2025-03-26" })).json;
	assert.equal(hello.result.protocolVersion, "2025-03-26");
	assert.equal((await call(mcp, "POST", "/api/mcp", { headers: { authorization: `Bearer ${tokens.access_token}` }, body: { jsonrpc: "2.0", method: "notifications/initialized" } })).status, 202);
	const tools = (await rpc("tools/list", {})).json.result.tools.map((x) => x.name);
	assert.deepEqual(tools, ["search", "fetch", "list_cards", "list_spaces", "list_tags"]); // read only
	const found = (await rpc("tools/call", { name: "search", arguments: { query: "garden" } })).json.result;
	assert.equal(found.structuredContent.results[0].id, "a");
	assert.equal(found.structuredContent.results[0].url, "https://app.test/#/note/a");
	assert.equal((await rpc("tools/call", { name: "fetch", arguments: { id: "a" } })).json.result.structuredContent.text, "The garden in spring");
	const refused = (await rpc("tools/call", { name: "save_note", arguments: { content: "x" } })).json.result;
	assert.equal(refused.isError, true);
	assert.match(refused.content[0].text, /read only/);
	assert.equal((await rpc("nope", {})).json.error.code, -32601);
});
