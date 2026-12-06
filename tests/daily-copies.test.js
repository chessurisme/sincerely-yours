import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { COPIES_KEPT, copiesToKeep, listCopies, missingFrom, takeDailyCopy } from "../src/models/daily-copies.js";
import { db } from "../src/models/db.js";
import { state } from "../src/models/state.js";

const OLD = "2026-01-01T00:00:00.000Z";
const note = (id, extra = {}) => ({ id, title: "", body: `Body ${id}`, createdAt: OLD, updatedAt: OLD, dayKey: "2026-01-01", ...extra });
const day = (d) => new Date(`2026-11-${String(d).padStart(2, "0")}T10:00:00.000Z`);

async function fresh(notes, trash = []) {
	await db.wipe();
	state.notes = notes;
	state.trash = trash;
	state.boxes = [{ id: "box1", name: "Box", updatedAt: OLD }];
}

test("a copy a day, the newest seven, and the fullest older one", () => {
	const rows = Array.from({ length: 10 }, (_, i) => ({ id: `d${i}`, at: day(i + 1).toISOString(), cards: i === 1 ? 600 : 5, trash: 0 }));
	const kept = copiesToKeep(rows, day(10).getTime());
	assert.equal(kept.length, COPIES_KEPT + 1);
	assert.ok(kept.some((r) => r.id === "d1"), "the copy from before a big delete stays");
	assert.ok(!kept.some((r) => r.id === "d0"));
	// Past 30 days it goes too.
	assert.equal(copiesToKeep(rows, day(1).getTime() + 31 * 864e5).length, COPIES_KEPT);
});

test("an empty device takes no copy, and an unchanged day isn't copied again", async () => {
	await fresh([]);
	assert.equal(await takeDailyCopy(day(1)), null);
	state.notes = [note("a")];
	assert.ok(await takeDailyCopy(day(1)));
	assert.equal(await takeDailyCopy(day(2)), null);
	assert.equal((await listCopies()).length, 1);
});

test("a later copy the same day never replaces a fuller one", async () => {
	await fresh([note("a"), note("b"), note("c")]);
	await takeDailyCopy(day(3));
	state.notes = [note("a")];
	assert.equal(await takeDailyCopy(day(3)), null);
	assert.equal((await listCopies())[0].cards, 3);
	// The next day it is copied as it is.
	assert.ok(await takeDailyCopy(day(4)));
});

test("a copy brings back only what is missing, and keeps its pictures from being cleared", async () => {
	const withPic = note("p", { attachments: [{ id: "pic1", name: "a.png", type: "image/png", size: 3 }] });
	await fresh([note("a"), withPic], [{ trashedAt: OLD, note: note("t") }]);
	await db.putFile({ id: "pic1", name: "a.png", type: "image/png", size: 3, blob: new Blob(["png"]) });
	const row = await takeDailyCopy(day(5));
	assert.deepEqual(row.files, ["pic1"]);
	assert.deepEqual(await db.getSetting("copyFiles", []), ["pic1"]);
	// Everything deleted here, and the picture no longer used by any card.
	state.notes = [note("a")];
	state.trash = [];
	state.boxes = [];
	await db.setSetting("localFileOrphans", { pic1: Date.now() - 2 * 864e5 });
	await db.collectFiles();
	assert.ok(await db.getFile("pic1"), "a picture a copy points at is kept");
	const missing = await missingFrom(row.id);
	assert.deepEqual(missing.notes.map((n) => n.id).sort(), ["p", "t"]);
	assert.deepEqual(missing.boxes.map((b) => b.id), ["box1"]);
});

test("today's copy is brought up to date only after a few hours", async () => {
	await fresh([note("a")]);
	const morning = new Date("2026-11-06T08:00:00.000Z");
	assert.ok(await takeDailyCopy(morning));
	state.notes = [note("a"), note("b")];
	assert.equal(await takeDailyCopy(new Date("2026-11-06T09:00:00.000Z")), null, "an hour later it waits");
	const later = await takeDailyCopy(new Date("2026-11-06T15:00:00.000Z"));
	assert.ok(later, "past the gap the day's changes are copied");
	assert.equal(later.cards, 2);
});
