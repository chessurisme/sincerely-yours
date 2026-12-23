// Two devices, one set of Indexes: nothing added is lost, nothing taken off
// comes back, and sections stay where they were put, whichever device syncs first.
import assert from "node:assert/strict";
import { test } from "node:test";
import { foldTwins, isIndexDead, mergeIndexLists, stampIndex, touchedAt } from "../src/models/index-merge.js";
import { addEntry, makeIndex, moveEntry, normalizeIndexes, removeEntry, setSort, shelvesToIndexes, smartIndex, togglePinned } from "../src/models/index-rules.js";

const day = (d, h = 0) => `2026-12-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00.000Z`;
const make = (id, noteIds = [], indexIds = [], d = 1, extra = {}) => ({ ...makeIndex({ id, name: extra.name || id, noteIds, indexIds, now: day(d), ...extra }) });
const change = (x, fn, at) => { const y = fn(x); return stampIndex(x, { ...y, updatedAt: at }, at); };
const keys = (x) => x.entries.map((e) => e.id);
const get = (list, id) => list.find((x) => x.id === id);
const card = (id, tags = [], d = 1) => ({ id, title: id, body: "", tags, createdAt: day(d), updatedAt: day(d), dayKey: "2026-12-01" });

/** Device A sends its copy up, B merges and sends, A takes it: both must hold the same, with nothing left to send. */
function settle(a, b, deleted = {}) {
	const atB = mergeIndexLists(b, normalizeIndexes(a), deleted);
	const dead = { ...deleted, ...atB.folded };
	const drive = normalizeIndexes(JSON.parse(JSON.stringify(atB.list)));
	const atA = mergeIndexLists(a, drive, dead);
	assert.deepEqual(normalizeIndexes(atA.list), drive, "both devices hold the same");
	assert.equal(atA.stale, false, "nothing is left to send");
	const again = mergeIndexLists(atA.list, drive, dead);
	assert.equal(again.changed, 0, "a sync with nothing new changes nothing");
	assert.equal(again.stale, false);
	// The other way round gives the same answer.
	const other = mergeIndexLists(a, normalizeIndexes(b), deleted);
	const said = (list) => normalizeIndexes(list).map(({ updatedAt: _u, metaAt: _m, ...x }) => x);
	assert.deepEqual(said(other.list), said(drive), "whichever syncs first");
	return drive;
}

test("cards added on two devices are both kept", () => {
	const x = make("trips", ["a"]);
	const [merged] = settle([change(x, (i) => addEntry(i, "note", "b", day(2)), day(2))], [change(x, (i) => addEntry(i, "note", "c", day(3)), day(3))]);
	assert.deepEqual(new Set(keys(merged)), new Set(["a", "b", "c"]));
});

test("a section added on one device survives a card added on another", () => {
	const top = make("top", ["a"]);
	const sub = make("sub", ["b"], [], 2);
	const list = settle([change(top, (i) => addEntry(i, "index", "sub", day(2)), day(2)), sub], [change(top, (i) => addEntry(i, "note", "c", day(3)), day(3))]);
	assert.ok(keys(get(list, "top")).includes("sub"), "the section is not loose at the top");
	assert.ok(keys(get(list, "top")).includes("c"));
});

test("an entry taken off stays off, though the other device changed the Index later", () => {
	const x = make("trips", ["a", "b"], ["sub"]);
	const off = change(change(x, (i) => removeEntry(i, "note", "a", day(2)), day(2)), (i) => removeEntry(i, "index", "sub", day(3)), day(3));
	const [merged] = settle([off], [change(x, (i) => addEntry(i, "note", "c", day(4)), day(4))]);
	assert.deepEqual(new Set(keys(merged)), new Set(["b", "c"]));
	// Put back by hand, it is back everywhere.
	const back = change(merged, (i) => addEntry(i, "note", "a", day(5)), day(5));
	assert.ok(keys(settle([back], [merged])[0]).includes("a"));
});

