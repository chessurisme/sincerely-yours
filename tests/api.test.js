// The SY API (the Extensions API): its ops (models/api-ops.js), search, keys,
// files, Same Space and usage, and both servers end to end against a pretend
// Google Drive.
import assert from "node:assert/strict";
import { createCipheriv, createHash, createHmac } from "node:crypto";
import { Readable } from "node:stream";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import sharp from "sharp";
import { photoFixture } from "./image-fixture.js";

process.env.GOOGLE_CLIENT_ID = "client";
process.env.GOOGLE_CLIENT_SECRET = "a-secret-for-tests";

const { applyOps, BOARD_SIZE, normalizeOp, KEYS_FILE, OP_PREFIX } = await import("../src/models/api-ops.js");
const objects = await import("../api/_api-objects.js");
const { parseQuery, search, dateRange, sameLink, shortId, connectionsOf } = objects;
const { sniff, parseMultipart, boundaryOf, cleanFileName } = await import("../api/_api-files.js");
const { packSpace, unpackSpace, SPACE_SIGNATURE } = await import("../src/models/space-pack.js");
const auth = await import("../api/_api-auth.js");
const { default: v1 } = await import("../api/v1.js");
const { default: mcp } = await import("../api/mcp.js");

const PNG = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(200, 7)]);
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(100, 1)]);
const MP3 = Buffer.concat([Buffer.from("ID3", "latin1"), Buffer.alloc(100, 2)]);

const note = (id, body, extra = {}) => ({ id, title: "", body, createdAt: `2026-01-0${id.length}T00:00:00.000Z`, updatedAt: `2026-01-0${id.length}T00:00:00.000Z`, dayKey: "2026-01-01", ...extra });
const op = (n, type, rest) => ({ id: `op${n}`, at: `2026-02-0${n}T00:00:00.000Z`, by: "k", type, ...rest });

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

test("ops: a card made with a picture keeps it, and a file added later is kept once", () => {
	const file = { id: "f1", name: "../my photo.png", type: "image/png", size: 207, kind: "image" };
	const made = applyOps({ notes: [], boxes: [], trash: [], deleted: {} }, [op(1, "create", { note: { id: "p", body: "", attachments: [file] } })]);
	const card = made.notes[0];
	assert.equal(card.attachments[0].name, "..my photo.png");
	assert.equal(card.attachments[0].kind, "image");
	const again = applyOps(made, [op(2, "file.add", { noteId: "p", attachment: { id: "f2", name: "a.pdf", type: "application/pdf", size: 9, kind: "file" } }), op(3, "file.add", { noteId: "p", attachment: { id: "f2", name: "a.pdf", type: "application/pdf", size: 9, kind: "file" } })]);
	assert.deepEqual(again.notes[0].attachments.map((a) => a.id), ["f1", "f2"]);
	const link = note("l", "", { article: { url: "https://e.com" } });
	const refused = applyOps({ notes: [link], boxes: [], trash: [], deleted: {} }, [op(4, "file.add", { noteId: "l", attachment: { id: "f3", name: "x.png", type: "image/png", size: 1, kind: "image" } })]);
	assert.equal(refused.notes[0].attachments, undefined);
	assert.equal(normalizeOp(op(5, "file.add", { noteId: "p", attachment: { id: "../bad", name: "x" } })), null);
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

test("ops: Home holds BOARD_SIZE pinned cards, and a bad op is turned away", () => {
	const notes = Array.from({ length: BOARD_SIZE + 1 }, (_, i) => ({ ...note("a", "x"), id: `n${i}`, ...(i < BOARD_SIZE ? { pinnedAt: "2026-01-01" } : {}) }));
	const out = applyOps({ notes, boxes: [], trash: [], deleted: {} }, [op(1, "pin", { noteId: `n${BOARD_SIZE}`, on: true })]);
	assert.equal(out.notes.find((n) => n.id === `n${BOARD_SIZE}`).pinnedAt, undefined);
	// One under the limit still pins.
	const room = applyOps({ notes: notes.slice(1), boxes: [], trash: [], deleted: {} }, [op(1, "pin", { noteId: `n${BOARD_SIZE}`, on: true })]);
	assert.ok(room.notes.find((n) => n.id === `n${BOARD_SIZE}`).pinnedAt);
	assert.equal(normalizeOp({ id: "x", at: "nope", type: "delete", noteId: "a" }), null);
	assert.equal(normalizeOp(op(1, "create", { note: { id: "../x", body: "b" } })), null);
	assert.equal(normalizeOp(op(1, "explode", {})), null);
});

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
	assert.deepEqual(ids("box:ideas"), ["bb"]);
	assert.deepEqual(ids("created:2026-01-02"), ["bb"]);
	assert.deepEqual(ids("type:note des*"), ["a"]);
	assert.deepEqual(ids(""), []);
	assert.equal(search(notes, boxes, "design")[0].note.id, "ccc");
	assert.deepEqual(parseQuery("https://x.com a"), [[{ not: false, field: "", value: "https://x.com" }, { not: false, field: "", value: "a" }]]);
	assert.deepEqual(dateRange("2026-03"), ["2026-03-01T00:00:00.000Z", "2026-04-01T00:00:00.000Z"]);
	assert.deepEqual(dateRange("2026-03-01T00:00:00Z/P7D"), ["2026-03-01T00:00:00.000Z", "2026-03-08T00:00:00.000Z"]);
	assert.equal(sameLink(notes, "http://nytimes.com/x/").id, "ccc");
});

test("files: a picture, a PDF and a sound are known by their bytes, not their claimed type", () => {
	assert.deepEqual(sniff(PNG), ["image/png", "image"]);
	assert.deepEqual(sniff(PDF), ["application/pdf", "file"]);
	assert.deepEqual(sniff(MP3), ["audio/mpeg", "audio"]);
	assert.equal(sniff(Buffer.from("<html>not a picture</html>")), null);
	assert.equal(sniff(Buffer.from("MZ....exe")), null);
	assert.equal(cleanFileName("../../etc/x\u0000.png"), "....etcx.png");
	assert.equal(cleanFileName(""), "file");
});

