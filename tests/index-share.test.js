// Sharing an Index as a file: what goes in, and how it comes out as new cards.
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { indexesUnder, packFileName, packIndex, privateUnder, readPack, unpackIndex, PACK_FORMAT, PACK_VERSION } from "../src/models/index-share.js";
import { makeIndex } from "../src/models/index-rules.js";

const T = "2026-12-01T00:00:00.000Z";
const note = (id, extra = {}) => ({ id, title: id, body: `Body of ${id}`, createdAt: T, updatedAt: T, dayKey: "2026-12-01", tags: [], ...extra });
const idx = (id, name, noteIds = [], indexIds = []) => makeIndex({ id, name, noteIds, indexIds, now: T });

function world() {
	const notes = [
		note("card-a"),
		note("child-a1", { parentId: "card-a", childOrder: 1 }),
		note("child-a2", { parentId: "card-a", childOrder: 2 }),
		note("card-b"),
		note("child-b1", { parentId: "card-b", childOrder: 1 }),
		note("secret", { tags: ["private"] }),
		note("secret-note", { parentId: "secret", childOrder: 1 }),
		note("outside"),
	];
	const indexes = [
		{ ...idx("root", "Trip", ["card-a", "child-b1", "secret", "gone"], ["sec"]), pinnedAt: T, from: ["box1"] },
		{ ...idx("sec", "Day one", ["card-a"], ["root"]), pinnedAt: T },
		idx("other", "Other", ["outside"]),
	];
	return { notes, indexes };
}

test("a pack holds the Index, its sections and their cards, each once, loops and all", () => {
	const { notes, indexes } = world();
	assert.deepEqual(indexesUnder(indexes, "root").map((x) => x.id), ["root", "sec"]);
	const pack = packIndex({ rootId: "root", indexes, notes });
	assert.deepEqual(pack.indexes.map((x) => x.id), ["root", "sec"]);
	assert.ok(!pack.notes.some((n) => n.id === "outside"));
	assert.equal(new Set(pack.notes.map((n) => n.id)).size, pack.notes.length);
});

test("a card brings its notes, and a note listed alone brings its card", () => {
	const { notes, indexes } = world();
	const ids = packIndex({ rootId: "root", indexes, notes }).notes.map((n) => n.id).sort();
	assert.deepEqual(ids, ["card-a", "card-b", "child-a1", "child-a2", "child-b1"]);
});

test("private cards and their notes stay home unless asked for", () => {
	const { notes, indexes } = world();
	const pack = packIndex({ rootId: "root", indexes, notes });
	assert.ok(!pack.notes.some((n) => n.id === "secret" || n.id === "secret-note"));
	assert.ok(!pack.indexes[0].entries.some((e) => e.id === "secret"));
	assert.equal(pack.privateLeft, 1);
	assert.equal(privateUnder({ rootId: "root", indexes, notes }), 1);
	const all = packIndex({ rootId: "root", indexes, notes, withPrivate: true });
	assert.ok(all.notes.some((n) => n.id === "secret") && all.notes.some((n) => n.id === "secret-note"));
	assert.equal(all.privateLeft, 0);
});

test("account-only marks stay home: the Index's pin, its boxes, missing cards", () => {
	const { notes, indexes } = world();
	const notesPinned = notes.map((n) => (n.id === "card-a" ? { ...n, pinnedAt: T } : n));
	const pack = packIndex({ rootId: "root", indexes, notes: notesPinned });
	const root = pack.indexes[0];
	assert.equal(root.pinnedAt, undefined);
	assert.equal(root.from, undefined);
	assert.ok(!root.entries.some((e) => e.id === "gone"));
	// A section stays pinned at the top of its Index.
	assert.equal(pack.indexes[1].pinnedAt, T);
	assert.equal(pack.notes.find((n) => n.id === "card-a").pinnedAt, undefined);
	const boxed = packIndex({ rootId: "other", indexes: [{ ...indexes[2], about: { box: "box1" }, follow: true }], notes });
	assert.equal(boxed.indexes[0].about, undefined);
	assert.equal(boxed.indexes[0].follow, undefined);
});

