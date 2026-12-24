import test from "node:test";
import assert from "node:assert/strict";
import { cellSize, onPicture, placeLoupe, toHex } from "../src/models/color-loupe.js";

test("a square covers one pixel as shown, never less than one of the picture's", () => {
	assert.equal(cellSize(4000, 400), 10);
	assert.equal(cellSize(100, 400), 1);
	assert.equal(cellSize(100, 0), 1);
});

test("the spot stays on the picture", () => {
	assert.deepEqual(onPicture({ x: -20, y: 900 }, 300, 200), { x: 0.5, y: 199.5 });
	assert.deepEqual(onPicture({ x: 12, y: 30 }, 300, 200), { x: 12, y: 30 });
});

test("the loupe sits over the spot, under it near the top, and inside the edges", () => {
	const room = { width: 375, height: 800, boxWidth: 200, boxHeight: 250 };
	assert.deepEqual(placeLoupe({ ...room, x: 180, y: 500 }), { below: false, shift: 0 });
	assert.equal(placeLoupe({ ...room, x: 180, y: 100 }).below, true);
	assert.equal(placeLoupe({ ...room, x: 10, y: 500 }).shift, 98);
	assert.equal(placeLoupe({ ...room, x: 370, y: 500 }).shift, -103);
	// Too short for either side: the one with more room.
	assert.equal(placeLoupe({ ...room, height: 300, x: 180, y: 200 }).below, false);
});

test("a color is written as #rrggbb", () => assert.equal(toHex([14, 94, 99, 255]), "#0e5e63"));
