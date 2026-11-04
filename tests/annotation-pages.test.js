// The reader's notes pages must never be dropped or cut short when a note is
// read from a backup or merged with another device's copy. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizePages } from "../src/models/annotation-pages.js";
import { normalizeNotes } from "../src/models/note-schema.js";
import { combineNotes } from "../src/models/note-combine.js";

const base = { id: "n1", title: "t", body: "b", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", dayKey: "2026-01-01", annotation: "first page" };
const pages = (k, from = 0) =>
	Array.from({ length: k }, (_, i) => {
		const at = `2026-01-02T00:${String(Math.floor((from + i) / 60)).padStart(2, "0")}:${String((from + i) % 60).padStart(2, "0")}.000Z`;
		return { id: `p${from + i}`, body: `page ${from + i}`, createdAt: at, updatedAt: at };
	});

test("a note keeps every page, however many", () => {
	const [n] = normalizeNotes([{ ...base, annotationPages: pages(120) }]);
	assert.equal(n.annotationPages.length, 120);
	assert.equal(n.annotationPages.at(-1).id, "p119");
});

test("a page keeps its whole text", () => {
	const long = "x".repeat(250000);
	assert.equal(normalizePages([{ id: "a", body: long }])[0].body.length, 250000);
});

test("merging two copies keeps the pages of both", () => {
	const a = { ...base, annotationPages: pages(2), updatedAt: "2026-01-03T00:00:00.000Z" };
	const b = { ...base, annotationPages: pages(3), updatedAt: "2026-01-04T00:00:00.000Z" };
	assert.deepEqual(combineNotes(a, b).annotationPages.map((p) => p.id), ["p0", "p1", "p2"]);
});