test("undo puts an entry back for good, with the day it was first added", () => {
	const x = make("trips", ["a", "b"]);
	const off = change(x, (i) => removeEntry(i, "note", "a", day(2)), day(2));
	const undone = stampIndex(off, { ...x, updatedAt: day(3) }, day(3));
	const [merged] = settle([undone], [off]);
	assert.deepEqual(keys(merged), ["a", "b"]);
	assert.equal(merged.entries[0].addedAt, x.entries[0].addedAt);
});

test("a section moved to another Index on one device isn't in both after a sync", () => {
	const a = make("a", [], ["s"]);
	const b = make("b");
	const s = make("s", ["n"]);
	const moved = [change(a, (i) => removeEntry(i, "index", "s", day(2)), day(2)), change(b, (i) => addEntry(i, "index", "s", day(2)), day(2)), s];
	const list = settle(moved, [change(a, (i) => ({ ...i, name: "A two" }), day(4)), b, s]);
	assert.equal(get(list, "a").name, "A two");
	assert.deepEqual(keys(get(list, "a")), []);
	assert.deepEqual(keys(get(list, "b")), ["s"]);
});

test("the Smart Indexer on a device that was away never undoes a rename, a pin or an order", () => {
	const x = make("trips", ["a", "b"], [], 1, { about: { tag: "travel" }, follow: true });
	const named = change(togglePinned(setSort(x, { by: "manual" }, null, day(2)), day(2)), (i) => ({ ...moveEntry(i, 0, 1, day(3)), name: "Travels" }), day(3));
	const indexed = stampIndex(x, smartIndex(x, [card("new", ["travel"], 5)], [], day(9)), day(9));
	const [merged] = settle([named], [indexed]);
	assert.equal(merged.name, "Travels");
	assert.equal(merged.sort.by, "manual");
	assert.ok(merged.pinnedAt);
	assert.deepEqual(keys(merged).filter((id) => id !== "new"), ["b", "a"]);
	assert.ok(keys(merged).includes("new"));
});

test("the Smart Indexer never brings back a card taken off elsewhere, nor a deleted Index", () => {
	const x = make("trips", [], [], 1, { about: { tag: "travel" }, follow: true });
	const notes = [card("n", ["travel"], 2)];
	const off = change(stampIndex(x, smartIndex(x, notes, [], day(2)), day(2)), (i) => removeEntry(i, "note", "n", day(3)), day(3));
	const late = stampIndex(x, smartIndex(x, notes, [], day(9)), day(9));
	assert.deepEqual(keys(settle([off], [late])[0]), []);
	assert.deepEqual(settle([], [late], { trips: day(5) }), []);
	assert.equal(isIndexDead(change(x, (i) => addEntry(i, "note", "z", day(6)), day(6)), { trips: day(5) }), false, "changed by hand after the delete, it stays");
});

test("an Index inside another, put the other way round on a second device, never makes a loop", () => {
	const [a, b] = [make("a"), make("b")];
	const list = settle([change(a, (i) => addEntry(i, "index", "b", day(2)), day(2)), b], [a, change(b, (i) => addEntry(i, "index", "a", day(3)), day(3))]);
	assert.deepEqual(keys(get(list, "a")), ["b"]);
	assert.deepEqual(keys(get(list, "b")), []);
});

// ---- Old Indexes, from shelves and from before changes kept their time -------------

const box = { id: "b1", name: "Recipes", cards: ["a", "b"], createdAt: day(1), updatedAt: day(1) };
const notes = [card("a"), card("b"), card("c")];

test("a device that was away makes its old shelf again and changes nothing", () => {
	const [first] = shelvesToIndexes({ boxes: [box], indexes: [], notes, now: day(2) }).changed;
	assert.equal(first.updatedAt, day(1), "it carries the shelf's own time");
	const kept = change(change(change(first, (i) => addEntry(i, "index", "sauces", day(3)), day(3)), (i) => removeEntry(i, "note", "a", day(4)), day(4)), (i) => ({ ...i, name: "Cooking" }), day(4));
	const sauces = make("sauces", ["c"], [], 3);
	const away = shelvesToIndexes({ boxes: [box], indexes: [], notes, now: day(20) }).changed;
	const list = settle([kept, sauces], away);
	const x = get(list, "box-b1");
	assert.equal(x.name, "Cooking");
	assert.deepEqual(new Set(keys(x)), new Set(["sauces", "b"]));
});

