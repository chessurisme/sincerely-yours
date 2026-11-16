// Two devices' copies of a note must come together the same way on both, and
// a backup file must be read back whole. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { EXPORT_SIGNATURE } from "../src/config/constants.js";
import { parseBackup } from "../src/models/backup.js";
import { combineNotes } from "../src/models/note-combine.js";
import { normalizeNotes, wins } from "../src/models/note-schema.js";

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

test("a file from somewhere else is refused", () => {
	assert.equal(parseBackup("{not json"), null);
	assert.equal(parseBackup(JSON.stringify({ app: "other", notes: [] })), null);
});
