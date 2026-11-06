import assert from "node:assert/strict";
import { test } from "node:test";
import { NONE } from "../src/models/space-score.js";
import { alike, nebulaTitle, tightGroups } from "../src/models/space-groups.js";

// Parts: meaning, look, color, tags, box, links, time (0-100, or NONE).
const about = (to, s = 70) => ({ to, s, parts: [80, NONE, NONE, 0, 0, 0, 0] });
const sameWeek = (to) => ({ to, s: 60, parts: [20, NONE, NONE, 0, 0, 0, 100] });

/** Rows where each listed pair is close both ways, closest first. */
function rows(pairs, make = about) {
	const all = new Map();
	for (const [a, b] of pairs) {
		for (const [x, y] of [[a, b], [b, a]]) {
			if (!all.has(x)) all.set(x, []);
			all.get(x).push(make(y));
		}
	}
	return (id) => ({ all: all.get(id) || [] });
}

const clique = (ids) => ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b]));

test("cards close only by week or color aren't alike", () => {
	assert.equal(alike(about("x")), true);
	assert.equal(alike(sameWeek("x")), false);
	assert.equal(alike({ to: "x", s: 60, parts: [20, NONE, 95, 0, 0, 0, 0] }), false);
});

test("a tight group is found", () => {
	const ids = ["a", "b", "c", "d", "e"];
	const groups = tightGroups(ids, rows(clique(ids)));
	assert.equal(groups.length, 1);
	assert.deepEqual([...groups[0].ids].sort(), ids);
});

test("a chain doesn't pull unrelated cards into a group", () => {
	const cats = ["c1", "c2", "c3", "c4", "c5"];
	const chain = ["x1", "x2", "x3", "x4", "x5", "x6"];
	// The cats are one tight group; c5 is also next to x1, and x1 ... x6 only one after another.
	const pairs = [...clique(cats), ["c5", "x1"], ...chain.slice(1).map((x, i) => [chain[i], x])];
	const groups = tightGroups([...cats, ...chain], rows(pairs));
	assert.equal(groups.length, 1);
	assert.deepEqual([...groups[0].ids].sort(), cats);
});

test("two groups touching at one card stay two", () => {
	const a = ["a1", "a2", "a3", "a4", "a5"];
	const b = ["b1", "b2", "b3", "b4", "b5"];
	const groups = tightGroups([...a, ...b], rows([...clique(a), ...clique(b), ["a1", "b1"]]));
	assert.equal(groups.length, 2);
	assert.deepEqual(groups.map((g) => [...g.ids].sort()).sort(), [a, b]);
});

const card = (title, tags = [], article) => ({ id: title, title, tags, body: "", ...(article ? { article } : {}) });

test("a nebula is named by what most of its cards share", () => {
	// A tag on 2 of 10 cards isn't the group's name.
	const ten = Array.from({ length: 10 }, (_, i) => card(`Sourdough loaf ${i}`, i < 2 ? ["travel"] : ["baking"]));
	assert.equal(nebulaTitle(ten), "Baking");
	const two = Array.from({ length: 5 }, (_, i) => card(`Card ${i}`, ["coffee", "mornings"]));
	assert.equal(nebulaTitle(two), "Coffee & Mornings");
});

test("without shared tags, a shared emotion or a title word names it", () => {
	const moody = Array.from({ length: 5 }, (_, i) => card(`Letter ${i}`, [], { title: "", emotions: ["nostalgic"] }));
	assert.equal(nebulaTitle(moody), "Nostalgic");
	const titled = ["Rainy window", "Rainy walk home", "Night rain, rainy street", "Rainy jazz", "Tea"].map((t) => card(t));
	assert.equal(nebulaTitle(titled), "Rainy");
	assert.equal(nebulaTitle([card("Alpha"), card("Beta"), card("Gamma")]), "Alpha");
});
