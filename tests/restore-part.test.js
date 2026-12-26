// A cleared device and a Google Drive that is busy now and then: what came down
// stays, what is missing is tried again, and nothing goes up over cards never read.
import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { db } from "../src/models/db.js";
import { takePart } from "../src/models/merge.js";
import { state } from "../src/models/state.js";
import { VOLUME_SIZE } from "../src/models/volumes.js";
import { patiently, readWhileComing } from "../src/services/request.js";
import { fakeDrive } from "./helpers/drive.js";

const AT = "2026-01-01T00:00:00.000Z";
const note = (id, more = {}) => ({ id, body: id, createdAt: AT, updatedAt: AT, dayKey: "2026-01-01", ...more });
const payload = (notes) => ({ app: "sincerely-yours", version: 1, name: "Ada", notes, boxes: [], trash: [], deleted: {}, settings: {}, usage: {} });
const media = (raw) => new URL(raw).searchParams.get("alt") === "media";

test("a cleared device gets its cards back from a Drive that fails now and then", async (t) => {
	const fixture = fakeDrive(), realFetch = globalThis.fetch;
	globalThis.localStorage = { getItem: () => "synthetic", setItem() {}, removeItem() {} };
	globalThis.fetch = fixture.fetch;
	await db.wipe(); state.notes = []; state.trash = []; state.deleted = {};
	const writer = await import("../src/services/drive-sync.js?test=part-writer");
	// The cleared device: it has read none of the backup's files yet.
	const client = await import("../src/services/drive-sync.js?test=part");
	const all = Array.from({ length: VOLUME_SIZE * 3 }, (_, i) => note(`c-${String(i).padStart(3, "0")}`));
	try {
		await writer.pullRemote();
		await writer.pushBackup(payload(all));
		const { volumes } = await writer.pullRemote();
		assert.equal(volumes.length, 3);

		await t.test("one 503 on every file is asked again, and all the cards come", async () => {
			const failed = new Set();
			globalThis.fetch = async (raw, init) => {
				if (String(raw).includes("/drive/v3/files/") && !failed.has(raw)) { failed.add(raw); return new Response("{}", { status: 503 }); }
				return fixture.fetch(raw, init);
			};
			const remote = await client.pullRemote();
			assert.equal(remote.notes.length, all.length);
			assert.ok(failed.size >= 4);
		});

		await t.test("a 403 for too many requests is asked again, any other is not", async () => {
			const drive = await import("../src/services/google/drive.js");
			let asked = 0;
			const answer = (reason) => async (raw, init) => (media(raw) && !asked++ ? new Response(JSON.stringify({ error: { errors: [{ reason }] } }), { status: 403 }) : fixture.fetch(raw, init));
			globalThis.fetch = answer("userRateLimitExceeded");
			await drive.downloadAppFile(volumes[0].fileId);
			assert.equal(asked, 2);
			asked = 0;
			globalThis.fetch = answer("insufficientPermissions");
			await assert.rejects(drive.downloadAppFile(volumes[0].fileId), (e) => e.code === 403);
			assert.equal(asked, 1);
		});

		await t.test("a volume that can't be read leaves the others, and the next pull only fetches that one", async () => {
			const bad = volumes[1].fileId;
			const client = await import("../src/services/drive-sync.js?test=part-again");
			globalThis.fetch = async (raw, init) => (media(raw) && String(raw).includes(`/${bad}?`) ? new Response("not a volume") : fixture.fetch(raw, init));
			let part;
			await assert.rejects(client.pullRemote(), (e) => { part = e.part; return /couldn't be read/.test(e.message); });
			assert.equal(part.notes.length, VOLUME_SIZE * 2);
			assert.equal(part.left, VOLUME_SIZE);
			assert.equal(part.name, "Ada");
			assert.deepEqual(await takePart(part), { added: VOLUME_SIZE * 2, held: 0 });
			assert.equal((await db.allNotes()).length, VOLUME_SIZE * 2);

			const fetched = [];
			globalThis.fetch = async (raw, init) => { if (media(raw)) fetched.push(String(raw)); return fixture.fetch(raw, init); };
			const remote = await client.pullRemote();
			assert.equal(remote.notes.length, all.length);
			assert.equal(fetched.filter((url) => volumes.some((v) => url.includes(`/${v.fileId}?`))).length, 1);
		});

		await t.test("a part only adds: cards here, in the Trash or deleted stay as they are", async () => {
			await db.wipe();
			state.notes = [note("mine", { body: "written here" })];
			await db.commit({ put: state.notes.map((n) => ({ note: n })) });
			state.trash = [{ trashedAt: AT, note: note("binned") }];
			state.deleted = { gone: "2026-02-01T00:00:00.000Z" };
			const later = "2026-03-01T00:00:00.000Z";
			const added = await takePart({ notes: [note("mine", { body: "from Drive", updatedAt: later }), note("binned"), note("gone"), note("dead"), note("new"), note("on-new", { parentId: "new" }), note("alone", { parentId: "not-here-yet" })], deleted: { dead: later } });
			assert.deepEqual(added, { added: 2, held: 1 });
			assert.deepEqual(state.notes.map((n) => n.id).sort(), ["mine", "new", "on-new"]);
			assert.equal(state.notes.find((n) => n.id === "mine").body, "written here");
		});
	} finally { globalThis.fetch = realFetch; }
});

test("a slow download lives as long as bytes come, and a stuck one stops", async () => {
	const server = createServer((request, response) => {
		response.writeHead(200);
		let sent = 0;
		const timer = setInterval(() => {
			response.write("x");
			if (++sent < 8) return;
			clearInterval(timer);
			if (request.url === "/slow") response.end();
		}, 50);
	});
	await new Promise((done) => server.listen(0, "127.0.0.1", done));
	const ask = (path) => (signal) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { signal });
	try {
		assert.equal(await (await readWhileComing(ask("/slow"), 250)).text(), "xxxxxxxx");
		await assert.rejects(readWhileComing(ask("/stuck"), 250), (e) => e.name === "TimeoutError");
	} finally { server.closeAllConnections(); await new Promise((done) => server.close(done)); }
});

test("a busy server is asked again a few times, anything else fails at once", async () => {
	const fail = (code) => Object.assign(new Error(String(code)), { code });
	let asked = 0;
	assert.equal(await patiently(async () => { if (++asked < 3) throw fail(503); return "in"; }, { wait: 1 }), "in");
	asked = 0;
	await assert.rejects(patiently(async () => { asked++; throw fail(503); }, { wait: 1 }), (e) => e.code === 503);
	assert.equal(asked, 5);
	asked = 0;
	await assert.rejects(patiently(async () => { asked++; throw fail(404); }, { wait: 1 }));
	assert.equal(asked, 1);
});
