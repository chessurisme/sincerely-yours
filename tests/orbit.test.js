// Same Orbit's rounds, where things sit in the Orbits view, and what an Index keeps for both.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isShape, shapeOf, SHAPES } from "../src/config/orbit-shapes.js";
import { mergeIndexLists } from "../src/models/index-merge.js";
import { addEntry, makeIndex, normalizeIndexes } from "../src/models/index-rules.js";
import { GALAXY, galaxyPlan, PLANET, ringPlaces, skyPlaces, slot } from "../src/models/orbit-map.js";
import { cleanRound, freeShapes, likelyIndexes, nameGroup, nextCard, pickRound, place, progress, putOff, rogues, startRound } from "../src/models/orbit-round.js";

const at = (d) => new Date(Date.UTC(2026, 0, d)).toISOString();
const note = (id, d, more = {}) => ({ id, title: id, body: "", tags: [], createdAt: at(d), updatedAt: at(d), ...more });
const index = (id, noteIds = [], more = {}) => ({ ...makeIndex({ id, name: id, noteIds, now: at(1) }), ...more });

test("rogues are the cards in no Index, newest first, without private ones", () => {
	const notes = [note("a", 1), note("b", 3), note("c", 2), note("p", 4, { tags: ["private"] }), note("in", 5)];
	assert.deepEqual(rogues(notes, [index("x", ["in"])]).map((n) => n.id), ["b", "c", "a"]);
});

test("a round starts at the newest card and follows what is close to it", () => {
	const cards = [note("new", 9), note("mid", 8), note("near", 2), note("nearer", 1)];
	const rows = { new: { all: [{ to: "near", s: 0.6 }, { to: "gone", s: 0.99 }] }, near: { all: [{ to: "nearer", s: 0.9 }] } };
	assert.deepEqual(pickRound(cards, (id) => rows[id], { size: 3 }), ["new", "near", "nearer"]);
	assert.deepEqual(pickRound(cards, undefined, { size: 2 }), ["new", "mid"], "with nothing close, the next newest");
});

test("cards put off come back last, the longest waiting first", () => {
	const cards = [note("a", 9), note("b", 8), note("c", 7)];
	assert.deepEqual(pickRound(cards, undefined, { later: { a: at(5), b: at(4) } }), ["c", "b", "a"]);
	assert.deepEqual(pickRound(cards, undefined, { later: { a: at(5) }, size: 2 }), ["b", "c"]);
});

test("the Indexes offered are the ones the round's cards are close to", () => {
	const all = [index("far", ["z"]), index("close", ["y"]), index("pinned", [], { pinnedAt: at(2) })];
	const rowOf = (id) => (id === "a" ? { all: [{ to: "y", s: 0.7 }] } : null);
	assert.deepEqual(likelyIndexes(["a"], all, rowOf, 2).map((x) => x.id), ["close", "pinned"]);
});

test("a round goes from card to card, and a card is only in one place", () => {
	const start = startRound(["a", "b", "c", "d"]);
	let r = place(start, "a", { shape: "leaf" });
	r = place(r, "b", { key: "new:a" });
	r = place(r, "c", { index: { id: "i", name: "Trips" }, shape: "ring" });
	assert.equal(nextCard(r), "d");
	r = putOff(r, "d");
	assert.equal(nextCard(r), "");
	assert.deepEqual(progress(r), { done: 4, all: 4 });
	assert.deepEqual(r.groups.map((g) => [g.shape, g.name, g.cards]), [["leaf", "", ["a", "b"]], ["ring", "Trips", ["c"]]]);
	assert.equal(nameGroup(r, "new:a", "Soups").groups[0].name, "Soups");
	assert.deepEqual(start.groups, [], "the round before is as it was, for Undo");
	assert.ok(!freeShapes(r).some((s) => s.id === "leaf"));
	assert.equal(freeShapes({ groups: SHAPES.map((s) => ({ shape: s.id })) }).length, SHAPES.length, "all of them once they run out");
});

