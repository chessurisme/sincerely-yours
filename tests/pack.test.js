import { test } from "node:test";
import assert from "node:assert/strict";
import { emptySpaces, packTiles } from "../src/views/thread/pack.js";

const G = 10;

test("small cards go under the shortest column, in order", () => {
	const { pos, tops } = packTiles([{ h: 100, span: 1 }, { h: 50, span: 1 }, { h: 80, span: 1 }, { h: 20, span: 1 }], 3, G);
	assert.deepEqual(pos, [
		{ col: 0, y: 0 },
		{ col: 1, y: 0 },
		{ col: 2, y: 0 },
		{ col: 1, y: 60 },
	]);
	assert.deepEqual(tops, [110, 90, 90]);
});

test("a big card spans two columns where they end highest", () => {
	const { pos, tops } = packTiles([{ h: 100, span: 1 }, { h: 200, span: 2 }], 4, G);
	assert.deepEqual(pos[1], { col: 1, y: 0 });
	assert.deepEqual(tops, [110, 210, 210, 0]);
});

test("a small card after a big one fills the gap under it first", () => {
	// Columns end at 110 and 0: the 90-tall card brings column 1 to 100,
	// level with column 0 (110 minus the gap), so the big card sits on both.
	const { pos } = packTiles([{ h: 100, span: 1 }, { h: 200, span: 2 }, { h: 90, span: 1 }], 2, G);
	assert.deepEqual(pos[2], { col: 1, y: 0 });
	assert.deepEqual(pos[1], { col: 0, y: 110 });
});

test("a small card too tall for the gap is not moved up", () => {
	const { pos } = packTiles([{ h: 30, span: 1 }, { h: 200, span: 2 }, { h: 300, span: 1 }], 2, G);
	assert.deepEqual(pos[1], { col: 0, y: 40 });
	assert.deepEqual(pos[2].y, 250);
});

test("one column: big cards are one column wide", () => {
	const { pos, tops } = packTiles([{ h: 50, span: 2 }, { h: 50, span: 1 }], 1, G);
	assert.deepEqual(pos, [
		{ col: 0, y: 0 },
		{ col: 0, y: 60 },
	]);
	assert.deepEqual(tops, [120]);
});

test("cards added later go under the ones already placed", () => {
	const { pos } = packTiles([{ h: 10, span: 2 }], 3, G, { tops: [50, 0, 20], holes: [] });
	assert.deepEqual(pos[0], { col: 1, y: 20 });
});

test("a later small card moves up into a hole that fits it", () => {
	// Column 1 ends at 10, column 0 at 210: the big card leaves a 200 hole under column 1.
	// The tall cards after it can't fill it; the 60 one after them can.
	const tall = { h: 1000, span: 1 };
	const items = [{ h: 200, span: 1 }, { h: 0, span: 1 }, { h: 100, span: 2 }, tall, tall, tall, tall, { h: 60, span: 1 }];
	const { pos, holes } = packTiles(items, 2, G);
	assert.deepEqual(pos[2], { col: 0, y: 210 });
	assert.deepEqual(pos[7], { col: 1, y: 10 });
	assert.equal(holes[0].top, 80);
});

test("a hole is only filled by cards close after it", () => {
	const items = [{ h: 200, span: 1 }, { h: 0, span: 1 }, { h: 100, span: 2 }];
	for (let k = 0; k < 10; k++) items.push({ h: 1000, span: 1 });
	items.push({ h: 20, span: 1 });
	const { pos } = packTiles(items, 2, G);
	assert.notEqual(pos.at(-1).y, 10);
});

test("empty spaces: holes and the short columns' feet", () => {
	const spaces = emptySpaces({ tops: [110, 60, 210], holes: [{ col: 1, top: 10, end: 50, reach: 3 }] }, G);
	assert.deepEqual(spaces, [
		{ col: 1, top: 10, bottom: 40 },
		{ col: 0, top: 110, bottom: 200 },
		{ col: 1, top: 60, bottom: 200 },
	]);
});

// ── Filling the gaps (fillGaps) ─────────────────────────────────────────────
import { fillGaps, PHI } from "../src/views/thread/pack.js";

test("cards that can grow level the foot of the columns", () => {
	const items = [
		{ h: 300, span: 1 },
		{ h: 200, span: 1, flex: true },
	];
	const packed = packTiles(items, 2, 10);
	const out = fillGaps(items, packed, 2, 10, 300);
	assert.deepEqual(out.grow, [0, 100]);
	assert.deepEqual(out.tops, [310, 310]);
});

test("a card grows by the golden ratio at most", () => {
	const items = [
		{ h: 600, span: 1 },
		{ h: 100, span: 1, flex: true },
	];
	const out = fillGaps(items, packTiles(items, 2, 10), 2, 10, 300);
	assert.equal(out.grow[1], Math.floor(100 * PHI - 100));
	// ...and never past 1.618 times its width.
	const wide = [
		{ h: 900, span: 1 },
		{ h: 400, span: 1, flex: true },
	];
	assert.equal(fillGaps(wide, packTiles(wide, 2, 10), 2, 10, 300).grow[1], Math.floor(300 * PHI - 400));
});

test("the room is shared between the cards above a gap, and they move down together", () => {
	const items = [
		{ h: 400, span: 1 },
		{ h: 100, span: 1, flex: true },
		{ h: 100, span: 1, flex: true },
	];
	const packed = packTiles(items, 2, 10);
	const out = fillGaps(items, packed, 2, 10, 300);
	// Column 2 holds both small cards: 100 + 10 + 100 + 10 = 220, against 410.
	assert.deepEqual(out.grow, [0, 61, 61]);
	assert.equal(out.pos[2].y, packed.pos[2].y + 61);
});

test("cards that cannot grow are left alone, and one column is never touched", () => {
	const items = [
		{ h: 300, span: 1 },
		{ h: 200, span: 1 },
	];
	assert.deepEqual(fillGaps(items, packTiles(items, 2, 10), 2, 10, 300).grow, [0, 0]);
	const one = [{ h: 100, span: 1, flex: true }];
	assert.deepEqual(fillGaps(one, packTiles(one, 1, 10), 1, 10, 300).grow, [0]);
});

test("the space beside a big card is filled by the card above it", () => {
	// Two small cards of different heights, then a big one under both.
	const items = [
		{ h: 200, span: 1 },
		{ h: 120, span: 1, flex: true },
		{ h: 300, span: 2 },
	];
	const packed = packTiles(items, 2, 10);
	const out = fillGaps(items, packed, 2, 10, 300);
	assert.equal(out.pos[2].y, packed.pos[2].y); // the big card stays put
	const small = out.grow[1];
	assert.ok(small > 0 && small <= 80);
	assert.equal(packed.pos[1].y + 120 + small + 10 <= out.pos[2].y, true);
});
