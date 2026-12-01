// Pins moved by hand: the new pin time sorts between the neighbors.
import assert from "node:assert/strict";
import test from "node:test";
import { pinTimeBetween } from "../src/models/board.js";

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