test("unpacked, everything is new: ids, places on cards, links and files follow", () => {
	const { notes, indexes } = world();
	const withLinks = notes.map((n) =>
		n.id === "card-a" ? { ...n, body: "See [[cardb]] and [[nowhere]] | [file](#file-ffffffffffffffffffff)", attachments: [{ id: "ffffffffffffffffffff", name: "a.txt", type: "text/plain", size: 1, kind: "file" }] } : n,
	);
	// "cardb" is card-b's short id.
	const pack = packIndex({ rootId: "root", indexes, notes: withLinks });
	let n = 0;
	const newId = () => `new-${String(++n).padStart(4, "0")}-id-xxxxxxxx`;
	const now = "2026-12-15T00:00:00.000Z";
	const out = unpackIndex(pack, { now, newId });
	const oldIds = new Set([...pack.notes.map((x) => x.id), ...pack.indexes.map((x) => x.id)]);
	assert.ok(out.notes.every((x) => !oldIds.has(x.id)));
	assert.ok(out.indexes.every((x) => !oldIds.has(x.id)));
	const byOld = new Map(pack.notes.map((x, i) => [x.id, out.notes[i]]));
	assert.equal(byOld.get("child-a1").parentId, byOld.get("card-a").id);
	assert.equal(byOld.get("child-a1").childOrder, 1);
	const shortB = byOld.get("card-b").id.replace(/[^a-z0-9]/gi, "").slice(0, 8).toLowerCase();
	const a = byOld.get("card-a");
	assert.match(a.body, new RegExp(`\\[\\[${shortB}\\]\\]`));
	assert.match(a.body, /\[\[nowhere\]\]/);
	const fileId = out.fileIds.get("ffffffffffffffffffff");
	assert.notEqual(fileId, "ffffffffffffffffffff");
	assert.equal(a.attachments[0].id, fileId);
	assert.match(a.body, new RegExp(`#file-${fileId}`));
	const root = out.indexes.find((x) => x.id === out.root);
	assert.equal(root.name, "Trip");
	assert.equal(root.approvedAt, now);
	assert.ok(root.entries.every((e) => out.notes.some((x) => x.id === e.id) || out.indexes.some((x) => x.id === e.id)));
});

test("a note whose card is missing from a file comes in as its own card", () => {
	const pack = { root: "r", indexes: [idx("r", "R", ["kid"])], notes: [note("kid", { parentId: "lost", childOrder: 1 })] };
	const out = unpackIndex(pack, { newId: (() => { let i = 0; return () => `id-${++i}`; })() });
	assert.equal(out.notes[0].parentId, undefined);
	assert.equal(out.notes[0].childOrder, undefined);
});

test("readPack takes only a shared Index it understands", () => {
	const { notes, indexes } = world();
	const pack = packIndex({ rootId: "root", indexes, notes });
	assert.equal(readPack(null), null);
	assert.equal(readPack({ format: "sincerely-yours-archive", version: 1 }), null);
	assert.equal(readPack({ format: PACK_FORMAT, version: 99, ...pack }), null);
	assert.equal(readPack({ format: PACK_FORMAT, version: PACK_VERSION, ...pack, root: "nope" }), null);
	const read = readPack({ format: PACK_FORMAT, version: PACK_VERSION, ...pack, notes: [...pack.notes, { id: "bad" }] });
	assert.equal(read.notes.length, pack.notes.length);
	assert.equal(read.rejected, 1);
});

test("the file name is the Index's name, made safe", () => {
	assert.equal(packFileName("Trip: Hawaii / 2026"), "Trip Hawaii 2026.sy-index.zip");
	assert.equal(packFileName(""), "Index.sy-index.zip");
});

test("an exported Index comes back in as new cards with its files, twice over", async () => {
	const { db } = await import("../src/models/db.js");
	const { state } = await import("../src/models/state.js");
	const { exportIndex, importIndex, readIndexFile } = await import("../src/services/index-share.js");
	await db.wipe();
	const fid = "file-0123456789abcdef";
	const notes = [note("card-a", { attachments: [{ id: fid, name: "a.txt", type: "text/plain", size: 5, kind: "file" }] }), note("child-a1", { parentId: "card-a", childOrder: 1 })];
	for (const n of notes) await db.putNote(n);
	await db.putFile({ id: fid, name: "a.txt", type: "text/plain", blob: new Blob(["hello"]) });
	state.notes = await db.allNotes();
	state.indexes = [idx("root", "Trip", ["card-a"])];
	await db.setSetting("indexes", state.indexes);

	const { blob, cards } = await exportIndex("root");
	assert.equal(cards, 2);
	const shared = await readIndexFile(blob);
	const first = await importIndex(shared);
	const second = await importIndex(await readIndexFile(blob));
	assert.equal(first.cards, 2);
	assert.equal(state.notes.length, 6);
	assert.equal(state.indexes.length, 3);
	assert.notEqual(first.index.id, second.index.id);
	// The originals are untouched.
	assert.equal((await db.getNote("card-a")).attachments[0].id, fid);
	const copy = state.notes.find((n) => n.id === first.index.entries[0].id);
	const kid = state.notes.find((n) => n.parentId === copy.id);
	assert.ok(kid, "the note stays on its card");
	const file = await db.getFile(copy.attachments[0].id);
	assert.equal(await file.blob.text(), "hello");
});

test("a damaged shared Index adds nothing", async () => {
	const { readIndexFile } = await import("../src/services/index-share.js");
	await assert.rejects(readIndexFile(new Blob(["not a zip at all"])), /not a shared Index/);
});
