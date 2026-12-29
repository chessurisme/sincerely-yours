// A card sent locked over the live line (services/live-seal.js, models/live-change.js):
// lost, doubled, late, clashing, too big, and sealed with another key.
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { changeFrom, sealedMessage } from "../api/_live-change.js";
import { applyOps } from "../src/models/api-ops.js";
import { changeOf, createTrail, readChange } from "../src/models/live-change.js";
import { db } from "../src/models/db.js";
import { readLiveMessage } from "../src/models/live-sync.js";
import { mergeRemote } from "../src/models/merge.js";
import { state } from "../src/models/state.js";
import { markLive, recordSynced, syncSnapshot } from "../src/models/sync-status.js";
import { MAX_SEALED, newKeyText, openChange, readKey, sealChange } from "../src/services/live-seal.js";

const T = (n) => `2026-01-01T00:00:0${n}.000Z`;
const card = (id, at, body = "words", more = {}) => ({ id, title: "", body, createdAt: T(0), updatedAt: T(at), dayKey: "2026-01-01", tags: [], ...more });
const here = (notes, more = {}) => ({ notes, trash: [], deleted: {}, indexes: [], ...more });

/** A device with these cards, all of them on Drive. */
async function device(notes, more = {}) {
	await db.commit({ put: notes, remove: (await db.allNotes()).map((n) => n.id).filter((id) => !notes.some((n) => n.id === id)) });
	Object.assign(state, { notes: await db.allNotes(), trash: [], deleted: {}, boxes: [], indexes: [], synced: Object.fromEntries(notes.map((n) => [n.id, n.updatedAt])), ...more });
	await db.commit({ settings: [["deleted", state.deleted], ["trash", state.trash], ["indexes", state.indexes]] });
}
/** As controllers/live-sync.js: takeChange does. */
async function take(change) {
	const remote = readChange(structuredClone(change), state);
	if (!remote) return false;
	await markLive(remote.notes.map((n) => [n.id, n.updatedAt]));
	await mergeRemote(remote);
	return true;
}
const body = (id) => state.notes.find((n) => n.id === id)?.body;

test("seal: opens with the same key only, and shows none of its words", async () => {
	const key = await readKey(newKeyText());
	const change = { note: card("a", 1, "Dear diary") };
	const sealed = await sealChange(key, change);
	assert.deepEqual(await openChange(key, sealed), change);
	assert.doesNotMatch(Buffer.from(sealed, "base64").toString("latin1"), /diary/);
	assert.notEqual(await sealChange(key, change), sealed, "never the same text twice");
	await assert.rejects(openChange(await readKey(newKeyText()), sealed));
	const altered = Buffer.from(sealed, "base64");
	altered[20] ^= 1;
	await assert.rejects(openChange(key, altered.toString("base64")));
	assert.throws(() => readKey("c2hvcnQ="));
});

test("seal: a card too big for the line is left to Drive", async () => {
	const key = await readKey(newKeyText());
	const noise = Buffer.from(crypto.getRandomValues(new Uint8Array(60_000))).toString("base64");
	assert.equal(await sealChange(key, { note: card("a", 1, noise) }), "");
	const sealed = await sealChange(key, { note: card("a", 1, noise.slice(0, 40_000)) });
	assert.ok(sealed && sealed.length <= MAX_SEALED);
});

test("trail: only this device's own new changes go out, with what they were built on", () => {
	const trail = createTrail();
	trail.settle(here([card("a", 1)], { deleted: { old: T(1) } }));
	assert.deepEqual(trail.fresh(here([card("a", 1)], { deleted: { old: T(1) } })), { notes: [], made: [], gone: [], indexes: [] });
	const next = here([card("a", 2), card("b", 2)], { deleted: { old: T(1), c: T(2) }, indexes: [{ id: "x", updatedAt: T(2) }] });
	assert.deepEqual(trail.fresh(next), { notes: ["a", "b"], made: ["b"], gone: ["c"], indexes: ["x"] });
	assert.deepEqual(trail.over("a"), [T(1), T(2)]);
	// One card settled says nothing of the delete marks.
	trail.settle({ notes: [card("a", 3)] });
	assert.deepEqual(trail.fresh({ ...next, notes: [card("a", 3), card("b", 2)] }).gone, []);
});

test("change: an edit, and the next one, land as they were written", async () => {
	await device([card("a", 1, "one")]);
	assert.ok(await take({ note: card("a", 2, "two"), over: [T(1), T(2)] }));
	assert.ok(await take({ note: card("a", 3, "three"), over: [T(1), T(2), T(3)] }));
	assert.equal(body("a"), "three");
	assert.equal(state.notes[0].updatedAt, T(3));
	assert.equal(state.notes[0].versions, undefined, "not treated as a clash");
});

test("change: a lost one is made up by the next; a doubled or late one does nothing", async () => {
	await device([card("a", 1, "one")]);
	const late = { note: card("a", 2, "two"), over: [T(1), T(2)] };
	const last = { note: card("a", 3, "three"), over: [T(1), T(2), T(3)] };
	assert.ok(await take(last));
	assert.equal(await take(last), false);
	assert.equal(await take(late), false);
	assert.equal(body("a"), "three");
});

test("change: a card changed here too waits for Drive, and neither writing is lost", async () => {
	await device([card("a", 1, "one")]);
	const mine = card("a", 2, "mine");
	await db.commit({ put: [{ note: mine, base: state.notes[0] }] });
	state.notes = await db.allNotes();
	assert.equal(await take({ note: card("a", 3, "theirs"), over: [T(1), T(3)] }), false);
	assert.equal(await take({ id: "a", at: T(4), over: [T(1), T(3)] }), false);
	assert.equal(body("a"), "mine");
	await mergeRemote({ notes: [card("a", 3, "theirs")], trash: [], deleted: {}, boxes: [], indexes: [], settings: {} });
	assert.equal(body("a"), "theirs");
	assert.ok(state.notes[0].versions.some((v) => v.body === "mine"));
});

