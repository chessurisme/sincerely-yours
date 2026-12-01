import assert from "node:assert/strict";
import test from "node:test";
import { existingGaps, gapSnap } from "../src/models/canvas-gaps.js";

const box = (x, y, w, h) => ({ x, y, w, h });

test("finds the gaps between things side by side", () => {
	const gaps = existingGaps([box(0, 0, 100, 50), box(140, 0, 100, 50), box(0, 200, 100, 50)]);
	assert.deepEqual(gaps.filter((g) => g.axis === "x").map((g) => g.size), [40]);
	assert.deepEqual(gaps.filter((g) => g.axis === "y").map((g) => g.size), [150]);
});

test("lands the same distance from a neighbor as an existing gap", () => {
	const others = [box(0, 0, 100, 50), box(140, 0, 100, 50), box(0, 300, 100, 50)];
	const gaps = existingGaps(others);
	// A box 100 wide, 3 off from sitting 40 right of the second thing (x = 280).
	const r = gapSnap(box(0, 0, 100, 50), others, gaps, 283, 0, 6);
	assert.equal(r.x.d, -3);
	assert.equal(r.x.guides.length, 2);
});

test("centres between two things", () => {
	const others = [box(0, 0, 100, 50), box(300, 0, 100, 50)];
	// Room is 200 wide; a 60 wide box is centred at x = 170.
	const r = gapSnap(box(0, 0, 60, 50), others, existingGaps(others), 173, 0, 6);
	assert.equal(r.x.d, -3);
});

test("does nothing when far from every gap, or beside nothing", () => {
	const others = [box(0, 0, 100, 50), box(140, 0, 100, 50)];
	const gaps = existingGaps(others);
	assert.equal(gapSnap(box(0, 0, 100, 50), others, gaps, 500, 0, 6).x, null);
	assert.equal(gapSnap(box(0, 0, 100, 50), others, gaps, 283, 400, 6).x, null);
});
