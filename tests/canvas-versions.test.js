import assert from "node:assert/strict";
import test from "node:test";
import { makeElement } from "../src/models/canvas.js";
import { normalizeCanvas, SAME } from "../src/models/canvas-check.js";
import { addVersion, KEEP, resolve, starVersion } from "../src/models/canvas-versions.js";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PNG2 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const board = (src, text) => [{ id: "p1", name: "Page 1", elements: [makeElement("image", { id: "pic", w: 10, h: 10, src }), makeElement("shape", { id: "s", w: 10, h: 10, text })] }];

test("a picture the same as in the newer version is kept once, and every version reads back whole", () => {
	let v = addVersion([], board(PNG, "one"), "2026-11-11T13:57:00.000Z");
	v = addVersion(v, board(PNG, "two"), "2026-11-11T14:20:00.000Z");
	v = addVersion(v, board(PNG2, "three"), "2026-11-11T15:00:00.000Z");
	// The newest keeps its picture; the next has a different one; the oldest shares it with the one after.
	assert.equal(v[0].pages[0].elements[0].src, PNG2);
	assert.equal(v[1].pages[0].elements[0].src, PNG);
	assert.equal(v[2].pages[0].elements[0].src, SAME);
	const whole = resolve(v);
	assert.deepEqual(whole.map((x) => [x.pages[0].elements[0].src, x.pages[0].elements[1].text]), [[PNG2, "three"], [PNG, "two"], [PNG, "one"]]);
});

test("the oldest go beyond the limit, but a starred one stays as a milestone", () => {
	let v = [];
	for (let i = 0; i < KEEP; i++) v = addVersion(v, board(PNG, `v${i}`), new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString());
	// Star the oldest, then add more: it stays; the plain ones are trimmed to KEEP.
	v = starVersion(v, v.length - 1, true);
	for (let i = 0; i < 5; i++) v = addVersion(v, board(PNG, `w${i}`), new Date(Date.UTC(2026, 10, 2, 0, i)).toISOString());
	assert.equal(v.length, KEEP + 1);
	const oldest = resolve(v).at(-1);
	assert.equal(oldest.star, true);
	assert.equal(oldest.pages[0].elements[1].text, "v0");
	assert.equal(oldest.pages[0].elements[0].src, PNG);
	// The star comes off again.
	assert.equal(starVersion(v, v.length - 1, false).at(-1).star, undefined);
});

test("versions survive the canvas's checks, pictures kept as SAME included", () => {
	let v = addVersion([], board(PNG, "a"), "2026-11-11T13:57:00.000Z");
	v = addVersion(v, board(PNG, "b"), "2026-11-11T14:20:00.000Z");
	const doc = normalizeCanvas(JSON.parse(JSON.stringify({ pages: board(PNG, "now"), versions: [...v, { savedAt: "nonsense", pages: [] }] })));
	assert.equal(doc.versions.length, 2);
	assert.equal(doc.versions[1].pages[0].elements[0].src, SAME);
	assert.deepEqual(resolve(doc.versions).map((x) => x.pages[0].elements[0].src), [PNG, PNG]);
	assert.equal(normalizeCanvas({ pages: board(PNG, "x") }).versions, undefined);
});
