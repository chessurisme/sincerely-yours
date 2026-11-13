import assert from "node:assert/strict";
import test from "node:test";
import { foldInfo, makeElement } from "../src/models/canvas.js";
import { BAR, GAP, held, layoutFrame, PAD } from "../src/models/canvas-layout.js";

const shape = (id, x, y, w = 40, h = 20, extra = {}) => makeElement("shape", { id, x, y, w, h, ...extra });
const frame = (extra = {}) => makeElement("frame", { id: "f", x: 0, y: 0, w: 400, h: 300, ...extra });

test("a frame holds what lies wholly inside it", () => {
	const els = [frame(), shape("in", 10, 10), shape("half", 380, 10), shape("out", 500, 500)];
	assert.deepEqual(held(els, els[0]), ["in"]);
});

test("a row lines things up left to right, a gap apart, and the frame fits them", () => {
	const els = [frame({ layout: "row" }), shape("b", 200, 150), shape("a", 30, 100, 60, 40)];
	const r = layoutFrame(els, els[0], ["a", "b"]);
	// "a" is the one on the left, so it goes first, at the padding.
	assert.deepEqual(r.moves.get("a"), [PAD - 30, PAD - 100]);
	assert.deepEqual(r.moves.get("b"), [PAD + 60 + GAP - 200, PAD - 150]);
	assert.equal(r.w, PAD + 60 + GAP + 40 + PAD);
	assert.equal(r.h, 40 + PAD * 2);
});

test("a column goes top to bottom and a grid wraps at the frame's width", () => {
	const col = [frame({ layout: "column" }), shape("a", 0, 100, 40, 20), shape("b", 0, 10, 80, 30)];
	const r = layoutFrame(col, col[0], ["a", "b"]);
	assert.deepEqual(r.moves.get("b"), [PAD, PAD - 10]);
	assert.equal(r.w, 80 + PAD * 2);
	assert.equal(r.h, PAD + 30 + GAP + 20 + PAD);
	// A grid 100 wide takes one 40 wide cell across (40 + gap + 40 > 68).
	const grid = [frame({ layout: "grid", w: 100 }), shape("a", 0, 0), shape("b", 60, 0), shape("c", 0, 50)];
	const g = layoutFrame(grid, grid[0], ["a", "b", "c"]);
	assert.equal(g.w, 100);
	assert.equal(g.h, PAD + 20 + GAP + 20 + GAP + 20 + PAD - 0);
});

test("a group moves as one block, what is folded away is left out, and a frame inside carries its things", () => {
	const els = [
		frame({ layout: "row" }),
		shape("g1", 10, 10, 30, 20, { group: "g" }),
		shape("g2", 50, 10, 30, 20, { group: "g" }),
		shape("gone", 100, 10),
		shape("box", 150, 10, 60, 40),
		makeElement("frame", { id: "inner", x: 220, y: 10, w: 100, h: 80 }),
		shape("kid", 230, 20, 20, 20),
	];
	const r = layoutFrame(els, els[0], ["g1", "g2", "gone", "box", "inner", "kid"], new Set(["gone"]));
	// The group is 70 wide and starts at the padding; both parts move the same.
	assert.deepEqual(r.moves.get("g1"), [PAD - 10, PAD - 10]);
	assert.deepEqual(r.moves.get("g2"), [PAD - 10, PAD - 10]);
	assert.equal(r.moves.has("gone"), false);
	// The frame inside moves, and its thing with it, by the same step.
	assert.deepEqual(r.moves.get("kid"), r.moves.get("inner"));
});

test("nothing to set in order, or no layout, gives nothing", () => {
	assert.equal(layoutFrame([frame({ layout: "row" })], frame({ layout: "row" }), []), null);
	const els = [frame(), shape("a", 10, 10)];
	assert.equal(layoutFrame(els, els[0], ["a"]), null);
});

test("a collapsed frame hides what it holds, the lines held to it, and counts the things", () => {
	const els = [
		frame({ collapsed: true, fullH: 300, h: BAR, holds: ["a", "b"] }),
		shape("a", 10, 10),
		shape("b", 100, 10),
		shape("c", 10, 400),
		makeElement("line", { id: "l1", from: { id: "a", side: "r" }, to: { id: "b", side: "l" } }),
		makeElement("line", { id: "l2", from: { id: "b", side: "r" }, to: { id: "c", side: "l" } }),
	];
	const fold = foldInfo(els);
	assert.deepEqual([...fold.hidden].sort(), ["a", "b", "l1", "l2"]);
	assert.equal(fold.count.get("f"), 2);
	assert.deepEqual([...fold.under.get("f")].sort(), ["a", "b", "l1", "l2"]);
	assert.equal(fold.sides.get("f"), "r");
	// Open, it hides nothing but can still be folded.
	const open = foldInfo(els.map((e) => (e.id === "f" ? { ...e, collapsed: false } : e)));
	assert.equal(open.hidden.size, 0);
	assert.equal(open.sides.has("f"), true);
});
