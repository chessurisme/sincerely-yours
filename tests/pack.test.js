import { test } from "node:test";
import assert from "node:assert/strict";
import { packTiles } from "../src/views/thread/pack.js";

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
	const { pos } = packTiles([{ h: 10, span: 2 }], 3, G, [50, 0, 20]);
	assert.deepEqual(pos[0], { col: 1, y: 20 });
});