test("a shelf made into an Index twice goes back into the one it joined", () => {
	const mine = make("mine", ["a"], ["sub"], 1, { name: "Recipes" });
	const joined = shelvesToIndexes({ boxes: [box], indexes: [mine], notes, now: day(2) }).changed[0];
	const twin = shelvesToIndexes({ boxes: [box], indexes: [], notes, now: day(20) }).changed[0];
	const holder = make("holder", [], ["box-b1"], 3);
	const list = settle([joined, make("sub")], [change(twin, (i) => addEntry(i, "note", "c", day(5)), day(5)), holder]);
	assert.equal(get(list, "box-b1"), undefined);
	assert.deepEqual(new Set(keys(get(list, "mine"))), new Set(["a", "b", "c", "sub"]));
	assert.deepEqual(keys(get(list, "holder")), ["mine"], "what listed the copy lists the real one");
});

test("doubles left by the old sync go together, and a newer Index of the same name is left alone", () => {
	const mine = make("mine", ["a"], ["sub"], 8, { name: "Odds & Orbits" });
	const twin = { ...make("box-b1", ["b"], [], 23, { name: "odds & orbits" }), from: ["b1"] };
	const { list, folded } = foldTwins([mine, twin]);
	assert.equal(list.length, 1);
	assert.deepEqual(new Set(keys(list[0])), new Set(["a", "sub", "b"]));
	assert.equal(folded["box-b1"], touchedAt(twin));
	const later = make("section", ["c"], [], 25, { name: "Odds & Orbits" });
	assert.equal(foldTwins([twin, later]).list.length, 2);
});

test("old copies with no times for what was taken off merge without losing anything", () => {
	const old = (x) => { const { metaAt: _m, gone: _g, ...rest } = x; return rest; };
	const a = make("a", ["n1", "n2"], ["s1"]);
	const s = [make("s1"), make("s2"), make("b", [], ["s1"], 6)];
	// One took a card off (kept in `skip`) and added a section; the other added a card.
	const one = old({ ...addEntry(removeEntry(a, "note", "n1", day(3)), "index", "s2", day(4)) });
	const two = old(addEntry(a, "note", "n3", day(5)));
	const x = get(settle([one, ...s], [two, ...s]), "a");
	assert.deepEqual(new Set(keys(x)), new Set(["n2", "n3", "s1", "s2"]));
});

test("many changes on three devices, in any order of syncing, end the same", () => {
	let seed = 7;
	const rnd = (n) => (seed = (seed * 16807) % 2147483647) % n;
	for (let round = 0; round < 60; round++) {
		const start = ["x", "y", "z"].map((id) => make(id, ["a", "b"]));
		const devices = [0, 1, 2].map(() => start);
		for (let step = 0; step < 24; step++) {
			const d = rnd(3);
			const at = day(2 + step);
			const i = rnd(3);
			devices[d] = devices[d].map((x, k) => {
				if (k !== i) return x;
				const id = "abcdef"[rnd(6)];
				return change(x, (y) => (rnd(2) ? addEntry(y, "note", id, at) : rnd(2) ? removeEntry(y, "note", id, at) : { ...y, name: `${y.id}${step}` }), at);
			});
		}
		const run = (order) => {
			let drive = [];
			for (const d of [...order, ...order]) drive = mergeIndexLists(devices[d], normalizeIndexes(drive)).list;
			return normalizeIndexes(drive).map((x) => ({ id: x.id, name: x.name, has: keys(x).sort() })).sort((p, q) => (p.id < q.id ? -1 : 1));
		};
		assert.deepEqual(run([0, 1, 2]), run([2, 0, 1]));
	}
});
