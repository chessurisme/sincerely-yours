// Pins moved by hand: the new pin time sorts between the neighbors.
import assert from "node:assert/strict";
import test from "node:test";
import { pinPlaces, pinTimeBetween } from "../src/models/board.js";

const at = (iso) => Date.parse(iso);

test("pin order: a pin dropped between two sorts between them", () => {
	const t = pinTimeBetween("2026-12-01T10:00:00.000Z", "2026-12-01T08:00:00.000Z");
	assert.equal(t, "2026-12-01T09:00:00.000Z");
});

test("pin order: the top is now, or just past the newest; the bottom just before the oldest", () => {
	const now = at("2026-12-01T12:00:00.000Z");
	assert.equal(pinTimeBetween(null, "2026-12-01T10:00:00.000Z", now), "2026-12-01T12:00:00.000Z");
	assert.equal(pinTimeBetween(null, "2026-12-02T00:00:00.000Z", now), "2026-12-02T00:00:00.001Z");
	assert.equal(pinTimeBetween("2026-12-01T10:00:00.000Z", null, now), "2026-12-01T09:59:59.000Z");
	assert.equal(pinTimeBetween(null, null, now), "2026-12-01T12:00:00.000Z");
});

test("pin order: dropping into the same gap again and again never ties two pins", () => {
	// Halving a one-second gap runs out after about ten drops; then the pins in
	// the way step down instead, so every pin keeps a time of its own.
	let times = ["2026-12-01T10:00:01.000Z", "2026-12-01T10:00:00.000Z", "2026-12-01T09:00:00.000Z"];
	for (let i = 0; i < 40; i++) {
		const { when, moved } = pinPlaces(times, 1);
		const next = [...times];
		for (const m of moved) next[m.index] = m.pinnedAt;
		times = [next[0], when, ...next.slice(1)];
		for (let j = 1; j < times.length; j++) assert.ok(times[j - 1] > times[j], `pin ${j} sorts below pin ${j - 1} after ${i + 1} drops`);
	}
	assert.equal(times.at(-1), "2026-12-01T09:00:00.000Z", "a pin with room under it never moves");
});

test("pin order: with room in the gap, only the dropped pin changes", () => {
	const { when, moved } = pinPlaces(["2026-12-01T10:00:00.000Z", "2026-12-01T08:00:00.000Z"], 1);
	assert.equal(when, "2026-12-01T09:00:00.000Z");
	assert.deepEqual(moved, []);
});
