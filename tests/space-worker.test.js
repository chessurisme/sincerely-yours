// What the math worker is told, and what a changed card does to the lists it is on.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SPACE_MATH_CLOSE_MS } from "../src/config/constants.js";
import { holdersOf, offerEntry, rowFor, setLists } from "../src/models/space-cache.js";
import { state } from "../src/models/state.js";

const note = (id, more = {}) => ({ id, title: id, body: "", createdAt: "2026-01-01T00:00:00.000Z", dayKey: "2026-01-01", tags: [], ...more });

test("a math worker that closed and started again is told the tags, links and Indexes before it answers", async (t) => {
	const heard = [];
	let workers = 0;
	globalThis.Worker = class {
		constructor() { this.n = ++workers; }
		postMessage({ id, op, list }) {
			heard.push({ worker: this.n, op, list });
			queueMicrotask(() => this.onmessage({ data: { id, ok: true, result: [] } }));
		}
		terminate() {}
	};
	t.after(() => delete globalThis.Worker);
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const { relatedEntries } = await import("../src/services/space/index.js");
	state.notes = [note("aaaaaaaa-1", { tags: ["tea"] }), note("bbbbbbbb-2")];
	state.indexes = [{ id: "box", entries: [{ kind: "note", id: "aaaaaaaa-1" }] }];
	const ops = () => heard.map((m) => `${m.worker}:${m.op}`);

	await relatedEntries("aaaaaaaa");
	await relatedEntries("bbbbbbbb");
	assert.deepEqual(ops(), ["1:facts", "1:neighbors", "1:neighbors"], "told once, not with every question");
	assert.deepEqual([heard[0].list[0].tags, heard[0].list[0].boxes], [["tea"], ["box"]]);

	t.mock.timers.tick(SPACE_MATH_CLOSE_MS + 1);
	await relatedEntries("aaaaaaaa");
	assert.deepEqual(ops().slice(3), ["2:facts", "2:neighbors"]);

	state.notes = [...state.notes, note("cccccccc-3")];
	await relatedEntries("aaaaaaaa");
	assert.deepEqual(ops().slice(5), ["2:facts", "2:neighbors"], "told again when the cards change");
});

test("a card that is no longer close comes off the lists it was on", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const parts = [80, 255, 255, 0, 0, 0, 0, 255];
	setLists("one", { all: [{ to: "two", s: 80, parts }, { to: "three", s: 60, parts }] }, { v: 2 });
	assert.deepEqual(holdersOf("two"), ["one"]);
	assert.ok(offerEntry("one", { to: "two", s: 40, parts }));
	assert.deepEqual(rowFor("one").all.map((e) => e.to), ["three", "two"], "a lower score moves it down");
	assert.ok(offerEntry("one", { to: "two", s: 5, parts }));
	assert.deepEqual(rowFor("one").all.map((e) => e.to), ["three"]);
	assert.equal(offerEntry("one", { to: "two", s: 5, parts }), false);
});