test("files: a multipart form is read with its bytes exact, and a bad one is refused", () => {
	const b = "xyz123";
	const body = Buffer.concat([
		Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="content"\r\n\r\nA caption\r\n--${b}\r\nContent-Disposition: form-data; name="file"; filename="pic.png"\r\nContent-Type: image/png\r\n\r\n`),
		PNG,
		Buffer.from(`\r\n--${b}--\r\n`),
	]);
	const form = parseMultipart(body, boundaryOf(`multipart/form-data; boundary=${b}`));
	assert.equal(form.fields.content, "A caption");
	assert.equal(form.files.file.filename, "pic.png");
	assert.equal(Buffer.compare(form.files.file.data, PNG), 0);
	assert.equal(parseMultipart(Buffer.from("no form here"), b), null);
	assert.equal(boundaryOf("application/json"), "");
});

test("Same Space: a card's nearest cards are read from the app's file, with their threads", () => {
	const shortA = shortId("aaaa1111-2222");
	const shortB = shortId("bbbb3333-4444");
	const data = JSON.parse(JSON.stringify(packSpace([shortA, shortB], (id) => (id === shortA ? { at: "2026-03-01", all: [{ to: shortB, s: 91, parts: [88, 255, 40, 20, 255, 255, 60, 255] }] } : null))));
	const rows = unpackSpace(data);
	assert.equal(data.app, SPACE_SIGNATURE);
	const mind = { space: rows, notes: [note("aaaa1111-2222", "one", { title: "One" }), note("bbbb3333-4444", "two", { title: "Two" })] };
	const found = connectionsOf(mind, mind.notes[0]);
	assert.equal(found.ready, true);
	assert.equal(found.connections[0].id, "bbbb3333-4444");
	assert.equal(found.connections[0].score, 0.91);
	assert.deepEqual(found.connections[0].threads, { meaning: 0.88, color: 0.4, tags: 0.2, time: 0.6 });
	assert.equal(connectionsOf({ space: [], notes: mind.notes }, mind.notes[0]).ready, false);
});

/* ---- keys ---------------------------------------------------------------------- */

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
	// Its middle, not its end: the last characters can hold spare bits, so a new end may still be the same bytes.
	const middle = key.kid.length >> 1;
	const changed = key.kid[middle] === "A" ? "B" : "A";
	assert.equal(auth.unseal("sy_", key.kid.slice(0, middle) + changed + key.kid.slice(middle + 1)), null);
	assert.equal(auth.grantFromToken(req(`${key.kid}:${key.secret}`)).rt, "google-refresh");
	assert.equal(auth.grantFromToken(req(`${key.kid}:wrong`)), null);
});

test("keys: one kind of sealed text can't be passed off as another", () => {
	// The key id goes out in plain view in every signed request; its secret is
	// what proves the caller. With every kind sealed alike, writing "syt_" or
	// "syr_" in front of a key id made a token that needed no secret and never
	// ran out, and a sign-in code (in a web address) made a token without PKCE.
	const key = auth.makeKey("google-refresh", "full");
	const body = key.kid.slice("sy_".length);
	const req = (token) => ({ headers: { authorization: `Bearer ${token}` } });
	assert.equal(auth.grantFromToken(req(`syt_${body}`)), null, "a key id is not an access token");
	assert.equal(auth.unseal("syr_", `syr_${body}`), null, "a key id is not a refresh token");
	const code = auth.seal("syx_", { id: "g", rt: "r", access: "full", cc: "c", ru: "https://x.test/cb", exp: Math.floor(Date.now() / 1000) + 60 });
	assert.equal(auth.grantFromToken(req(`syt_${code.slice(4)}`)), null, "a sign-in code is not an access token");
	const token = auth.seal("syt_", { id: "g", rt: "r", access: "full", exp: Math.floor(Date.now() / 1000) + 60 });
	assert.equal(auth.grantFromToken(req(token)).from, "agent");
	assert.equal(auth.grantFromToken(req(`${key.kid}:${key.secret}`)).from, "key");
});

/* ---- the servers, against a pretend Drive --------------------------------------- */

/* ---- the servers, against a pretend Drive ----------------------------------------- */

// A Drive that keeps files in memory and answers the few calls the server makes.
function pretendDrive() {
	const files = new Map(); // id → { id, name, modifiedTime, body (Buffer) }
	const quota = { limit: "1000", usage: "600" };
	let n = 0;
	// `data` is JSON, or a Buffer kept as it is (a picture or sound).
	const put = (name, data, { gz = false } = {}) => {
		const id = `f${++n}`;
		const body = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data));
		files.set(id, { id, name, modifiedTime: `t${n}`, body: gz && !Buffer.isBuffer(data) ? gzipSync(body) : body });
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
		if (u.pathname === "/drive/v3/about") return json({ storageQuota: quota });
		if (u.pathname === "/drive/v3/files") return json({ files: [...files.values()].map(({ id: fid, name, modifiedTime, body }) => ({ id: fid, name, modifiedTime, size: String(body.length) })) });
		if (u.pathname.startsWith("/drive/v3/files/")) return files.has(id) ? new Response(files.get(id).body) : json({}, 404);
		if (u.pathname === "/upload/drive/v3/files") {
			// multipart/related: the file's details, then its bytes (binary-safe).
			const buf = Buffer.from(init.body);
			const s1 = buf.indexOf("\r\n\r\n") + 4;
			const e1 = buf.indexOf("\r\n--", s1);
			const meta = JSON.parse(buf.subarray(s1, e1).toString("utf8"));
			const s2 = buf.indexOf("\r\n\r\n", e1) + 4;
			const e2 = buf.lastIndexOf("\r\n--");
			const data = buf.subarray(s2, e2);
			const isJson = meta.mimeType === "application/json";
			return json({ id: put(meta.name, isJson ? JSON.parse(data.toString("utf8")) : data) });
		}
		if (u.pathname.startsWith("/upload/drive/v3/files/")) {
			files.set(id, { ...files.get(id), body: Buffer.from(init.body), modifiedTime: `t${++n}` });
			return json({ id });
		}
		return json({}, 500);
	};
	return { files, put, fetcher, quota };
}

/** Calls a handler the way Vercel would; resolves { status, headers, json, text, raw }. */
async function call(handler, method, url, { headers = {}, body } = {}) {
	const payload = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
	const req = Readable.from(payload ? [payload] : []);
	const jsonBody = body !== undefined && typeof body !== "string" && !Buffer.isBuffer(body);
	Object.assign(req, { method, url, headers: Object.fromEntries(Object.entries({ host: "app.test", "x-forwarded-proto": "https", "user-agent": "test/1.0", ...(jsonBody ? { "content-type": "application/json" } : {}), ...headers }).map(([k, v]) => [k.toLowerCase(), v])) });
	const out = { status: 200, headers: {}, text: "", raw: Buffer.alloc(0) };
	const res = {
		set statusCode(v) {
			out.status = v;
		},
		setHeader: (k, v) => (out.headers[k.toLowerCase()] = v),
		end: (t = "") => {
			out.raw = Buffer.isBuffer(t) ? t : Buffer.from(String(t));
			out.text = out.raw.toString("utf8");
		},
	};
	await handler(req, res);
	try {
		out.json = JSON.parse(out.text);
	} catch (_) {
		out.json = null;
	}
	return out;
}

/** A multipart form, as a browser or a script sends it. */
function form(parts, boundary = "bnd42") {
	const chunks = [];
	for (const p of parts) {
		const head = p.filename !== undefined ? `Content-Disposition: form-data; name="${p.name}"; filename="${p.filename}"\r\nContent-Type: ${p.type || "application/octet-stream"}\r\n\r\n` : `Content-Disposition: form-data; name="${p.name}"\r\n\r\n`;
		chunks.push(Buffer.from(`--${boundary}\r\n${head}`), Buffer.isBuffer(p.value) ? p.value : Buffer.from(String(p.value)), Buffer.from("\r\n"));
	}
	chunks.push(Buffer.from(`--${boundary}--\r\n`));
	return { body: Buffer.concat(chunks), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

test("the SY API: cards, files, Same Space, canvas, boxes, usage, and keys that stop", async (t) => {
	const drive = pretendDrive();
	t.mock.method(globalThis, "fetch", drive.fetcher);
	const made = await call(v1, "POST", "/api/v1?path=keys", { headers: { origin: "https://sincerely-yours-murex.vercel.app" }, body: { refresh_token: "rt-ada", access: "full" } });
	assert.equal(made.status, 201);
	const key = made.json;
	assert.equal((await call(v1, "POST", "/api/v1?path=keys", { headers: { origin: "https://evil.example" }, body: { refresh_token: "x" } })).status, 403);

	const signed = (method, path, k = key) => `Bearer ${jwt(k, method, `/api/v1/${path}`)}`;
	const api = (method, path, opts = {}) => {
		const [p, qs] = path.split("?");
		return call(v1, method, `/api/v1?path=${encodeURIComponent(p)}${qs ? `&${qs}` : ""}`, { ...opts, headers: { authorization: signed(method, p, opts.key || key), ...opts.headers } });
	};

	// Not on the person's list yet: no way in.
	assert.equal((await api("GET", "cards")).status, 401);
	const keysId = drive.put(KEYS_FILE, { keys: [{ id: key.id, name: "Test", access: "full", kind: "key", createdAt: "2026-01-01T00:00:00.000Z" }] }, { gz: true });

	const cards = [
		note("a", "Plain text is the most portable format.\n\n![p](data:image/png;base64,AAAA)", { title: "Plain text", tags: ["writing"] }),
		note("bb", "body", { article: { kind: "web", type: "article", url: "https://example.com/post", title: "A post", description: "About posts" } }),
		note("cv", "", { title: "A board", canvas: { v: 1, pages: [{ id: "p1", name: "Page 1", elements: [{ id: "e1", type: "rect" }] }], updatedAt: "2026-01-01" } }),
	];
	drive.put("sincerely-yours-volume-0001.json", { app: "sincerely-yours", kind: "volume", n: 1, notes: cards }, { gz: true });
	drive.put("sincerely-yours-backup.json", { app: "sincerely-yours", version: 2, name: "Ada", notes: [], volumes: [{ n: 1, ids: ["a", "bb", "cv"], rev: "r", bytes: 1 }], boxes: [{ id: "box", name: "Ideas", cards: ["a"], createdAt: "2026-01-01", updatedAt: "2026-01-01" }], deleted: {}, trash: [] }, { gz: true });
	// Same Space's lists, as the app keeps them: "a" is close to "bb".
	const space = packSpace(["a"], (id) => (id === "a" ? { at: "2026-03-01", all: [{ to: "bb", s: 80, parts: [70, 255, 255, 255, 255, 255, 255, 255] }] } : null));
	drive.put("sincerely-yours-space.json", space, { gz: true });

	const list = await api("GET", "cards");
	assert.equal(list.status, 200);
	assert.deepEqual(list.json.map((o) => o.id).sort(), ["a", "bb", "cv"]);
	const bb = list.json.find((o) => o.id === "bb");
	assert.equal(bb.type, "article");
	assert.equal(bb.source.url, "https://example.com/post");
	assert.equal(bb.content, undefined);
	assert.deepEqual(list.json.find((o) => o.id === "a").boxes, [{ id: "box" }]);
	assert.match(list.headers.ratelimit, /"burst";r=\d+;t=\d+/);

	const one = await api("GET", "cards/a");
	assert.equal(one.json.content.body.includes("data:image"), false);
	assert.equal((await api("GET", "cards/a/content")).text.startsWith("Plain text is"), true);
	assert.equal((await api("GET", "cards/nope")).json.type, "NotFound");
	assert.deepEqual((await api("GET", "search?q=portable")).json.matches, [{ id: "a", score: 1 }]);
	assert.equal((await api("GET", "sessions/current")).json.account.name, "Ada");
	assert.equal((await api("GET", "cards", { headers: { accept: "application/jsonl" } })).text.trim().split("\n").length, 3);
	assert.equal((await api("GET", "cards", { headers: { "user-agent": "" } })).status, 400);
	assert.equal((await api("GET", "objects")).status, 404, "the old names are gone");

	// Same Space: the nearest cards, with how close they are.
	const near = await api("GET", "cards/a/connections");
	assert.equal(near.json.ready, true);
	assert.equal(near.json.connections[0].id, "bb");
	assert.equal(near.json.connections[0].score, 0.8);
	assert.equal(near.json.connections[0].threads.meaning, 0.7);
	assert.equal((await api("GET", "cards/bb/connections")).json.ready, false);

	// A canvas is read only, and only a canvas gives one.
	assert.equal((await api("GET", "cards/cv/canvas")).json.canvas.pages[0].id, "p1");
	assert.equal((await api("GET", "cards/a/canvas")).status, 422);

	// A diagram written as code becomes a canvas card, and can be read back as code.
	const drew = await api("POST", "cards", { body: { title: "Plan", canvas: { format: "mermaid", code: "flowchart TD\n  a[Start] --> b{Done?}\n  b -->|Yes| c([End])\n  oops ~~\n" }, tags: [{ name: "plans" }] } });
	assert.equal(drew.status, 201);
	assert.equal(drew.json.type, "canvas");
	assert.equal(drew.json.title, "Plan");
	assert.equal(drew.json.warnings.length, 1);
	const board = (await api("GET", `cards/${drew.json.id}/canvas`)).json.canvas;
	assert.deepEqual(board.pages[0].elements.filter((e) => e.type === "shape").map((e) => e.shape), ["rectangle", "kite", "oval"]);
	assert.equal(board.pages[0].elements.filter((e) => e.type === "arrow").length, 2);
	const asCode = await api("GET", `cards/${drew.json.id}/canvas?format=mermaid`);
	assert.match(asCode.json.code, /^flowchart TD\n {4}a\["Start"\]/);
	assert.match((await api("GET", `cards/${drew.json.id}/canvas?format=canvas`)).json.code, /rectangle #a /);
	// Drawing on it again: what keeps its name keeps its place, and a new page can be added.
	const place = board.pages[0].elements.find((e) => e.id === "a");
	const redrawn = await api("PUT", `cards/${drew.json.id}/canvas`, { body: { format: "d2", code: "a: Begin\na -> z: go\n" } });
	assert.equal(redrawn.status, 200);
	const a2 = redrawn.json.canvas.pages[0].elements.find((e) => e.id === "a");
	assert.deepEqual([a2.x, a2.y, a2.text], [place.x, place.y, "Begin"]);
	assert.equal(redrawn.json.canvas.pages[0].elements.some((e) => e.id === "b"), false);
	const paged = await api("PUT", `cards/${drew.json.id}/canvas`, { body: { format: "mermaid", page: 2, page_name: "Ideas", code: "mindmap\n  root((Idea))\n    Why\n    How\n" } });
	assert.deepEqual(paged.json.canvas.pages.map((p) => p.name), ["Page 1", "Ideas"]);
	assert.equal((await api("GET", `cards/${drew.json.id}`)).json.type, "canvas");
	assert.equal((await api("PUT", `cards/${drew.json.id}/canvas`, { body: { format: "mermaid", page: 9, code: "flowchart TD\n a --> b" } })).status, 422);
	assert.equal((await api("PUT", "cards/a/canvas", { body: { format: "mermaid", code: "flowchart TD\n a --> b" } })).status, 422);
	assert.equal((await api("POST", "cards", { body: { canvas: { format: "mermaid", code: "hello" } } })).status, 422);
	assert.equal((await api("POST", "cards", { body: { canvas: { format: "visio", code: "x" } } })).status, 422);
	assert.equal((await api("POST", "cards", { body: { content: "x", canvas: { format: "d2", code: "a -> b" } } })).status, 400);
	const ownCode = await api("POST", "cards", { body: { canvas: { format: "canvas", code: 'page "One"\nrectangle #r x=0 y=0 w=100 h=50 text="Hi"\ntext #t x=0 y=80 text="Words"' } } });
	assert.equal(ownCode.status, 201);
	const texts = (await api("GET", `cards/${ownCode.json.id}/canvas`)).json.canvas.pages[0].elements.find((e) => e.id === "t");
	assert.ok(texts.w > 20 && texts.h > 20, "a text written without a size is given one");

	// A write waits on Drive as an op, and reads show it at once.
	const had = { ops: [...drive.files.values()].filter((f) => f.name.startsWith(OP_PREFIX)).length, cards: (await api("GET", "cards")).json.length };
	const saved = await api("POST", "cards", { body: { content: "# Idea\n\nwrite an API", tags: [{ name: "Work" }], boxes: [{ id: "box" }] } });
	assert.equal(saved.status, 201);
	assert.equal(saved.json.title, "Idea");
	assert.deepEqual(saved.json.tags, [{ name: "work" }]);
	assert.deepEqual(saved.json.boxes, [{ id: "box" }]);
	const waiting = [...drive.files.values()].filter((f) => f.name.startsWith(OP_PREFIX));
	assert.equal(waiting.length, had.ops + 2);
	assert.equal((await api("GET", "cards")).json.length, had.cards + 1);

	// A picture, sent as a form: kept as its own file, read back exactly.
	const pic = form([{ name: "content", value: "A caption" }, { name: "boxes", value: JSON.stringify([{ id: "box" }]) }, { name: "file", filename: "my photo.png", type: "text/plain", value: PNG }]);
	const up = await api("POST", "cards", { body: pic.body, headers: pic.headers });
	assert.equal(up.status, 201);
	assert.equal(up.json.files.length, 1);
	assert.equal(up.json.files[0].type, "image/png", "the bytes say PNG, not the claimed text");
	assert.equal(up.json.files[0].name, "my photo.png");
	assert.ok([...drive.files.values()].some((f) => f.name === `sy-file-${up.json.files[0].id}`), "the picture is on Drive under its file name");
	const got = await api("GET", `cards/${up.json.id}/files/${up.json.files[0].id}`);
	assert.equal(got.status, 200);
	assert.equal(got.headers["content-type"], "image/png");
	assert.equal(Buffer.compare(got.raw, PNG), 0);

	// Files that are refused: the wrong kind, too big, and a link card.
	const bad = form([{ name: "file", filename: "x.txt", type: "image/png", value: Buffer.from("just words, not a picture") }]);
	assert.equal((await api("POST", "cards", { body: bad.body, headers: bad.headers })).status, 415);
	const big = form([{ name: "file", filename: "big.pdf", type: "application/pdf", value: Buffer.concat([PDF, Buffer.alloc(4 * 1024 * 1024)]) }]);
	assert.equal((await api("POST", "cards", { body: big.body, headers: big.headers })).status, 413);
	const onLink = form([{ name: "file", filename: "doc.pdf", type: "application/pdf", value: PDF }]);
	assert.equal((await api("POST", "cards/bb/files", { body: onLink.body, headers: onLink.headers })).status, 422);
	const more = form([{ name: "file", filename: "song.mp3", type: "audio/mpeg", value: MP3 }]);
	const added = await api("POST", "cards/a/files", { body: more.body, headers: more.headers });
	assert.equal(added.status, 201);
	assert.equal(added.json.files.at(-1).kind, "audio");

	// Editing, tags, boxes, pins, delete and restore.
	const id = saved.json.id;
	assert.equal((await api("PATCH", `cards/${id}`, { body: { completed: true } })).json.completed, true);
	assert.equal((await api("PUT", `cards/${id}/content`, { body: "new words", headers: { "content-type": "text/markdown" } })).json.content.body, "new words");
	assert.equal((await api("PUT", "cards/bb/content", { body: "x", headers: { "content-type": "text/markdown" } })).status, 422);
	assert.deepEqual((await api("DELETE", `cards/${id}/tags`, { body: [{ name: "work" }] })).json.tags, []);
	assert.ok((await api("POST", `cards/${id}/pin`)).json.pinned);
	assert.equal((await api("DELETE", `cards/${id}`)).status, 204);
	assert.ok((await api("GET", `cards/${id}`)).json.deleted);
	assert.equal((await api("POST", `cards/${id}/restore`)).json.id, id);
	assert.equal((await api("POST", "boxes", { body: { name: "ideas" } })).status, 409);
	const box = await api("POST", "boxes", { body: { name: "New box", cards: [{ id: "bb" }] } });
	assert.deepEqual(box.json.cards, [{ id: "bb" }]);
	assert.equal((await api("PUT", `boxes/${box.json.id}/cards/a`)).status, 204);
	assert.equal((await api("DELETE", `boxes/${box.json.id}/cards/bb`)).status, 204);
	assert.deepEqual((await api("GET", `boxes/${box.json.id}`)).json.cards, [{ id: "a" }]);
	assert.equal((await api("GET", "cards?boxId=box")).json.length, 3);

	// Usage: what's used, and a warning when Drive is nearly full.
	const usage = await api("GET", "usage");
	assert.equal(usage.status, 200);
	assert.equal(usage.json.key.access, "full");
	assert.equal(usage.json.credits.cost.free, 0);
	assert.equal(usage.json.drive.account_limit_bytes, 1000);
	assert.equal(usage.json.warnings.length, 0);
	drive.quota.usage = "900";
	assert.match((await api("GET", "usage")).json.warnings.join(" "), /Google Drive is nearly full/);
	drive.quota.usage = "600";

	// A read-only key reads and can't write.
	const reader = (await call(v1, "POST", "/api/v1?path=keys", { headers: { origin: "https://sincerely-yours-murex.vercel.app" }, body: { refresh_token: "rt-ada", access: "read" } })).json;
	drive.files.get(keysId).body = Buffer.from(JSON.stringify({ keys: [{ id: key.id }, { id: reader.id }] }));
	drive.files.get(keysId).modifiedTime = "changed";
	assert.equal((await api("GET", "cards", { key: reader })).status, 200);
	assert.equal((await api("POST", "cards", { key: reader, body: { content: "x" } })).status, 403);
	assert.equal((await api("GET", "usage", { key: reader })).status, 200, "usage is open to a read only key");

	// Taken off the list: dead at once.
	drive.files.get(keysId).body = Buffer.from(JSON.stringify({ keys: [{ id: reader.id }] }));
	drive.files.get(keysId).modifiedTime = "changed again";
	assert.equal((await api("GET", "cards")).status, 401);

	// A locked backup can't be read by anyone but the person's devices.
	const backup = [...drive.files.values()].find((f) => f.name === "sincerely-yours-backup.json");
	backup.body = Buffer.from(JSON.stringify({ app: "sincerely-yours", locked: 1, salt: "s", iv: "i", data: "d" }));
	backup.modifiedTime = "locked";
	assert.equal((await api("GET", "cards", { key: reader })).status, 403);
});

test("the SY API reads the volume file the backup names, not an older one of the same name", async (t) => {
	const drive = pretendDrive();
	t.mock.method(globalThis, "fetch", drive.fetcher);
	const key = (await call(v1, "POST", "/api/v1?path=keys", { headers: { origin: "https://sincerely-yours-murex.vercel.app" }, body: { refresh_token: "rt-vol", access: "read" } })).json;
	drive.put(KEYS_FILE, { keys: [{ id: key.id, name: "Test", access: "read", kind: "key", createdAt: "2026-01-01T00:00:00.000Z" }] }, { gz: true });
	// The app sends a changed volume up as a new file under the same name; the old one stays a while.
	const old = [note("a", "one")];
	const now = [note("a", "one"), note("new1", "made on the phone")];
	const put = (cards) => drive.put("sincerely-yours-volume-0001.json", { app: "sincerely-yours", kind: "volume", n: 1, notes: cards }, { gz: true });
	const oldId = put(old);
	const newId = put(now);
	const backup = (fileId) => ({ app: "sincerely-yours", version: 2, name: "Ada", notes: [], volumes: [{ n: 1, ids: ["a", "new1"], rev: "r", bytes: 1, fileId }], boxes: [], deleted: {}, trash: [] });
	const backupId = drive.put("sincerely-yours-backup.json", backup(newId), { gz: true });
	const list = () => call(v1, "GET", "/api/v1?path=cards", { headers: { authorization: `Bearer ${jwt(key, "GET", "/api/v1/cards")}` } });
	assert.deepEqual((await list()).json.map((o) => o.id).sort(), ["a", "new1"]);
	// Listed first, the old copy is still not the one read.
	const files = [...drive.files.entries()];
	drive.files.clear();
	for (const [id, f] of files.reverse()) drive.files.set(id, f);
	drive.files.get(backupId).modifiedTime = "again";
	assert.deepEqual((await list()).json.map((o) => o.id).sort(), ["a", "new1"]);
	// A backup from before fileIds were kept: the newest file of that number.
	drive.files.get(backupId).body = Buffer.from(JSON.stringify(backup(undefined)));
	drive.files.get(backupId).modifiedTime = "older app";
	assert.deepEqual((await list()).json.map((o) => o.id).sort(), ["a", "new1"]);
	assert.ok(drive.files.has(oldId));
});

test("files: a picture is found under the name the app gives it, and the backup's word wins", async () => {
	const { fileIdsOf } = await import("../api/_api-drive.js");
	const files = [
		{ id: "d1", name: "sy-file-a~plain" },
		{ id: "d2", name: "sy-file-a~plain" },
		{ id: "d3", name: "sy-file-b" },
		{ id: "d4", name: "sy-file-c~0123456789abcdef01234567" },
		{ id: "d5", name: "sincerely-yours-backup.json" },
	];
	const ids = fileIdsOf(files, { a: { id: "d2", variant: "plain" }, c: { id: "d4", variant: "0123456789abcdef01234567" }, gone: { id: "d9", variant: "plain" } });
	assert.equal(ids.get("a"), "d2", "the copy the backup names, not an older one of the same name");
	assert.equal(ids.get("b"), "d3", "one the API sent up, not yet taken in");
	assert.equal(ids.has("c"), false, "a locked copy can't be read here");
	assert.equal(ids.has("gone"), false);
	assert.equal(fileIdsOf(files, null).get("a"), "d1", "with no list, a plain copy by its name");
});

test("the SY API reads card pictures the app sent up as sy-file-<id>~plain", async (t) => {
	const drive = pretendDrive();
	t.mock.method(globalThis, "fetch", drive.fetcher);
	const key = (await call(v1, "POST", "/api/v1?path=keys", { headers: { origin: "https://sincerely-yours-murex.vercel.app" }, body: { refresh_token: "rt-pics", access: "read" } })).json;
	drive.put(KEYS_FILE, { keys: [{ id: key.id, name: "Test", access: "read", kind: "key", createdAt: "2026-01-01T00:00:00.000Z" }] }, { gz: true });
	const slide = (n) => Buffer.from(`slide ${n}`);
	const refs = {};
	for (const n of [1, 2]) refs[`s${n}`] = { id: drive.put(`sy-file-s${n}~plain`, slide(n)), variant: "plain" };
	const cards = [note("car", "", { title: "Two slides", attachments: [1, 2].map((n) => ({ id: `s${n}`, name: `s${n}.png`, type: "image/png", size: 7, kind: "image" })) })];
	const vol = drive.put("sincerely-yours-volume-0001.json", { app: "sincerely-yours", kind: "volume", n: 1, notes: cards }, { gz: true });
	drive.put("sincerely-yours-backup.json", { app: "sincerely-yours", version: 2, name: "Ada", notes: [], volumes: [{ n: 1, ids: ["car"], rev: "r", bytes: 1, fileId: vol }], fileRefs: refs, boxes: [], deleted: {}, trash: [] }, { gz: true });
	const get = (path) => call(v1, "GET", `/api/v1?path=${encodeURIComponent(path)}`, { headers: { authorization: `Bearer ${jwt(key, "GET", `/api/v1/${path}`)}` } });
	for (const n of [1, 2]) {
		const got = await get(`cards/car/files/s${n}`);
		assert.equal(got.status, 200, `slide ${n}`);
		assert.equal(got.raw.toString(), `slide ${n}`);
	}
});

test("MCP: an agent signs in, lists its tools, reads, and saves a picture", async (t) => {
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
	const exchange = async (access) => {
		const granted = (await call(mcp, "POST", "/api/mcp?op=grant", { headers: app, body: { client_id: client.client_id, redirect_uri: redirect, refresh_token: "rt-ada", code_challenge: challenge, code_challenge_method: "S256", access } })).json;
		const form2 = (fields) => ({ headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
		const ask = { grant_type: "authorization_code", code: granted.code, client_id: client.client_id, redirect_uri: redirect };
		assert.equal((await call(mcp, "POST", "/api/mcp?op=token", form2({ ...ask, code_verifier: "w".repeat(50) }))).json.error, "invalid_grant");
		return { id: granted.id, ...(await call(mcp, "POST", "/api/mcp?op=token", form2({ ...ask, code_verifier: verifier }))).json };
	};
	const readOnly = await exchange("read");
	const writer = await exchange("full");
	assert.equal(readOnly.token_type, "Bearer");
	const renewed = (await call(mcp, "POST", "/api/mcp?op=token", { headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: readOnly.refresh_token }).toString() })).json;
	assert.ok(renewed.access_token.startsWith("syt_"));

	const rpc = (method, params, token = readOnly.access_token) => call(mcp, "POST", "/api/mcp", { headers: { authorization: `Bearer ${token}` }, body: { jsonrpc: "2.0", id: 7, method, params } });
	// Allowed by the person, but not on their list yet (the app adds it): still out.
	assert.equal((await rpc("initialize", {})).status, 401);
	drive.put(KEYS_FILE, { keys: [{ id: readOnly.id, name: "Claude", access: "read", kind: "agent" }, { id: writer.id, name: "Claude (write)", access: "full", kind: "agent" }] });
	drive.put("sincerely-yours-backup.json", { app: "sincerely-yours", name: "Ada", notes: [note("a", "The garden in spring", { title: "Garden" })], boxes: [], deleted: {}, trash: [] });

	const hello = (await rpc("initialize", { protocolVersion: "2025-03-26" })).json;
	assert.equal(hello.result.protocolVersion, "2025-03-26");
	assert.equal(hello.result.serverInfo.name, "sy");
	assert.equal((await call(mcp, "POST", "/api/mcp", { headers: { authorization: `Bearer ${readOnly.access_token}` }, body: { jsonrpc: "2.0", method: "notifications/initialized" } })).status, 202);

	const readTools = (await rpc("tools/list", {})).json.result.tools.map((x) => x.name);
	assert.deepEqual(readTools, ["search_cards", "get_card", "get_connections", "get_file", "show_card", "list", "get_index"], "a read only agent doesn't see writing tools");
	const writeTools = (await rpc("tools/list", {}, writer.access_token)).json.result.tools.map((x) => x.name);
	assert.deepEqual(writeTools, [...readTools, "save_card", "update_card", "delete_card", "edit_index"]);
	assert.ok(writeTools.length <= 12, "twelve tools at most");

	const found = (await rpc("tools/call", { name: "search_cards", arguments: { query: "garden" } })).json.result;
	assert.equal(found.structuredContent.results[0].id, "a");
	assert.equal(found.structuredContent.results[0].url, "https://app.test/#/note/a");
	assert.equal((await rpc("tools/call", { name: "get_card", arguments: { id: "a" } })).json.result.structuredContent.text, "The garden in spring");
	assert.equal((await rpc("tools/call", { name: "get_connections", arguments: { id: "a" } })).json.result.structuredContent.ready, false);
	const usage = (await rpc("tools/call", { name: "get_usage", arguments: {} })).json.result.structuredContent;
	assert.equal(usage.key.access, "read");
	const refused = (await rpc("tools/call", { name: "save_note", arguments: { content: "x" } })).json.result;
	assert.equal(refused.isError, true);
	assert.match(refused.content[0].text, /read only/);

	const saved = (await rpc("tools/call", { name: "save_file", arguments: { file_base64: PNG.toString("base64"), file_name: "pic.png", content: "from the agent" } }, writer.access_token)).json.result;
	assert.equal(saved.isError, undefined);
	assert.equal(saved.structuredContent.files[0].type, "image/png");
	assert.ok([...drive.files.values()].some((f) => f.name.startsWith("sy-file-")));
	assert.equal((await rpc("nope", {})).json.error.code, -32601);

	// An agent draws a mind map as a canvas card, reads it back as code, and draws on it again.
	// draw_canvas and get_canvas are no longer listed, but still answer by name.
	const drawn = (await rpc("tools/call", { name: "draw_canvas", arguments: { format: "mermaid", code: "mindmap\n  root((Idea))\n    Why\n    How\n", title: "Map" } }, writer.access_token)).json.result;
	assert.equal(drawn.structuredContent.type, "canvas");
	assert.equal(drawn.structuredContent.title, "Map");
	const asCode = (await rpc("tools/call", { name: "get_canvas", arguments: { id: drawn.structuredContent.id, format: "mermaid" } }, writer.access_token)).json.result;
	assert.match(asCode.structuredContent.code, /^mindmap\n {2}root\(\("Idea"\)\)/);
	const more = (await rpc("tools/call", { name: "draw_canvas", arguments: { id: drawn.structuredContent.id, format: "mermaid", code: `${asCode.structuredContent.code}    extra[When]\n` } }, writer.access_token)).json.result;
	assert.equal(more.structuredContent.canvas.pages[0].elements.filter((e) => e.type === "shape").length, 4);
});

test("MCP show_card: shows the card as a short confirmation and fields, with a picture link that loads", async (t) => {
	// Two Google accounts: the caller's (rt-show), and another person's (rt-show-other) with a card the caller must not see.
	const mine = pretendDrive();
	const theirs = pretendDrive();
	t.mock.method(globalThis, "fetch", (url, init = {}) => {
		const auth = (init.headers && init.headers.Authorization) || "";
		return auth === "Bearer at-rt-show-other" ? theirs.fetcher(url, init) : mine.fetcher(url, init);
	});
	const app = { origin: "https://sincerely-yours-murex.vercel.app" };
	const redirect = "https://claude.ai/api/mcp/auth_callback";
	const client = (await call(mcp, "POST", "/api/mcp?op=register", { body: { client_name: "Claude", redirect_uris: [redirect] } })).json;
	const verifier = "v".repeat(50);
	const challenge = createHash("sha256").update(verifier).digest("base64url");
	const signIn = async (rt) => {
		const granted = (await call(mcp, "POST", "/api/mcp?op=grant", { headers: app, body: { client_id: client.client_id, redirect_uri: redirect, refresh_token: rt, code_challenge: challenge, code_challenge_method: "S256", access: "read" } })).json;
		const tokens = (await call(mcp, "POST", "/api/mcp?op=token", { headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: granted.code, client_id: client.client_id, redirect_uri: redirect, code_verifier: verifier }).toString() })).json;
		return { id: granted.id, token: tokens.access_token };
	};
	const caller = await signIn("rt-show");
	const restKey = auth.makeKey("rt-show", "read");
	mine.put(KEYS_FILE, { keys: [{ id: caller.id, name: "Claude", access: "read", kind: "agent" }, { id: restKey.id, name: "Reader", access: "read", kind: "key" }] });

	// A key made before kinds were sealed in looks just like a refresh token
	// made then. Passed off as one, it is swapped for an access token; but the
	// list says the grant is a key, so the token is turned away.
	const oldSeal = (data) => {
		const k = createHash("sha256").update(`sincerely-yours:seal:${process.env.GOOGLE_CLIENT_SECRET}`).digest();
		const iv = Buffer.alloc(12, 7);
		const c = createCipheriv("aes-256-gcm", k, iv);
		const body = Buffer.concat([c.update(JSON.stringify(data), "utf8"), c.final()]);
		return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
	};
	const oldKid = oldSeal({ id: restKey.id, rt: "rt-show", access: "read" });
	const hello = (token) => call(mcp, "POST", "/api/mcp", { headers: { authorization: `Bearer ${token}` }, body: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} } });
	assert.equal((await hello(`syt_${oldKid}`)).status, 401, "an old key id is not an access token");
	const swapped = (await call(mcp, "POST", "/api/mcp?op=token", { headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: `syr_${oldKid}` }).toString() })).json;
	if (swapped.access_token) assert.equal((await hello(swapped.access_token)).status, 401, "an old key id is not a refresh token");
	assert.equal((await hello(`sy_${oldKid}:${restKey.secret}`)).status, 200, "an old key still works with its secret");
	assert.equal((await hello(caller.token)).status, 200);

	const PHOTO = Buffer.concat([PNG, Buffer.alloc(50, 9)]);
	const large = await photoFixture();
	mine.put("sincerely-yours-backup.json", {
		app: "sincerely-yours",
		name: "Ada",
		notes: [
			note("pic", "A sunset over the bay, shot from the pier at dusk.", { title: "Sunset", attachments: [{ id: "ph1", name: "sunset.png", type: "image/png", size: PHOTO.length, kind: "image" }] }),
			note("words", "Plain words, no picture here.", { title: "Just text", tags: ["notes"] }),
			note("huge", "A picture that is over the limit.", { title: "Huge", attachments: [{ id: "big1", name: "big.png", type: "image/png", size: 3.5 * 1024 * 1024, kind: "image" }] }),
			note("large", "A large photo with a compact sharing copy.", { title: "Large photo", attachments: [{ id: "large1", name: "large.png", type: "image/png", size: large.length, kind: "image" }] }),
		],
		boxes: [],
		deleted: {},
		trash: [],
	}, { gz: true });
	mine.put("sy-file-ph1", PHOTO);
	mine.put("sy-file-big1", Buffer.concat([PNG, Buffer.alloc(3.5 * 1024 * 1024, 3)]));
	mine.put("sy-file-large1", large);
	theirs.put(KEYS_FILE, { keys: [] });
	theirs.put("sincerely-yours-backup.json", { app: "sincerely-yours", name: "Someone else", notes: [note("secret", "Private words the caller must never see.", { title: "Private", attachments: [{ id: "sp1", name: "p.png", type: "image/png", size: PNG.length, kind: "image" }] })], boxes: [], deleted: {}, trash: [] });
	theirs.put("sy-file-sp1", PNG);

	const rpc = (params) => call(mcp, "POST", "/api/mcp", { headers: { authorization: `Bearer ${caller.token}` }, body: { jsonrpc: "2.0", id: 3, method: "tools/call", params } });
	const show = async (id) => (await rpc({ name: "show_card", arguments: { id } })).json.result;

	// The tool is listed next to get_file, and says it displays the card.
	const listed = (await call(mcp, "POST", "/api/mcp", { headers: { authorization: `Bearer ${caller.token}` }, body: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} } })).json.result.tools;
	const names = listed.map((x) => x.name);
	assert.equal(names[names.indexOf("get_file") + 1], "show_card");
	assert.match(listed.find((x) => x.name === "show_card").description, /Displays a card in the chat/);

	// A card with a picture: a short confirmation as the text, the fields, and a picture link.
	const withPic = await show("pic");
	assert.equal(withPic.isError, undefined);
	assert.equal(withPic.content.length, 1);
	assert.deepEqual(withPic.content[0], { type: "text", text: "Rendered Sunset" });
	assert.equal(withPic.content[0].text.includes(PHOTO.toString("base64").slice(0, 40)), false, "no image bytes in the text");
	const card = withPic.structuredContent;
	assert.equal(card.title, "Sunset");
	assert.match(card.summary, /^A sunset over the bay/);
	assert.equal(card.link, "https://app.test/#/note/pic");
	assert.equal(card.picture.type, "image/png");
	assert.match(card.picture.url, /^https:\/\/app\.test\/mcp\?op=picture&t=syp_/);
	assert.ok(Date.parse(card.picture.expires_at) > Date.now());
	// The chat loads the link with no bearer token, and gets the picture's own bytes.
	const loaded = await call(mcp, "GET", card.picture.url.replace("/mcp?", "/api/mcp?"));
	assert.equal(loaded.status, 200);
	assert.equal(loaded.headers["content-type"], "image/png");
	assert.equal(Buffer.compare(loaded.raw, PHOTO), 0);
	// The link carries no refresh token: the account's long-lived key is not in it.
	assert.equal(card.picture.url.includes("rt-show"), false);

	// A card without a picture: text and fields only.
	const plain = await show("words");
	assert.deepEqual(plain.content, [{ type: "text", text: "Rendered Just text" }]);
	assert.equal(plain.structuredContent.picture, null);
	assert.equal(plain.structuredContent.link, "https://app.test/#/note/words");

	// An invalid large image cannot be prepared; the card still shows with a note.
	const huge = await show("huge");
	assert.deepEqual(huge.content, [{ type: "text", text: "Rendered Huge" }]);
	assert.equal(huge.structuredContent.picture, null);
	assert.match(huge.structuredContent.note, /too big to show/);
	assert.equal(huge.structuredContent.link, "https://app.test/#/note/huge");

	// Large valid originals can show in chat and travel through either API as compact copies.
	const compact = (await show("large")).structuredContent.picture;
	assert.ok(compact.size < 2 * 1024 * 1024);
	const smallPicture = await call(mcp, "GET", compact.url);
	assert.equal(smallPicture.status, 200);
	assert.equal((await sharp(smallPicture.raw).metadata()).width, 2560);
	const file = (await rpc({ name: "get_file", arguments: { card_id: "large", file_id: "large1", optimized: true } })).json.result;
	assert.equal(file.isError, undefined);
	assert.equal(file.structuredContent.optimized, true);
	assert.equal(file.structuredContent.original_size, large.length);
	assert.deepEqual(Buffer.from(file.structuredContent.base64, "base64"), smallPicture.raw);
	const path = "/api/v1/cards/large/files/large1";
	const read = (query = "") => call(v1, "GET", `${path}${query}`, { headers: { authorization: `Bearer ${jwt(restKey, "GET", path)}` } });
	assert.equal((await read()).status, 422, "an oversized original still respects the ordinary download limit");
	const restCopy = await read("?optimized=1");
	assert.equal(restCopy.status, 200);
	assert.equal(restCopy.headers["x-image-optimized"], "true");
	assert.equal(Number(restCopy.headers["x-original-size"]), large.length);
	assert.equal(restCopy.headers["content-type"], compact.type);
	assert.deepEqual(restCopy.raw, smallPicture.raw);
	assert.equal((await read("?optimized=true")).status, 200);
	assert.ok([...mine.files.values()].some((f) => f.name === "sy-file-large1" && f.body.equals(large)), "Drive retains the original bytes");

	// A card that doesn't exist: an error the model can read.
	const missing = await show("no-such-card");
	assert.equal(missing.isError, true);
	assert.match(missing.content[0].text, /No card matches that ID\. Short IDs must be at least 6 characters\./);

	// A card in someone else's backup: not found, and nothing of it leaks.
	const theirsCard = await show("secret");
	assert.equal(theirsCard.isError, true);
	assert.equal(JSON.stringify(theirsCard).includes("Private"), false);

	// A picture link that has run out, or was changed, gives nothing.
	const expired = auth.seal("syp_", { d: "x", t: "y", ty: "image/png", exp: Math.floor(Date.now() / 1000) - 5 });
	assert.equal((await call(mcp, "GET", `/api/mcp?op=picture&t=${expired}`)).status, 404);
	assert.equal((await call(mcp, "GET", `/api/mcp?op=picture&t=${card.picture.url.split("t=")[1].slice(0, -2)}xx`)).status, 404);
	assert.equal((await call(mcp, "POST", `/api/mcp?op=picture&t=${expired}`)).status, 405);
});

test("a card that mentions a color is still a card on the server, where there is no page", () => {
	const { toCard } = objects;
	const note = { id: "c1", title: "", body: "# Brand\n\n| Token | Value |\n| --- | --- |\n| Primary | #1A73E8 |\n\nWords around the table.\n\nMore words.\n\nThe end.", createdAt: "2026-11-13T00:00:00Z" };
	assert.equal(toCard(note, []).type, "note");
	assert.equal(search([note], [], "type:note").length, 1);
	const palette = { id: "c2", title: "", body: "#1A73E8, #FFCC00\n\n- \\#000000", createdAt: "2026-11-13T00:00:00Z" };
	assert.equal(toCard(palette, []).type, "palette");
});

/* ---- card IDs: full, short and ambiguous ------------------------------------------ */

const FULL = "2ce3b80e-5a8a-44fc-a9c8-0b9467cf2783";
const TWIN_A = "b659ef49-1111-4aaa-8aaa-000000000001";
const TWIN_B = "b659ef49-2222-4bbb-8bbb-000000000002";
const idMind = () => ({
	notes: [note(FULL, "Words", { title: "Full one" }), note(TWIN_A, "One", { title: "Twin A" }), note(TWIN_B, "Two", { title: "Twin B" }), note("legacy", "An id from before UUIDs")],
	boxes: [],
	trash: [{ note: note("9d8c7b6a-0000-4000-8000-000000000009", "Gone", { title: "Trashed" }), trashedAt: "2026-02-01T00:00:00.000Z" }],
	deleted: {},
});
const { resolveCardId } = await import("../api/_api-core.js");
const NOT_FOUND = /^No card matches that ID\. Short IDs must be at least 6 characters\.$/;

test("card ids: a full id is used as it is", () => {
	const mind = idMind();
	assert.equal(resolveCardId(mind, FULL), FULL);
	assert.equal(resolveCardId(mind, FULL.toUpperCase()), FULL);
	assert.equal(resolveCardId(mind, "legacy"), "legacy", "an id from before UUIDs still works");
});

test("card ids: a short id finds the one card it starts", () => {
	const mind = idMind();
	assert.equal(resolveCardId(mind, "2ce3b80e"), FULL);
	assert.equal(resolveCardId(mind, "2ce3b8"), FULL, "six characters are enough");
	assert.equal(resolveCardId(mind, "2CE3B80E5A8A"), FULL, "longer, any case, dashes left out");
	assert.equal(resolveCardId(mind, "9d8c7b6a"), "9d8c7b6a-0000-4000-8000-000000000009", "a card in the trash counts");
});

test("card ids: a short id under six characters is not found", () => {
	const mind = idMind();
	for (const id of ["2ce3b", "2c", "", undefined]) assert.throws(() => resolveCardId(mind, id), (e) => e.status === 404 && NOT_FOUND.test(e.message));
});

test("card ids: a short id more than one card starts is ambiguous, and lists them", () => {
	assert.throws(
		() => resolveCardId(idMind(), "b659ef49"),
		(e) => e.status === 409 && e.type === "Ambiguous" && /^Ambiguous ID/.test(e.message) && e.message.includes(`${TWIN_A} ("Twin A")`) && e.message.includes(`${TWIN_B} ("Twin B")`),
	);
	assert.equal(resolveCardId(idMind(), "b659ef491"), TWIN_A, "one more character settles it");
});

test("card ids: an unknown id is not found", () => {
	const mind = idMind();
	for (const id of ["abcdef12", "00000000-0000-4000-8000-000000000000", "not-hex-at-all", "zzzzzzzz"]) assert.throws(() => resolveCardId(mind, id), (e) => e.status === 404 && NOT_FOUND.test(e.message));
});

test("MCP: short ids work in every card tool, and cards come back with them", async (t) => {
	const drive = pretendDrive();
	t.mock.method(globalThis, "fetch", drive.fetcher);
	const app = { origin: "https://sincerely-yours-murex.vercel.app" };
	const redirect = "https://claude.ai/api/mcp/auth_callback";
	const client = (await call(mcp, "POST", "/api/mcp?op=register", { body: { client_name: "Claude", redirect_uris: [redirect] } })).json;
	const verifier = "v".repeat(50);
	const challenge = createHash("sha256").update(verifier).digest("base64url");
	const granted = (await call(mcp, "POST", "/api/mcp?op=grant", { headers: app, body: { client_id: client.client_id, redirect_uri: redirect, refresh_token: "rt-ids", code_challenge: challenge, code_challenge_method: "S256", access: "full" } })).json;
	const token = (await call(mcp, "POST", "/api/mcp?op=token", { headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: granted.code, client_id: client.client_id, redirect_uri: redirect, code_verifier: verifier }).toString() })).json.access_token;
	drive.put(KEYS_FILE, { keys: [{ id: granted.id, name: "Claude", access: "full", kind: "agent" }] });
	const ZIPPED = "5e5e5e5e-0000-4000-8000-000000000005";
	drive.put("sincerely-yours-backup.json", {
		app: "sincerely-yours",
		name: "Ada",
		notes: [
			note(FULL, "See \\[\\[b659ef49\\]\\] for more.", { title: "Links out" }),
			note(TWIN_A, "One", { title: "Twin A" }),
			note(TWIN_B, "Two", { title: "Twin B" }),
			note(ZIPPED, "", { attachments: [{ id: "z1", name: "plans.zip", type: "application/zip", size: 10, kind: "file" }] }),
		],
		boxes: [{ id: "bx", name: "Box", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", noteIds: [] }],
		deleted: {},
		trash: [],
	});
	const tool = async (name, args) => (await call(mcp, "POST", "/api/mcp", { headers: { authorization: `Bearer ${token}` }, body: { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name, arguments: args } } })).json.result;

	// Read by the short id, the way [[2ce3b80e]] names it; the full id still works.
	const card = (await tool("get_card", { id: "2ce3b80e" })).structuredContent;
	assert.equal(card.id, FULL);
	assert.equal(card.short_id, "2ce3b80e");
	assert.equal(card.text, "See [[b659ef49]] for more.", "an old escaped link reads as a real wikilink");
	assert.equal((await tool("get_card", { id: FULL })).structuredContent.id, FULL);

	const short = await tool("get_card", { id: "2ce3b" });
	assert.equal(short.isError, true);
	assert.equal(short.content[0].text, "No card matches that ID. Short IDs must be at least 6 characters.");
	const twins = await tool("get_card", { id: "b659ef49" });
	assert.equal(twins.isError, true);
	assert.match(twins.content[0].text, /Ambiguous ID/);
	assert.ok(twins.content[0].text.includes("Twin A") && twins.content[0].text.includes("Twin B"));
	assert.equal((await tool("get_card", { id: "abcdef12" })).content[0].text, "No card matches that ID. Short IDs must be at least 6 characters.");

	// Lists and searches carry both ids.
	const listed = (await tool("list_cards", {})).structuredContent.cards;
	assert.ok(listed.every((c) => c.short_id === c.id.slice(0, 8)));
	assert.equal(listed.find((c) => c.id === FULL).excerpt, "See [[b659ef49]] for more.");
	assert.equal((await tool("search_cards", { query: "links" })).structuredContent.results[0].short_id, "2ce3b80e");

	// A card that only holds a file is a "file", called by its file's name.
	const zipped = listed.find((c) => c.id === ZIPPED);
	assert.equal(zipped.type, "file");
	assert.equal(zipped.title, "plans.zip");

	// Every other tool that takes a card takes its short id too.
	assert.equal((await tool("show_card", { id: "2ce3b80e" })).structuredContent.id, FULL);
	assert.equal((await tool("get_connections", { id: "2ce3b80e" })).structuredContent.card.id, FULL);
	assert.equal((await tool("get_file", { card_id: "5e5e5e5e", file_id: "z1" })).content[0].text.includes("No file"), true, "the card is found; its file isn't on this Drive");
	assert.equal((await tool("update_card", { id: "2ce3b80e", title: "Renamed" })).structuredContent.title, "Renamed");
	assert.deepEqual((await tool("add_to_box", { box_id: "bx", id: "2ce3b80e" })).structuredContent.cards, [{ id: FULL }]);
	assert.deepEqual((await tool("remove_from_box", { box_id: "bx", id: "2ce3b80e" })).structuredContent.cards, []);
	assert.equal((await tool("delete_card", { id: "2ce3b80e" })).structuredContent.deleted, true);
	assert.equal((await tool("restore_card", { id: "2ce3b80e" })).structuredContent.id, FULL);

	// A saved note links with [[short_id]], kept as written; the save gives both ids.
	const made = (await tool("save_note", { content: "Back to [[2ce3b80e]]" })).structuredContent;
	assert.equal(made.short_id, made.id.slice(0, 8));
	assert.equal((await tool("get_card", { id: made.short_id })).structuredContent.text, "Back to [[2ce3b80e]]");
});

test("ops: notes on a card are put in order, copied in, and deleted with their card when asked", () => {
	const mind = { notes: [note("p", "Trip"), note("c1", "Beach", { parentId: "p", childOrder: 1 }), note("c2", "Food", { parentId: "p", childOrder: 2 }), note("c3", "Ride", { parentId: "p", childOrder: 3 }), note("q", "Other")], boxes: [], trash: [], deleted: {} };
	const kids = (out, id) => out.notes.filter((n) => n.parentId === id).sort((a, b) => a.childOrder - b.childOrder).map((n) => n.id);
	const ordered = applyOps(mind, [op(1, "order", { noteId: "c3", to: 0 })]);
	assert.deepEqual(kids(ordered, "p"), ["c3", "c1", "c2"]);
	// A copy goes in as the last note, with its own id; the card itself stays.
	const copied = applyOps(mind, [op(1, "copy", { noteId: "q", newId: "q2", parentId: "p" }), op(2, "copy", { noteId: "q", newId: "q2", parentId: "p" })]);
	assert.deepEqual(kids(copied, "p"), ["c1", "c2", "c3", "q2"]);
	assert.equal(copied.notes.find((n) => n.id === "q").parentId, undefined);
	assert.equal(copied.notes.find((n) => n.id === "q2").body, "Other");
	// A note can't hold a copy: one level only.
	assert.equal(applyOps(mind, [op(1, "copy", { noteId: "q", newId: "q3", parentId: "c1" })]).notes.some((n) => n.id === "q3"), false);
	// Deleted: its notes stay as cards, unless they go too.
	const kept = applyOps(mind, [op(1, "delete", { noteId: "p" })]);
	assert.deepEqual(kept.notes.map((n) => n.id).sort(), ["c1", "c2", "c3", "q"]);
	assert.ok(kept.notes.every((n) => !n.parentId));
	const gone = applyOps(mind, [op(1, "delete", { noteId: "p", withNotes: true })]);
	assert.deepEqual(gone.notes.map((n) => n.id), ["q"]);
	assert.deepEqual(gone.trash.map((e) => e.note.id).sort(), ["c1", "c2", "c3", "p"]);
	assert.ok(["p", "c1", "c2", "c3"].every((id) => gone.deleted[id]));
});

test("ops: Indexes are made, changed, filled, ordered and deleted, and a shelf becomes its Index first", () => {
	const at = "2026-01-01T00:00:00.000Z";
	const mind = {
		notes: [note("a", "one", { tags: ["travel"] }), note("b", "two", { tags: ["trip-rome"] }), note("c", "three", { tags: ["travel", "private"] })],
		boxes: [{ id: "bx", name: "Reading", cards: ["b"], createdAt: at, updatedAt: at }],
		indexes: [],
		trash: [],
		deleted: {},
	};
	const made = applyOps(mind, [op(1, "index.create", { index: { id: "ix", name: "Travel", note: "Places", about: { tag: "travel" }, follow: true } })]);
	assert.equal(made.indexesChanged, true);
	const travel = made.indexes.find((x) => x.id === "ix");
	// The Smart Indexer takes what fits now, never a private card.
	assert.deepEqual(travel.entries.map((e) => e.id), ["a"]);
	assert.equal(travel.note, "Places");
	assert.equal(travel.follow, true);
	// The shelf was merged as the app merges it, so an op can name it.
	assert.ok(made.indexes.some((x) => x.id === "box-bx" && x.name === "Reading"));

	const next = applyOps(made, [
		op(2, "index.create", { index: { id: "sub", name: "Rome" }, intoId: "ix" }),
		op(3, "index.add", { indexId: "ix", kind: "note", itemId: "b" }),
		op(4, "index.add", { indexId: "sub", kind: "index", itemId: "ix" }),
		op(5, "index.update", { indexId: "ix", name: "Trips", pinned: true, sort: { by: "name", dir: "asc" }, about: { pattern: "^trip-" } }),
		op(6, "index.move", { indexId: "ix", kind: "note", itemId: "a", to: 0 }),
	]);
	const trips = next.indexes.find((x) => x.id === "ix");
	assert.equal(trips.name, "Trips");
	assert.ok(trips.pinnedAt);
	assert.deepEqual(trips.about, { pattern: "^trip-" });
	assert.equal(next.indexes.find((x) => x.id === "sub").entries.length, 0, "an Index never goes inside itself");
	// Moved by hand: it turns to My order, sections first, then the card put first among the rest.
	assert.equal(trips.sort.by, "manual");
	assert.deepEqual(trips.entries.map((e) => e.id), ["a", "sub", "b"]);

	const removed = applyOps(next, [op(7, "index.remove", { indexId: "ix", kind: "note", itemId: "b" }), op(8, "index.delete", { indexId: "sub" })]);
	const left = removed.indexes.find((x) => x.id === "ix");
	// The deleted section's pointer stays, unseen: a delete undone on another device finds its place again.
	assert.deepEqual(left.entries.map((e) => e.id), ["a", "sub"]);
	assert.deepEqual(left.skip, ["b"], "the Smart Indexer won't add it back");
	assert.equal(removed.indexes.some((x) => x.id === "sub"), false);
	assert.equal(removed.deleted.sub, "2026-02-08T00:00:00.000Z");
	assert.equal(removed.marksChanged, true);
	assert.equal(removed.notes.length, 3, "an Index never takes a card with it");
	// Deleted, it isn't made again by the same op sent twice.
	assert.equal(applyOps(removed, [op(9, "index.create", { index: { id: "sub", name: "Rome" } })]).indexes.some((x) => x.id === "sub"), false);
});

test("MCP: twelve tools at most; nested cards and Indexes read and change by the app's rules", async (t) => {
	const drive = pretendDrive();
	t.mock.method(globalThis, "fetch", drive.fetcher);
	const app = { origin: "https://sincerely-yours-murex.vercel.app" };
	const redirect = "https://claude.ai/api/mcp/auth_callback";
	const client = (await call(mcp, "POST", "/api/mcp?op=register", { body: { client_name: "Claude", redirect_uris: [redirect] } })).json;
	const verifier = "v".repeat(50);
	const challenge = createHash("sha256").update(verifier).digest("base64url");
	const granted = (await call(mcp, "POST", "/api/mcp?op=grant", { headers: app, body: { client_id: client.client_id, redirect_uri: redirect, refresh_token: "rt-nest", code_challenge: challenge, code_challenge_method: "S256", access: "full" } })).json;
	const token = (await call(mcp, "POST", "/api/mcp?op=token", { headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: granted.code, client_id: client.client_id, redirect_uri: redirect, code_verifier: verifier }).toString() })).json.access_token;
	drive.put(KEYS_FILE, { keys: [{ id: granted.id, name: "Claude", access: "full", kind: "agent" }] });
	const at = "2026-01-01T00:00:00.000Z";
	drive.put("sincerely-yours-backup.json", {
		app: "sincerely-yours",
		name: "Ada",
		notes: [note("trip", "Hawaii", { title: "Trip to Hawaii" }), note("beach", "Sand", { title: "Beach day", parentId: "trip", childOrder: 1 }), note("solo", "Alone", { title: "Solo", tags: ["private"] })],
		boxes: [{ id: "bx", name: "Reading", cards: ["solo"], createdAt: at, updatedAt: at }],
		indexes: [{ id: "ix1", name: "Summer", entries: [{ kind: "note", id: "trip", addedAt: at, by: "you" }], createdAt: at, updatedAt: at }],
		deleted: {},
		trash: [],
	});
	const rpc = async (method, params) => (await call(mcp, "POST", "/api/mcp", { headers: { authorization: `Bearer ${token}` }, body: { jsonrpc: "2.0", id: 4, method, params } })).json;
	const tool = async (name, args) => (await rpc("tools/call", { name, arguments: args })).result;

	const tools = (await rpc("tools/list", {})).result.tools;
	assert.ok(tools.length <= 12);
	assert.equal(tools.find((x) => x.name === "edit_index").annotations.readOnlyHint, false);

	// Reading: a card's notes, a note's card, its Indexes, and the note under its card in search.
	const trip = (await tool("get_card", { id: "trip" })).structuredContent;
	assert.deepEqual(trip.notes.map((n) => [n.id, n.number]), [["beach", 1]]);
	assert.deepEqual(trip.in_index, [{ id: "ix1", name: "Summer" }]);
	const beach = (await tool("get_card", { id: "beach" })).structuredContent;
	assert.equal(beach.parent.id, "trip");
	const hit = (await tool("search_cards", { query: "sand" })).structuredContent.results[0];
	assert.deepEqual([hit.id, hit.on_card.title], ["beach", "Trip to Hawaii"]);
	assert.equal((await tool("search_cards", {})).structuredContent.total, 3, "no query lists the newest");
	assert.deepEqual((await tool("search_cards", { index: "summer" })).structuredContent.results.map((r) => r.id), ["trip"]);

	// The box reads as the Index it becomes; list names every Index.
	const listed = (await tool("list", { what: "indexes" })).structuredContent.indexes;
	assert.deepEqual(listed.map((x) => x.name).sort(), ["Reading", "Summer"]);
	const reading = (await tool("get_index", { index: "Reading" })).structuredContent;
	assert.equal(reading.id, "box-bx");
	assert.deepEqual(reading.entries.map((e) => [e.id, !!e.private]), [["solo", true]]);
	assert.equal((await tool("list", { what: "tags" })).structuredContent.tags.length, 1);
	assert.ok((await tool("list", { what: "usage" })).structuredContent.credits);

	// Create, update: a new note on the card, a copy in, and its place changed.
	const added = (await tool("save_card", { content: "Waves", title: "Surf", parent: "trip", index: "Summer" })).structuredContent;
	assert.equal(added.parent.id, "trip");
	assert.deepEqual(added.in_index, [{ id: "ix1", name: "Summer" }]);
	const copy = (await tool("save_card", { copy_of: "solo", parent: "trip" })).structuredContent;
	assert.equal(copy.parent.number, 3);
	await tool("update_card", { id: copy.id, position: 1 });
	assert.deepEqual((await tool("get_card", { id: "trip" })).structuredContent.notes.map((n) => n.title), ["Solo", "Beach day", "Surf"]);
	const twoKinds = await tool("save_card", { content: "x", url: "https://example.com" });
	assert.equal(twoKinds.isError, true);
	const deep = await tool("save_card", { content: "x", parent: "beach" });
	assert.equal(deep.isError, true);
	assert.match(deep.content[0].text, /note on another card/);

	// Indexes: made as a section, filled, moved, renamed, then deleted alone.
	const rome = (await tool("edit_index", { action: "create", name: "Rome", inside: "Summer", cards: ["solo"] })).structuredContent;
	assert.equal(rome.inside[0].name, "Summer");
	await tool("edit_index", { action: "add", index: "Rome", card: "trip" });
	const moved = (await tool("edit_index", { action: "move", index: "Rome", card: "trip", position: 1 })).structuredContent;
	assert.deepEqual(moved.entries.map((e) => e.id), ["trip", "solo"]);
	assert.equal(moved.sort.by, "my_order");
	const smart = (await tool("edit_index", { action: "update", index: "Rome", name: "Roma", pinned: true, smart_indexer: { tag: "travel", on: true } })).structuredContent;
	assert.deepEqual([smart.name, smart.pinned, smart.smart_indexer.follows], ["Roma", true, "#travel"]);
	assert.equal((await tool("edit_index", { action: "add", index: "Summer", section: "Summer" })).isError, true, "an Index never goes inside itself");
	const gone = (await tool("edit_index", { action: "delete", index: "Roma" })).structuredContent;
	assert.equal(gone.deleted, true);
	assert.equal((await tool("get_index", { index: "Summer" })).structuredContent.sections, 0);

	// Delete: the card's notes go too only when asked; restore brings the card back.
	const out = (await tool("delete_card", { id: "trip", notes: "delete" })).structuredContent;
	assert.deepEqual([out.deleted, out.notes, out.notes_kept], [true, 3, 0]);
	assert.equal((await tool("get_card", { id: "beach" })).structuredContent.metadata.deleted !== undefined, true);
	assert.equal((await tool("delete_card", { id: "trip", restore: true })).structuredContent.id, "trip");

	// Every change waits on Drive as an op for the app.
	assert.ok([...drive.files.values()].filter((f) => f.name.startsWith(OP_PREFIX)).length >= 10);
	// The old names still answer, and say what to use instead and until when.
	const old = await tool("list_tags", {});
	assert.equal(old.isError, undefined);
	assert.deepEqual(old.structuredContent.deprecated, { use: 'list with what: "tags"', ends: "2027-03-08" });
	assert.match(old.content[1].text, /old name and stops working on 2027-03-08/);
});

test("MCP: an old tool name says what replaced it, and stops on its end date", async () => {
	const { oldToolNotice, OLD_TOOLS_END } = await import("../api/mcp.js");
	const before = oldToolNotice("save_note", Date.parse("2027-01-01T00:00:00Z"));
	assert.deepEqual([before.use, before.retired], ["save_card with content", false]);
	const after = oldToolNotice("save_note", Date.parse(`${OLD_TOOLS_END}T00:00:01Z`));
	assert.equal(after.retired, true);
	assert.match(after.text, /^save_note was retired on 2027-03-08\. Use save_card with content\.$/);
	assert.equal(oldToolNotice("save_card"), null, "a listed tool is never old");
	assert.equal(oldToolNotice("get_file"), null, "kept tools aren't old");
});

test("MCP: an AI's edit keeps smart tables smart, keeps pasted pictures, and puts files in cells", async (t) => {
	const { encodeSmart, decodeSmart } = await import("../src/models/smart-table.js");
	const { tablesIn } = await import("../src/models/smart-table-text.js");
	const drive = pretendDrive();
	t.mock.method(globalThis, "fetch", drive.fetcher);
	const app = { origin: "https://sincerely-yours-murex.vercel.app" };
	const redirect = "https://claude.ai/api/mcp/auth_callback";
	const client = (await call(mcp, "POST", "/api/mcp?op=register", { body: { client_name: "Claude", redirect_uris: [redirect] } })).json;
	const verifier = "w".repeat(50);
	const challenge = createHash("sha256").update(verifier).digest("base64url");
	const granted = (await call(mcp, "POST", "/api/mcp?op=grant", { headers: app, body: { client_id: client.client_id, redirect_uri: redirect, refresh_token: "rt-table", code_challenge: challenge, code_challenge_method: "S256", access: "full" } })).json;
	const token = (await call(mcp, "POST", "/api/mcp?op=token", { headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: granted.code, client_id: client.client_id, redirect_uri: redirect, code_verifier: verifier }).toString() })).json.access_token;
	drive.put(KEYS_FILE, { keys: [{ id: granted.id, name: "Claude", access: "full", kind: "agent" }] });
	const pic = "data:image/png;base64,iVBORw0KGgoAAAA=";
	const code = encodeSmart({ cols: [{ type: "text" }, { type: "checkbox" }, { type: "file" }] });
	const body = `Plan ![sky](${pic})\n\n| Task | Done | Proof |\n| --- | --- | --- |\n| Rent | \\[x\\] |  |\n\n{: smart=${code}}`;
	drive.put("sincerely-yours-backup.json", { app: "sincerely-yours", name: "Ada", notes: [note("budget", body, { title: "Budget" })], boxes: [], deleted: {}, trash: [] });
	const rpc = async (method, params) => (await call(mcp, "POST", "/api/mcp", { headers: { authorization: `Bearer ${token}` }, body: { jsonrpc: "2.0", id: 5, method, params } })).json;
	const tool = async (name, args) => (await rpc("tools/call", { name, arguments: args })).result;

	// Read: the picture as a short place, the smart table's columns by name.
	const read = (await tool("get_card", { id: "budget" })).structuredContent;
	assert.match(read.text, /!\[sky\]\(#picture-1\)/);
	assert.equal(read.text.includes("base64"), false);
	assert.deepEqual(read.tables[0].columns.map((c) => [c.name, c.type]), [["Task", "text"], ["Done", "checkbox"], ["Proof", "file"]]);

	// Written back without the setup line, with a new row and a picture and a PDF in the File column.
	const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#0a7" } }).png().toBuffer();
	const text = "Plan ![sky](#picture-1)\n\n| Task | Done | Proof |\n| --- | --- | --- |\n| Rent | [x] | [bill.png](#new-file-1) |\n| Food | [ ] | [receipt.pdf](#new-file-2) |";
	const files = [{ file_base64: png.toString("base64"), file_name: "bill.png" }, { file_base64: PDF.toString("base64"), file_name: "receipt.pdf" }];
	const out = await tool("update_card", { id: "budget", content: text, files });
	assert.notEqual(out.isError, true, out.content && out.content[0].text);
	const after = out.structuredContent;
	assert.deepEqual(after.tables[0].columns.map((c) => c.type), ["text", "checkbox", "file"], "still smart");
	assert.equal(after.metadata.files.length, 1, "the PDF is kept with the card");
	assert.match(after.text, /!\[bill\.png\]\(#picture-2\)/, "the cell's picture reads as a place too");
	assert.match(after.text, new RegExp(`\\[receipt\\.pdf\\]\\(#file-${after.metadata.files[0].id}\\)`));
	// What the app takes in: the old picture whole, checkboxes as the app writes them, the setup line back.
	const ops = [...drive.files.values()].filter((f) => f.name.startsWith("sy-api-op-")).map((f) => JSON.parse(f.body.toString("utf8")));
	const saved = ops.find((o) => o.type === "update").body;
	assert.ok(saved.includes(pic));
	assert.match(saved, /\| Food \| \\\[ \\\] \|/);
	assert.match(saved, /!\[bill\.png\]\(data:image\/png;base64,/);
	assert.deepEqual(decodeSmart(tablesIn(saved)[0].code).cols.map((c) => c.type), ["text", "checkbox", "file"]);

	// Columns set by the AI; a place it never had is refused; files must be placed.
	const typed = (await tool("update_card", { id: "budget", tables: [{ table: 1, columns: ["text", "checkbox", "text"] }] })).structuredContent;
	assert.equal(typed.tables[0].columns[2].type, "text");
	const lost = await tool("update_card", { id: "budget", content: "![x](#picture-9)" });
	assert.equal(lost.isError, true);
	assert.match(lost.content[0].text, /#picture-9/);
	const loose = await tool("update_card", { id: "budget", content: "No place", files: [files[1]] });
	assert.equal(loose.isError, true);
	assert.match(loose.content[0].text, /isn't placed/);

	// A new note made smart from the start.
	const made = (await tool("save_card", { content: "| Item | Got |\n| --- | --- |\n| Milk | x |", tables: [{ table: 1, columns: ["text", "checkbox"] }] })).structuredContent;
	assert.deepEqual(made.tables[0].columns.map((c) => c.type), ["text", "checkbox"]);
});
