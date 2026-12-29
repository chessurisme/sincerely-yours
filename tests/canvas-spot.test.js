import test from "node:test";
import assert from "node:assert/strict";
import { bounds, overlaps } from "../src/models/canvas-boxes.js";
import { copyStep, freeSpot, inView } from "../src/models/canvas-spot.js";

const ROOM = { x: 0, y: 0, w: 900, h: 700 };
const card = (x, y, w = 224, h = 160) => ({ type: "card", x, y, w, h });

/** Adds cards of these heights one by one. */
function add(heights, room = ROOM, els = []) {
	for (const h of heights) els.push(card(...freeSpot({ w: 224, h }, room, els), 224, h));
	return els;
}

test("cards fill a row in the middle, left to right, on one line", () => {
	const els = add([160, 300, 80]);
	assert.deepEqual(els.map((e) => [e.x, e.y]), [[82, 270], [338, 270], [594, 270]]);
});

test("a full row goes on in a row below its tallest card", () => {
	const els = add([160, 300, 80, 160, 160]);
	assert.deepEqual(els.slice(3).map((e) => [e.x, e.y]), [[82, 602], [338, 602]]);
});

test("a row nudged by snapping keeps all its columns", () => {
	const room = { ...ROOM, w: 224 * 2 + 32 };
	assert.deepEqual(freeSpot({ w: 224, h: 160 }, room, [card(-7, 270)]), [249, 270]);
});

test("many cards of all sizes never touch, also where only one fits across", () => {
	for (const room of [ROOM, { x: -50, y: 20, w: 300, h: 600 }]) {
		const els = add(Array.from({ length: 30 }, (_, i) => 60 + ((i * 97) % 340)), room);
		els.forEach((a, i) => els.slice(i + 1).forEach((b) => assert.ok(!overlaps(bounds(a), bounds(b)))));
	}
});

test("a frame or a line is not in the way", () => {
	const els = [{ type: "frame", x: 0, y: 0, w: 900, h: 700 }, { type: "arrow", x1: 0, y1: 0, x2: 900, y2: 700, x: 0, y: 0, w: 900, h: 700 }];
	assert.deepEqual(freeSpot({ w: 224, h: 160 }, ROOM, els), [82, 270]);
});

test("something big in the middle, and a spot that was cleared, are worked around", () => {
	const [x, y] = freeSpot({ w: 224, h: 160 }, ROOM, [{ type: "shape", x: -500, y: -500, w: 2000, h: 1500 }]);
	assert.deepEqual([x, y], [82, 1032]);
	const els = add([160, 160, 160]);
	const gone = els.splice(1, 1)[0];
	assert.deepEqual(freeSpot({ w: 224, h: 160 }, ROOM, els), [gone.x, gone.y]);
});

test("a copy repeats the last step while it lands in view, and stays near when it would not", () => {
	const from = { x: 500, y: 100, w: 200, h: 100 };
	assert.deepEqual(copyStep(from, null, ROOM), [24, 24]);
	assert.deepEqual(copyStep(from, [0, 0], ROOM), [24, 24]);
	assert.deepEqual(copyStep(from, [250, 0], ROOM), [250, 0]);
	assert.deepEqual(copyStep(from, [400, 0], ROOM), [24, 24]);
	assert.deepEqual(copyStep(from, [0, -900], ROOM), [24, 24]);
});

test("in view: half of a thing, or most of the screen for one bigger than it", () => {
	assert.equal(inView({ x: 750, y: 0, w: 200, h: 100 }, ROOM), true);
	assert.equal(inView({ x: 850, y: 0, w: 200, h: 100 }, ROOM), false);
	assert.equal(inView({ x: 850, y: 0, w: 200, h: 100 }, ROOM, 0), true);
	assert.equal(inView({ x: 100, y: 300, w: 200, h: 0 }, ROOM), true, "a flat line");
	assert.equal(inView({ x: -500, y: -500, w: 3000, h: 3000 }, ROOM), true);
});
