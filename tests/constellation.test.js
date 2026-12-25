import assert from "node:assert/strict";
import { test } from "node:test";
import { arrivalSpot, feelingOf, spaceLinks, spaceRadius, stepSpace, stepStars } from "../src/models/constellation.js";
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

test("the whole space joins each card to its two closest, once per pair, above the floor", () => {
	const index = new Map([["a", 0], ["b", 1], ["c", 2], ["d", 3]]);
	const rows = [
		{ id: "a", all: [{ to: "b", s: 90 }, { to: "gone", s: 80 }, { to: "c", s: 70 }, { to: "d", s: 60 }] },
		{ id: "b", all: [{ to: "a", s: 90 }, { to: "d", s: 10 }] },
		{ id: "c", all: [] },
	];
	const links = spaceLinks(rows, index, 18);
	assert.deepEqual(links.map((l) => [l.a, l.b]), [[0, 1], [0, 2]], "a card not shown is skipped, a pair is one thread, a weak one stays out");
});

test("an arriving star shows beside a star it is joined to, or at the group's edge", () => {
	const nodes = [{ x: 40, y: 0, shown: true }, { x: 0, y: 0, shown: false }, { x: 0, y: 0, shown: false }];
	const links = [{ a: 0, b: 1 }];
	const near = arrivalSpot(1, nodes, links, () => 0);
	assert.ok(Math.hypot(near.x - 40, near.y) < 12, "beside its joined star");
	const alone = arrivalSpot(2, nodes, links, () => 0.25);
	assert.ok(Math.hypot(alone.x, alone.y) > 40, "a lone star comes in past the edge");
});

test("the whole space grows as a disc: wider with more stars, never escaping its edge", () => {
	const grow = (count) => {
		const nodes = Array.from({ length: count }, (_, i) => ({ x: 0, y: 0, vx: 0, vy: 0, size: 1.6, mass: 1, shown: false, order: i }));
		let seed = 3;
		const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
		for (let i = 0; i < count; i++) { Object.assign(nodes[i], arrivalSpot(i, nodes, [], rand), { shown: true }); for (let k = 0; k < 4; k++) stepSpace(nodes, []); }
		for (let k = 0; k < 600; k++) stepSpace(nodes, []);
		return Math.max(...nodes.map((n) => Math.hypot(n.x, n.y)));
	};
	const small = grow(30), big = grow(120);
	assert.ok(big > small * 1.5, `more stars take more room (${small.toFixed(0)} → ${big.toFixed(0)})`);
	assert.ok(big < spaceRadius(120) * 1.25, "and stay inside the edge the camera frames");
});

test("the whole space is one round sky: stars of every feeling share it, out to its edge", () => {
	const count = 300;
	const feelings = ["", "yellow", "", "green", "blue"];
	let seed = 5;
	const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
	const nodes = Array.from({ length: count }, (_, i) => ({ x: 0, y: 0, vx: 0, vy: 0, size: 1.6, mass: 1, shown: false, order: i, feeling: feelings[i % 5] }));
	const links = nodes.slice(1).map((_, i) => ({ a: i + 1, b: Math.floor(rand() * (i + 1)), rest: 16, strength: 0.8 }));
	for (let i = 0; i < count; i++) { Object.assign(nodes[i], arrivalSpot(i, nodes, i ? [links[i - 1]] : [], rand), { shown: true }); stepSpace(nodes, links); }
	for (let k = 0; k < 500; k++) stepSpace(nodes, links);
	const edge = spaceRadius(count);
	const radii = nodes.map((n) => Math.hypot(n.x, n.y));
	assert.ok(Math.max(...radii) < edge + 4, "all inside the one circle that is drawn");
	const outer = radii.filter((r) => r > edge * Math.SQRT1_2).length;
	assert.ok(outer > count * 0.35 && outer < count * 0.65, `an even fill: the outer half holds ${outer} of ${count}`);
	for (const f of ["yellow", "green", "blue"]) {
		const own = nodes.filter((n) => n.feeling === f);
		const off = Math.hypot(own.reduce((s, n) => s + n.x, 0), own.reduce((s, n) => s + n.y, 0)) / own.length;
		assert.ok(off < edge * 0.3, `${f} stars are spread through it, not off in a circle of their own`);
	}
});

test("a star glows in the mood color most of its card's feelings share", () => {
	assert.equal(feelingOf(["Calm", "Excited", "Peaceful"]), "green");
	assert.equal(feelingOf(["excited", "calm"]), "yellow", "a tie goes to the first feeling");
	assert.equal(feelingOf([]), "");
	assert.equal(feelingOf(["not a feeling"]), "");
});

test("the constellation's stars fill its whole circle, out to the edge, not a clump in the middle", async () => {
	const { layoutStars, STAR_EDGE } = await import("../src/models/constellation.js");
	const n = 24;
	// Close scores, as most lists have: they used to bunch every star near the middle.
	const scores = Array.from({ length: n }, (_, i) => 0.7 + (i % 5) * 0.03);
	const pairs = scores.map((_, i) => scores.map((_, j) => (i === j ? 1 : ((i * 7 + j * 3) % 10) / 10)));
	const [middle, ...stars] = layoutStars(scores, pairs);
	assert.deepEqual(middle, { x: 0, y: 0 });
	const radii = stars.map((p) => Math.hypot(p.x, p.y));
	assert.ok(Math.max(...radii) > STAR_EDGE * 0.85, "the furthest stars reach near the circle's edge");
	assert.ok(Math.max(...radii) <= STAR_EDGE, "and stay inside it");
	// An even fill: about as many stars in the outer half of the circle's area as in the inner half.
	const outer = radii.filter((r) => r > STAR_EDGE * 0.92 * Math.SQRT1_2).length;
	assert.ok(outer >= n * 0.35 && outer <= n * 0.65, `outer half holds ${outer} of ${n}`);
	// No two stars on top of each other.
	let least = Infinity;
	for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) least = Math.min(least, Math.hypot(stars[i].x - stars[j].x, stars[i].y - stars[j].y));
	assert.ok(least > 14, `closest pair ${least.toFixed(1)} apart`);
	// The closest card still sits nearer the middle than the furthest.
	const best = scores.indexOf(Math.max(...scores)), worst = scores.indexOf(Math.min(...scores));
	assert.ok(radii[best] < radii[worst]);
});
