// Two devices' copies of a note must come together the same way on both, and
// a backup file must be read back whole. Run with `npm test`.
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { EXPORT_SIGNATURE } from "../src/config/constants.js";
import { parseBackup } from "../src/models/backup.js";
import { combineNotes } from "../src/models/note-combine.js";
import { normalizeNotes, wins } from "../src/models/note-schema.js";
import { db, onSyncedSettingChange } from "../src/models/db.js";
import { mergeRemote } from "../src/models/merge.js";
import { samePdfText } from "../src/models/pdf-text.js";
import { keepPosition, samePosition } from "../src/models/pdf-positions.js";
import { state } from "../src/models/state.js";
import { LAZY_KEYS, dirtyTracker, driveDiffers } from "../src/models/sync-plan.js";
import { loadSyncedSettings } from "../src/models/synced-settings.js";
import { fileDigest } from "../src/services/volume-digest.js";
import { readVolumeText } from "../src/services/volume-read-core.js";

const note = (over = {}) => ({ id: "n1", body: "Hello", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", ...over });

test("conflicting remote body edits retain the losing text as a stable earlier version", () => {
	const a = note({ body: "Device A", updatedAt: "2026-01-02T00:00:00.000Z" }), b = note({ body: "Device B", updatedAt: "2026-01-03T00:00:00.000Z" });
	const merged = combineNotes(a, b);
	assert.equal(merged.body, "Device B"); assert.ok(merged.versions.some((version) => version.body === "Device A"));
	assert.deepEqual(combineNotes(a, b), combineNotes(b, a));
	assert.deepEqual(combineNotes(merged, a), merged);
});

test("the newer edit wins", () => {
	const old = note();
	const newer = note({ body: "Hello again", updatedAt: "2026-01-02T00:00:00.000Z" });
	assert.equal(wins(newer, old), true);
	assert.equal(wins(old, newer), false);
});

test("combining keeps comments from both copies", () => {
	const c = (id, at) => ({ id, quote: "Hello", prefix: "", suffix: "", text: id, createdAt: at, updatedAt: at });
	const a = note({ updatedAt: "2026-01-02T00:00:00.000Z", comments: [c("c1", "2026-01-02T00:00:00.000Z")] });
	const b = note({ comments: [c("c2", "2026-01-01T12:00:00.000Z")] });
	const both = combineNotes(a, b);
	assert.deepEqual(both.comments.map((x) => x.id).sort(), ["c1", "c2"]);
});

test("combining gives the same note in either order", () => {
	const a = note({ updatedAt: "2026-01-02T00:00:00.000Z", annotation: "From the phone" });
	const b = note({ annotation: "From the laptop" });
	assert.deepEqual(combineNotes(a, b), combineNotes(b, a));
});

test("combining twice changes nothing", () => {
	const a = note({ updatedAt: "2026-01-02T00:00:00.000Z", annotation: "One" });
	const b = note({ annotation: "Two" });
	const once = combineNotes(a, b);
	assert.deepEqual(combineNotes(once, b), once);
});

test("broken notes are left out of a backup, good ones kept whole", () => {
	const good = note({ title: "Kept", tags: ["travel"] });
	const out = normalizeNotes([good, { id: 5 }, null, { id: "x", body: "no date" }]);
	assert.equal(out.length, 1);
	assert.equal(out[0].title, "Kept");
	assert.deepEqual(out[0].tags, ["travel"]);
});

test("a backup from this app is read back", () => {
	const file = JSON.stringify({ app: EXPORT_SIGNATURE, version: 1, name: "Sam", notes: [note()], boxes: [], deleted: { gone: "2026-01-01T00:00:00.000Z" } });
	const data = parseBackup(file);
	assert.equal(data.name, "Sam");
	assert.equal(data.notes.length, 1);
	assert.deepEqual(data.deleted, { gone: "2026-01-01T00:00:00.000Z" });
});

test("a link card with a link no browser can read doesn't stop the backup being read", () => {
	// The check before it lets these through, but `new URL` can't read them.
	// One such card used to make the whole read throw, so no card came in.
	for (const url of ["https://a:b.c/", "https://[.x/", "https://ex.ample:99999/", "https://exa%mple.com/"]) {
		const odd = note({ id: "odd", article: { kind: "article", url, title: "Odd" } });
		const data = parseBackup({ app: EXPORT_SIGNATURE, notes: [note(), odd] });
		assert.deepEqual(data.notes.map((n) => n.id).sort(), ["n1", "odd"], url);
		const card = data.notes.find((n) => n.id === "odd");
		assert.equal(card.article?.url, url, `${url} stays a link card`);
		assert.equal(typeof card.article.source, "string");
	}
});

test("a file from somewhere else is refused", () => {
	assert.equal(parseBackup("{not json"), null);
	assert.equal(parseBackup(JSON.stringify({ app: "other", notes: [] })), null);
});

// ---- Syncing only when something changed ------------------------------------------

test("a change made while a sync runs makes it run again; a lazy one waits for its timer", () => {
	const dirty = dirtyTracker();
	dirty.mark();
	let snap = dirty.snapshot();
	dirty.mark({ lazy: true });
	assert.deepEqual(dirty.since(snap), { clean: false, again: false });
	dirty.mark();
	assert.deepEqual(dirty.since(snap), { clean: false, again: true });
	snap = dirty.snapshot();
	assert.deepEqual(dirty.since(snap), { clean: true, again: false });
	assert.equal(dirty.urgentWaiting(), true);
	dirty.uploaded(snap);
	assert.equal(dirty.urgentWaiting(), false);
	dirty.mark({ lazy: true });
	assert.equal(dirty.urgentWaiting(), false, "a lazy change alone doesn't make the minute timer sync");
	assert.ok(LAZY_KEYS.has("pdfPositions"));
});

test("a synced setting saved again as it was is not a change to send", async () => {
	await db.wipe();
	const heard = [];
	onSyncedSettingChange((key) => heard.push(key));
	await db.setSetting("readerNotesHidden", true);
	const stamp = (await db.getSetting("settingsStamps", {})).readerNotesHidden;
	await new Promise((r) => setTimeout(r, 5));
	await db.setSetting("readerNotesHidden", true);
	await db.setSetting("avatar", "data:image/png;base64,AAAA");
	await db.setSetting("avatar", "data:image/png;base64,AAAA");
	assert.deepEqual(heard, ["readerNotesHidden", "avatar"]);
	assert.equal((await db.getSetting("settingsStamps", {})).readerNotesHidden, stamp, "the stamp stays, so Drive isn't called behind");
	await db.setSetting("readerNotesHidden", false);
	assert.deepEqual(heard, ["readerNotesHidden", "avatar", "readerNotesHidden"]);
	onSyncedSettingChange(null);
});

test("a PDF's place is only kept again when it moved", async () => {
	await db.wipe();
	assert.equal(samePosition({ page: 3, offset: 0.5 }, { page: 3, offset: 0.505 }), true);
	assert.equal(samePosition({ page: 3, offset: 0.5 }, { page: 4, offset: 0.5 }), false);
	assert.equal(samePosition(undefined, { page: 1, offset: 0 }), false);
	const heard = [];
	onSyncedSettingChange((key) => heard.push(key));
	await keepPosition("pdf1", { page: 2, offset: 0.3 });
	await keepPosition("pdf1", { page: 2, offset: 0.301 });
	assert.deepEqual(heard, ["pdfPositions"]);
	onSyncedSettingChange(null);
});

test("a PDF read again with the same words is not saved again", () => {
	const pages = [{ page: 1, markdown: "One" }, { page: 2, markdown: "Two" }];
	assert.equal(samePdfText({ pages: pages.map((p) => ({ ...p })), at: "x" }, pages), true);
	assert.equal(samePdfText({ pages: [{ page: 1, markdown: "One" }] }, pages), false);
	assert.equal(samePdfText({ pages: [{ page: 1, markdown: "One" }, { page: 2, markdown: "2" }] }, pages), false);
	assert.equal(samePdfText(undefined, pages), false);
});

test("a merge with nothing new writes nothing and doesn't call Drive behind over how a time is written", async () => {
	await db.wipe();
	loadSyncedSettings(new Map()); // no synced settings on either side
	const a = note({ id: "keep-a" });
	await db.putNotes([a]);
	// Written here without milliseconds; Drive keeps the same moment as toISOString().
	state.deleted = { gone: "2026-01-02T00:00:00Z", "not an id!": "2026-01-02T00:00:00.000Z" };
	await db.setSetting("deleted", state.deleted);
	state.notes = await db.allNotes();
	state.trash = [];
	state.boxes = [];
	const before = state.notes;
	const remote = { notes: before.map((n) => ({ ...n })), boxes: [], trash: [], settings: {}, deleted: { gone: "2026-01-02T00:00:00.000Z" } };
	const out = await mergeRemote(remote);
	assert.equal(out.changed, 0);
	assert.equal(out.remoteStale, false);
	assert.equal(state.notes, before, "the cards are not read back when nothing came in");
});

test("the merge still finds Drive behind when it is", async () => {
	await db.wipe();
	loadSyncedSettings(new Map());
	const a = note({ id: "behind-a", updatedAt: "2026-02-01T00:00:00.000Z" });
	await db.putNotes([a]);
	state.notes = await db.allNotes();
	state.deleted = {};
	state.trash = [];
	state.boxes = [];
	const out = await mergeRemote({ notes: [{ ...a, updatedAt: "2026-01-01T00:00:00.000Z" }], boxes: [], trash: [], settings: {}, deleted: {} });
	assert.equal(out.remoteStale, true);
});

test("Drive is only behind when the backup would say something else", () => {
	const local = { notes: [note()], boxes: [{ id: "b", updatedAt: "2026-01-01T00:00:00.000Z" }], trash: [], deleted: { gone: "2026-01-02T00:00:00Z" }, settings: { theme: { value: "dark", at: "2026-01-03T00:00:00.000Z" } } };
	const remote = { ...local, notes: [note()], deleted: { gone: "2026-01-02T00:00:00.000Z" } };
	assert.equal(driveDiffers(local, remote), null);
	assert.equal(driveDiffers({ ...local, notes: [note({ updatedAt: "2026-03-01T00:00:00.000Z" })] }, remote), "cards");
	assert.equal(driveDiffers({ ...local, notes: [note({ article: { title: "x" } })] }, remote), "cards", "a tie that kept its card details still goes up");
	assert.equal(driveDiffers({ ...local, deleted: { gone: "2026-01-02T00:00:00Z", other: "2026-01-04T00:00:00.000Z" } }, remote), "deleted");
	assert.equal(driveDiffers({ ...local, settings: { theme: { value: "light", at: "2026-01-05T00:00:00.000Z" } } }, remote), "settings");
	assert.equal(driveDiffers({ ...local, boxes: [] }, remote), "boxes");
	assert.equal(driveDiffers(local, null), "cards");
});

test("a volume is read once, with the same sum and cards as on the page", async () => {
	const cards = [note({ id: "v1" }), note({ id: "v2", body: "Two" })];
	const text = JSON.stringify({ app: EXPORT_SIGNATURE, kind: "volume", n: 1, notes: cards });
	const read = await readVolumeText(text, { sum: true });
	assert.equal(read.ok, true);
	assert.equal(read.count, 2);
	assert.equal(read.sum, await fileDigest(JSON.parse(text).notes));
	assert.deepEqual(read.notes, normalizeNotes(cards));
	assert.deepEqual(await readVolumeText(JSON.stringify({ app: EXPORT_SIGNATURE, locked: 1, data: "x" })), { sealed: true });
	assert.deepEqual(await readVolumeText("{not json"), { ok: false });
	assert.deepEqual(await readVolumeText(JSON.stringify({ app: "other", notes: [] })), { ok: false });
});

test("a delete from a clock far ahead is pulled back to now, so later edits can win again", async () => {
	await db.wipe();
	loadSyncedSettings(new Map());
	const now = Date.now();
	const fresh = new Date(now).toISOString();
	const kept = note({ id: "kept", updatedAt: fresh });
	await db.putNotes([kept]);
	state.notes = await db.allNotes();
	state.deleted = {};
	state.trash = [];
	state.boxes = [];
	await db.setSetting("deleted", {});
	await db.setSetting("trash", []);
	// Another device, its clock at 2099, deleted a card of its own and sent its marker up.
	const far = "2099-01-01T00:00:00.000Z";
	const theirs = note({ id: "theirs" });
	const remote = { notes: [{ ...kept }], boxes: [], settings: {}, deleted: { theirs: far }, trash: [{ trashedAt: far, note: theirs }] };
	await mergeRemote(remote);
	const mark = state.deleted.theirs;
	assert.ok(mark && mark < far, `the marker is pulled back (${mark})`);
	assert.ok(Date.parse(mark) <= now + 2 * 60 * 1000, "to about now");
	assert.equal(state.trash.find((e) => e.note.id === "theirs")?.trashedAt, mark, "its Trash entry stays with it");
	assert.ok(state.notes.some((n) => n.id === "kept"));
});

test("a sync never takes a note off its card because another device edited an older copy", async () => {
	await db.wipe();
	loadSyncedSettings(new Map());
	const parent = note({ id: "trip", body: "Trip" });
	// Here: moved onto the trip card. Last synced before that.
	const here = note({ id: "kid", body: "Beach", parentId: "trip", childOrder: 1, placedAt: "2026-01-05T00:00:00.000Z", updatedAt: "2026-01-05T00:00:00.000Z" });
	await db.putNotes([parent, here]);
	state.notes = await db.allNotes();
	state.synced = { trip: parent.updatedAt, kid: "2026-01-01T00:00:00.000Z" };
	state.deleted = {};
	state.trash = [];
	state.boxes = [];
	// There: the old copy, edited later (a tag), with no card.
	const there = note({ id: "kid", body: "Beach", tags: ["sun"], updatedAt: "2026-01-07T00:00:00.000Z" });
	const out = await mergeRemote({ notes: [parent, there], boxes: [], trash: [], settings: {}, deleted: {} });
	const kid = state.notes.find((n) => n.id === "kid");
	assert.equal(kid.parentId, "trip", "still on its card");
	assert.deepEqual(kid.tags, ["sun"], "the other device's change came in");
	assert.equal(out.remoteStale, true, "and the fixed copy goes back up");
	state.synced = null;
});

test("cards Drive lists that this device never had are known before they download", async () => {
	const { incomingIds } = await import("../src/models/sync-plan.js");
	const volumes = [{ ids: ["a", "b"] }, { ids: ["c", "d", "e"] }];
	const got = incomingIds({ volumes, notes: [{ id: "a" }], trash: [{ note: { id: "b" } }], deleted: { c: "2026-01-01T00:00:00.000Z" } });
	assert.deepEqual(got, ["d", "e"]);
	assert.deepEqual(incomingIds({ volumes: [], notes: [] }), []);
});
