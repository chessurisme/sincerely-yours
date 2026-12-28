// What keeps a big collection from freezing the page (wiki: build-and-tests, "Freezes").
import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/models/db.js";
import { linkedNote, linkTargets } from "../src/models/note-links.js";
import { rereadNotes } from "../src/models/note-refresh.js";
import { state } from "../src/models/state.js";
import { moveToTrash, restoreFromTrash } from "../src/models/trash.js";
import { breather } from "../src/utils/breathe.js";
import { gzipBlob } from "../src/utils/gzip.js";
import { holdPictures } from "../src/utils/held-pictures.js";
import { wikilinkTargets } from "../src/utils/markdown.js";
import { parsePaletteNote } from "../src/utils/palette.js";

const at = (d) => `2026-01-${String(d).padStart(2, "0")}T00:00:00.000Z`;
const note = (id, day, extra = {}) => ({ id, title: "", body: `Body ${id}`, createdAt: at(day), updatedAt: at(day), dayKey: at(day).slice(0, 10), tags: [], ...extra });
const PIXELS = "iVBORw0KGgo+/=".repeat(300);

async function fresh(notes) {
	await db.wipe();
	await db.commit({ put: notes }, { source: "test" });
	state.notes = await db.allNotes();
	state.deleted = {};
	state.trash = [];
}

test("only the cards that changed are read again; the others stay the very same objects", async () => {
	await fresh([note("a", 1), note("b", 2), note("c", 3), note("d", 4)]);
	const before = new Map(state.notes.map((n) => [n.id, n]));
	await db.commit({ put: [note("b", 2, { body: "New words" }), note("e", 5)], remove: ["c"] }, { source: "test" });
	await rereadNotes(["b", "c", "e"]);
	assert.deepEqual(state.notes.map((n) => n.id), ["e", "d", "b", "a"]);
	assert.equal(state.notes[2].body, "New words");
	assert.equal(state.notes[1], before.get("d"));
	assert.equal(state.notes[3], before.get("a"));
	assert.deepEqual(state.notes, await db.allNotes());
});

test("the Trash and Undo never copy every card out of storage", async () => {
	await fresh([note("a", 1), note("b", 2), note("c", 3)]);
	const a = state.notes.find((n) => n.id === "a");
	const { allNotes } = db;
	db.allNotes = () => assert.fail("every card was read");
	try {
		await moveToTrash([state.notes.find((n) => n.id === "b")]);
		assert.deepEqual(state.notes.map((n) => n.id), ["c", "a"]);
		await restoreFromTrash(["b"]);
	} finally {
		db.allNotes = allNotes;
	}
	assert.deepEqual(state.notes.map((n) => n.id), ["c", "b", "a"]);
	assert.equal(state.notes[2], a);
});

test("a link finds its card by the first letters of its ID, and never guesses between two", () => {
	state.notes = [note("3f2a9c1d-1111-4000-8000-000000000001", 1), note("3f2a9c77-1111-4000-8000-000000000002", 2), note("bbbbbbbb-1111-4000-8000-000000000003", 3, { title: "Tea" })];
	assert.equal(linkedNote("3f2a9c1d"), state.notes[0]);
	assert.equal(linkedNote("3F2A9C77"), state.notes[1]);
	assert.equal(linkedNote("3f2a9c"), null, "two cards start this way");
	assert.equal(linkedNote(state.notes[1].id), state.notes[1]);
	assert.equal(linkedNote("tea"), state.notes[2]);
	assert.equal(linkedNote("3f2a9"), null, "too short to be an ID");
	assert.equal(linkedNote("00000000"), null);
});

test("links are found in both ways they are saved, and not looked for in a picture", () => {
	assert.deepEqual(wikilinkTargets("[[One]] and \\[\\[Two]] and \\[[Three]]"), ["One", "Two", "Three"]);
	assert.deepEqual(wikilinkTargets(`![](data:image/png;base64,${PIXELS})`), []);
	const n = note("x", 1, { body: "[[One]]" });
	assert.equal(linkTargets(n), linkTargets(n));
});

test("a pasted picture is set aside and comes back the same", () => {
	const url = `data:image/png;base64,${PIXELS}`;
	const md = `held.0. says me\n\n![a](${url})\n\n![b](${url}) and ![c](data:image/gif;base64,R0lGOD)`;
	const { text, putBack } = holdPictures(md);
	assert.ok(text.length < 200);
	assert.ok(text.includes("data:image/gif;base64,R0lGOD"), "a small one stays");
	assert.equal(putBack(text), md);
	// Anything that isn't base64 is never set aside, so the cleaner always sees it.
	assert.ok(holdPictures(`![a](${url}"onerror="x())`).text.endsWith('"onerror="x())'));
	assert.equal(parsePaletteNote(`#ff0000 ![a](${url})`), null);
});

test("a big backup is gzipped whole", async () => {
	const words = "Tea and rain. ".repeat(200_000);
	const packed = await gzipBlob(new Blob([words]));
	assert.ok(packed.size < words.length / 10);
	assert.equal(await new Response(packed.stream().pipeThrough(new DecompressionStream("gzip"))).text(), words);
});

test("long work lets a tap in between its pieces", async () => {
	const breathe = breather(1);
	let tapped = false;
	setTimeout(() => (tapped = true), 0);
	for (let i = 0; i < 20 && !tapped; i++) {
		const until = performance.now() + 2;
		while (performance.now() < until);
		await breathe();
	}
	assert.ok(tapped);
});
