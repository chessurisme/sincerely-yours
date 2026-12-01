import assert from "node:assert/strict";
import { test } from "node:test";
import { stepStars } from "../src/models/constellation.js";
import { neighborsOf, quantize } from "../src/models/space-score.js";

const node = (x, y = 0) => ({ x, y, vx: 0, vy: 0, size: 3, mass: 1 });

test("a held star pulls its connected neighbor without being moved by the simulation", () => {
	const held = node(0), neighbor = node(40);
	held.x = -50;
	const links = [{ a: 0, b: 1, rest: 40, strength: 0.8 }];
	for (let i = 0; i < 30; i++) stepStars([held, neighbor], links, held);
	assert.equal(held.x, -50);
	assert.ok(neighbor.x < 20, "the other end follows the dragged star");
});

test("a fast drag leaves its neighbor trailing at a steady distance, then it comes back without bouncing past", () => {
	// About 600 px/s on screen, as in the reference recording of a grabbed star.
	const held = node(0), neighbor = node(30);
	const links = [{ a: 0, b: 1, rest: 30, strength: 0.8 }];
	const gaps = [];
	for (let i = 0; i < 120; i++) {
		held.x -= 3.4;
		stepStars([held, neighbor], links, held);
		gaps.push(neighbor.x - held.x);
	}
	const late = gaps.slice(-30);
	assert.ok(Math.max(...late) - Math.min(...late) < 6, "the trail holds its length instead of falling further behind");
	assert.ok(late[0] > 50 && late[0] < 110, `the thread stretches to a comet's tail (${late[0].toFixed(1)})`);
	let least = Infinity;
	for (let i = 0; i < 120; i++) {
		stepStars([held, neighbor], links, held);
		least = Math.min(least, neighbor.x - held.x);
	}
	assert.ok(least > 24, "it comes back near its thread's length, never swinging through the held star");
});

test("overlapping circles separate and a connected graph settles without escaping", () => {
	const nodes = [node(0), node(0), node(15, 20), node(-15, 20)];
	const links = [1, 2, 3].map(b => ({ a: 0, b, rest: 35, strength: 0.8 }));
	let energy;
	for (let i = 0; i < 1000; i++) energy = stepStars(nodes, links);
	assert.ok(energy < 0.0005);
	for (const n of nodes) assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && Math.hypot(n.x, n.y) < 100);
	assert.ok(Math.hypot(nodes[0].x - nodes[1].x, nodes[0].y - nodes[1].y) > 12);
});

test("Look can find a visual match beyond the mixed shortlist, excluding carousels in Only images", () => {
	const same = quantize([1, 0]), other = quantize([0, 1]);
	const from = { id: "source", t: same, l: same, pic: true, isPicture: true };
	const words = Array.from({ length: 40 }, (_, i) => ({ id: `words-${i}`, t: same, l: other, pic: true, isPicture: true }));
	const visual = { id: "visual", t: other, l: same, pic: true, isPicture: true };
	const carousel = { ...visual, id: "carousel", isPicture: false };
	const cards = [from, ...words, carousel, visual], importance = new Map();
	assert.equal(neighborsOf(from, cards, importance).some(e => e.to === "visual"), false);
	const look = neighborsOf(from, cards, importance, { mix: { meaning: 0.15, look: 0.65, color: 0.12 }, picturesOnly: true });
	assert.equal(look[0].to, "visual");
	assert.equal(look.some(e => e.to === "carousel" || e.to === "source"), false);
	assert.equal(neighborsOf({ id: "unplaced" }, cards, importance), null);
});

test("Connect to filters the full candidate pool before taking the nearest cards", () => {
	const same = quantize([1, 0]), from = { id: "source", t: same, kind: "image" };
	const photos = Array.from({ length: 40 }, (_, i) => ({ id: `photo-${i}`, t: same, kind: "image" }));
	const song = { id: "song", t: quantize([0.3, Math.sqrt(0.91)]), kind: "music" };
	const cards = [from, ...photos, song], importance = new Map();
	assert.equal(neighborsOf(from, cards, importance).some(e => e.to === "song"), false);
	assert.deepEqual(neighborsOf(from, cards, importance, { types: ["music"] }).map(e => e.to), ["song"]);
	assert.deepEqual(neighborsOf(from, cards, importance, { types: ["pdf"] }), []);
});
