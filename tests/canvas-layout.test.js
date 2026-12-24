import assert from "node:assert/strict";
import test from "node:test";
import { foldInfo } from "../src/models/canvas-folding.js";
import { makeElement } from "../src/models/canvas.js";
import { BAR, GAP, held, joinFrames, kidsOf, layoutFrame, PAD } from "../src/models/canvas-layout.js";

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
	// What is folded away takes no room: it waits a hair before the one after it ("box"), in its place in the order.
	const boxAt = PAD + 70 + GAP;
	assert.deepEqual(r.moves.get("gone"), [boxAt - 1 - 100, PAD - 1 - 10]);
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

test("the frame's gap sets the space between things, and the padding when it is bigger", () => {
	const els = [frame({ layout: "row", gap: 32 }), shape("a", 30, 100, 60, 40), shape("b", 200, 150)];
	const r = layoutFrame(els, els[0], ["a", "b"]);
	// A gap of 32 means 32 of padding too.
	assert.deepEqual(r.moves.get("a"), [32 - 30, 32 - 100]);
	assert.deepEqual(r.moves.get("b"), [32 + 60 + 32 - 200, 32 - 150]);
	assert.equal(r.w, 32 + 60 + 32 + 40 + 32);
	// A tight gap of 8 keeps the usual padding.
	const tight = [frame({ layout: "column", gap: 8 }), shape("a", 0, 0, 40, 20), shape("b", 0, 50, 40, 20)];
	const t = layoutFrame(tight, tight[0], ["a", "b"]);
	assert.deepEqual(t.moves.get("b"), [PAD, PAD + 20 + 8 - 50]);
	assert.equal(t.h, PAD + 20 + 8 + 20 + PAD);
});

test("a thing folded away out of a column, then opened, goes back to the place it had", () => {
	const mk = (hiddenIds) => {
		const els = [frame({ layout: "column", h: 600 }), shape("a", 0, 0), shape("b", 0, 100), shape("c", 0, 200), shape("d", 0, 300)];
		return { els, r: layoutFrame(els, els[0], ["a", "b", "c", "d"], new Set(hiddenIds)) };
	};
	const apply = (els, r) => {
		for (const [id, [dx, dy]] of r.moves) {
			const e = els.find((x) => x.id === id);
			e.x += dx;
			e.y += dy;
		}
	};
	// Fold "b" away: "c" and "d" close up the gap; "b" waits just before "c".
	const { els, r } = mk(["b"]);
	apply(els, r);
	const at = (id) => els.find((e) => e.id === id).y;
	assert.equal(at("c"), PAD + 20 + GAP);
	assert.ok(at("b") < at("c") && at("b") > at("a"));
	// Open it: nothing hidden. The order is a, b, c, d again.
	const open = layoutFrame(els, els[0], ["a", "b", "c", "d"]);
	apply(els, open);
	assert.deepEqual(["a", "b", "c", "d"].map(at), [0, 1, 2, 3].map((i) => PAD + i * (20 + GAP)));
});

test("a frame with a layout keeps the things it was given: passing over it doesn't join, dragging in or out does", () => {
	const els = [frame({ layout: "column", kids: ["a"] }), shape("a", 10, 10), shape("passer", 20, 100)];
	// "passer" lies inside, but nobody dragged it there: it isn't laid out.
	assert.deepEqual(kidsOf(els, els[0]), ["a"]);
	const r = layoutFrame(els, els[0], kidsOf(els, els[0]));
	assert.equal(r.moves.has("passer"), false);
	// Dragged in by hand: it joins. Dragged out: it leaves.
	joinFrames(els, ["passer"]);
	assert.deepEqual(els[0].kids, ["a", "passer"]);
	els[1].x = 900;
	joinFrames(els, ["a"]);
	assert.deepEqual(els[0].kids, ["passer"]);
	// A frame saved before kids were kept takes what lies inside it, once.
	const old = [frame({ layout: "row" }), shape("x", 10, 10)];
	assert.deepEqual(kidsOf(old, old[0]), ["x"]);
});