test("a round lets go of cards that are gone, and of an Index deleted since", () => {
	let r = place(startRound(["a", "b", "c"]), "a", { shape: "leaf" });
	r = place(r, "b", { index: { id: "i", name: "Trips" }, shape: "ring" });
	assert.equal(cleanRound(r, new Set(["a", "b", "c"]), new Set(["i"])), r);
	const clean = cleanRound(r, new Set(["b", "c"]), new Set());
	assert.deepEqual(clean.cards, ["b", "c"]);
	assert.equal(clean.groups.length, 1);
	assert.ok(!("index" in clean.groups[0]) && clean.groups[0].name === "Trips");
	assert.equal(cleanRound({ cards: "x" }, new Set(), new Set()), null);
});

test("an Index keeps its shape, its place and its Orbits view, and nothing made up", () => {
	const spot = { x: 12.4, y: -9, at: at(3) };
	const [good, bad] = normalizeIndexes([index("a", [], { shape: "leaf", view: "orbits", spot }), index("b", [], { shape: "nope", view: "cube", spot: { x: "1", y: 2 } })]);
	assert.deepEqual([good.shape, good.view, good.spot], ["leaf", "orbits", { x: 12, y: -9, at: at(3) }]);
	assert.ok(!("shape" in bad) && !("view" in bad) && !("spot" in bad));
	assert.ok(isShape(shapeOf(bad).id));
	assert.equal(shapeOf(bad), shapeOf({ id: "b" }), "always the same one");
});

test("two devices: the galaxy moved last wins, and a rename made elsewhere stays", () => {
	const base = index("a", [], { updatedAt: at(1) });
	const moved = { ...base, spot: { x: 5, y: 5, at: at(4) }, updatedAt: at(4) };
	const later = { ...base, spot: { x: 9, y: 9, at: at(6) }, updatedAt: at(6) };
	for (const [x, y] of [[moved, later], [later, moved]]) assert.equal(mergeIndexLists([x], [y]).list[0].spot.x, 9);
	const grown = addEntry(base, "note", "n", at(8));
	assert.equal(mergeIndexLists([later], [grown]).list[0].spot.x, 9, "the copy that never moved doesn't take it back");
});

test("cards on rings never touch, however many there are", () => {
	for (const n of [1, 5, 9, 10, 40, 120]) {
		const spots = ringPlaces(n).map((p) => [p.r * Math.cos(p.a), p.r * Math.sin(p.a)]);
		assert.equal(spots.length, n);
		for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) assert.ok(Math.hypot(spots[i][0] - spots[j][0], spots[i][1] - spots[j][1]) >= PLANET.h, `${n} cards: ${i} and ${j}`);
	}
	const plan = galaxyPlan(12, 3);
	assert.ok(plan.moonPlaces[0].r > plan.cardPlaces[11].r + PLANET.h, "sections circle outside the cards");
	assert.ok(plan.reach > plan.moonPlaces[2].r);
});

test("galaxies float apart, and moving one leaves the rest where they were", () => {
	const spots = Array.from({ length: 80 }, (_, i) => slot(i));
	for (let i = 0; i < 80; i++) for (let j = i + 1; j < 80; j++) assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y) >= GALAXY * 1.9, `${i} and ${j}`);
	const all = Array.from({ length: 6 }, (_, i) => ({ ...index(`i${i}`), createdAt: at(i + 1) }));
	const before = skyPlaces(all);
	const moved = all.map((x) => (x.id === "i1" ? { ...x, spot: { x: 4000, y: 4000, at: at(9) } } : x));
	const after = skyPlaces(moved);
	assert.deepEqual(after.get("i1"), { x: 4000, y: 4000 });
	for (const id of ["i0", "i2", "i5"]) assert.deepEqual(after.get(id), before.get(id));
	const onto = skyPlaces(all.map((x) => (x.id === "i1" ? { ...x, spot: { ...before.get("i3"), at: at(9) } } : x)));
	const [p, q] = [onto.get("i1"), onto.get("i3")];
	assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > GALAXY, "one put on another's slot moves that one aside");
});
