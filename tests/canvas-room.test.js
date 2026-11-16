import test from "node:test";
import assert from "node:assert/strict";
import { crosses } from "../src/models/canvas-room.js";

const box = { x: 100, y: 100, w: 100, h: 100 };

test("a way straight through a box crosses it", () => {
	assert.equal(crosses({ x1: 0, y1: 150, x2: 400, y2: 150 }, box), true);
	assert.equal(crosses({ x1: 0, y1: 0, x2: 400, y2: 400 }, box), true);
});

test("a way past a box does not cross it", () => {
	assert.equal(crosses({ x1: 0, y1: 300, x2: 400, y2: 300 }, box), false);
	assert.equal(crosses({ x1: 0, y1: 210, x2: 400, y2: 210 }, box), false);
});

test("pad counts a near miss as a crossing", () => {
	assert.equal(crosses({ x1: 0, y1: 210, x2: 400, y2: 210 }, box, 20), true);
});

test("a way that stops before the box does not cross it", () => {
	assert.equal(crosses({ x1: 0, y1: 150, x2: 50, y2: 150 }, box), false);
});

test("a way that starts inside the box crosses it", () => {
	assert.equal(crosses({ x1: 150, y1: 150, x2: 400, y2: 400 }, box), true);
});

test("a way that is a point crosses only what holds it", () => {
	assert.equal(crosses({ x1: 150, y1: 150, x2: 150, y2: 150 }, box), true);
	assert.equal(crosses({ x1: 0, y1: 0, x2: 0, y2: 0 }, box), false);
});