test("change: a sync that began before it came does not make Drive's copy a clash", async () => {
	await device([card("a", 1, "one")]);
	const before = syncSnapshot(state.notes);
	await take({ note: card("a", 2, "two", { annotation: "note" }), over: [T(1), T(2)] });
	await recordSynced(before);
	assert.equal(state.synced.a, T(2));
	await mergeRemote({ notes: [card("a", 3, "three", { annotation: "note and more" })], trash: [], deleted: {}, boxes: [], indexes: [], settings: {} });
	assert.equal(state.notes[0].annotation, "note and more");
	assert.equal(state.notes[0].versions, undefined);
});

test("change: a delete goes to the Trash here, and an old copy never comes back", async () => {
	const a = card("a", 1, "one");
	await device([a, card("b", 1)]);
	assert.ok(await take({ id: "a", at: T(2), over: [T(1)], entry: { trashedAt: T(2), note: a } }));
	assert.equal(body("a"), undefined);
	assert.equal(state.trash[0].note.id, "a");
	assert.equal(await take({ note: card("a", 1, "one"), over: [] }), false);
	// Brought back over there: it comes back here.
	assert.ok(await take({ note: card("a", 3, "one"), over: [T(1), T(3)] }));
	assert.equal(body("a"), "one");
	assert.equal(state.trash.length, 0);
});

test("change: a note whose card isn't here, or anything unreadable, waits for Drive", () => {
	const now = here([card("p", 1)]);
	assert.equal(readChange({ note: card("n", 1, "x", { parentId: "gone" }), over: [] }, now), null);
	assert.ok(readChange({ note: card("n", 1, "x", { parentId: "p" }), over: [] }, now));
	for (const bad of [null, 4, {}, { note: { id: "a" } }, { id: "a b", at: T(1) }, { id: "a", at: "soon" }]) assert.equal(readChange(bad, now), null);
});

test("change: an Index keeps what each device put in it", async () => {
	const entry = (id, at) => ({ kind: "note", id, addedAt: T(at) });
	const list = (entries, at) => ({ id: "x", name: "Books", entries, createdAt: T(0), updatedAt: T(at) });
	await device([card("a", 1), card("b", 1)], { indexes: [list([entry("a", 1)], 1)] });
	assert.ok(await take({ index: list([entry("b", 2)], 2) }));
	assert.deepEqual(state.indexes[0].entries.map((e) => e.id).sort(), ["a", "b"]);
	assert.ok(await take({ id: "x", at: T(5), over: [] }));
	assert.equal(state.indexes.length, 0);
});

test("changeOf: what is sent is the thing as it is now", () => {
	const a = card("a", 2);
	assert.deepEqual(changeOf("note", "a", here([a]), [T(1)]), { note: a, over: [T(1)] });
	assert.equal(changeOf("note", "z", here([a]), []), null);
	const entry = { trashedAt: T(3), note: a };
	assert.deepEqual(changeOf("gone", "a", here([], { deleted: { a: T(3) }, trash: [entry] }), [T(2)]), { id: "a", at: T(3), over: [T(2)], entry });
	assert.equal(changeOf("gone", "a", here([a], { deleted: { a: T(1) } }), []), null, "brought back since");
});

test("API: a change to one card or Index goes live, and anything wider waits for the sync", async () => {
	const a = card("a", 1, "one"), kid = card("k", 1, "kid", { parentId: "a" });
	const mind = { notes: [a, kid], boxes: [], indexes: [], trash: [], deleted: {} };
	const lay = (op) => changeFrom(mind, applyOps(mind, [{ id: "op1", at: T(5), ...op }]), "file-1");
	const edit = lay({ type: "update", noteId: "a", body: "two" });
	assert.deepEqual([edit.note.body, edit.over, edit.file], ["two", [T(1)], "file-1"]);
	assert.deepEqual(lay({ type: "create", note: { id: "n", title: "", body: "new", tags: [] } }).over, []);
	const gone = lay({ type: "delete", noteId: "k" });
	assert.deepEqual([gone.id, gone.at, gone.entry.note.body], ["k", T(5), "kid"]);
	assert.equal(lay({ type: "index.create", index: { id: "x", name: "Books", noteIds: ["a"] } }).index.name, "Books");
	assert.equal(lay({ type: "delete", noteId: "a" }), null, "its note changes too");
	assert.equal(lay({ type: "file.add", noteId: "a", attachment: { id: "f", name: "f.png", type: "image/png" } }), null, "the file has to come down first");
	assert.equal(lay({ type: "pin", noteId: "a", on: false }), null, "nothing changed");
	assert.equal(changeFrom(mind, applyOps(mind, [{ id: "op1", at: T(5), type: "update", noteId: "a", body: "two" }]), ""), null, "with no file to name, it could be made twice");
	// Locked as the app's own changes are, and taken by a device the same way.
	const key = newKeyText();
	const next = applyOps(mind, [{ id: "op1", at: T(5), type: "update", noteId: "a", body: "two" }]);
	const msg = readLiveMessage(await sealedMessage({ liveKey: async () => ({ id: "k1", key }) }, mind, next, "file-1"));
	assert.equal(msg.k, "k1");
	await device([a, kid]);
	assert.ok(await take(await openChange(await readKey(key), msg.sealed)));
	assert.equal(body("a"), "two");
	assert.equal(await sealedMessage({ liveKey: async () => ({ app: "sincerely-yours", locked: 1, data: "x" }) }, mind, next, "file-1"), null);
});
