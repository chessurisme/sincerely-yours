import test from "node:test";
import assert from "node:assert/strict";
import { roomFor } from "../src/models/canvas-room.js";

const col = (n) => Array.from({ length: n }, (_, i) => ({ key: `c${i}`, x: 100, y: i * 50, w: 80, h: 40 }));

test("cards a line crosses are pushed clear of it", () => {
	// A line left to right through the third card of a column.
	const units = col(5);
	const out = roomFor(units, [{ x1: 0, y1: 120, x2: 300, y2: 120 }], 10);
	for (const u of units) {
		const [dx, dy] = out.get(u.key) || [0, 0];
		assert.equal(dx, 0);
		const top = u.y + dy;
		assert.ok(top + u.h <= 110 || top >= 130, `${u.key} is clear of the line`);
	}
});

test("the order of the column is kept and cards do not pile up", () => {
	const units = col(5);
	const out = roomFor(units, [{ x1: 0, y1: 120, x2: 300, y2: 120 }], 10);
	const ys = units.map((u) => u.y + (out.get(u.key)?.[1] || 0));
	for (let i = 1; i < ys.length; i++) assert.ok(ys[i] >= ys[i - 1] + 40, "no overlap");
});

test("a line that crosses nothing moves nothing", () => {
	assert.equal(roomFor(col(3), [{ x1: 0, y1: 500, x2: 300, y2: 500 }]).size, 0);
});

test("a line that runs up and down pushes sideways", () => {
	const row = Array.from({ length: 3 }, (_, i) => ({ key: `r${i}`, x: i * 100, y: 100, w: 80, h: 40 }));
	const out = roomFor(row, [{ x1: 140, y1: 0, x2: 140, y2: 300 }], 10);
	assert.ok(out.size > 0);
	for (const d of out.values()) assert.equal(d[1], 0);
});

test("cards beside the strip stay where they are", () => {
	const units = [...col(3), { key: "far", x: 600, y: 100, w: 80, h: 40 }];
	const out = roomFor(units, [{ x1: 0, y1: 60, x2: 300, y2: 60 }], 10);
	assert.equal(out.has("far"), false);
});
