import { test } from "node:test";
import assert from "node:assert/strict";
import { longShape } from "../src/models/picture-shape.js";

test("a picture up to 9:16 or 16:9 shows whole", () => {
	for (const [w, h] of [[900, 1600], [1600, 900], [1000, 1000], [1200, 800], [673, 1200], [1200, 673]]) assert.equal(longShape(w, h), "", `${w}x${h}`);
});

test("past 9:16 it is tall, past 16:9 it is wide", () => {
	assert.equal(longShape(700, 2600), "tall");
	assert.equal(longShape(1080, 2340), "tall");
	assert.equal(longShape(3200, 700), "wide");
	assert.equal(longShape(2340, 1080), "wide");
});

test("a picture whose size isn't known is not long", () => {
	for (const [w, h] of [[0, 0], [undefined, 900], [900, NaN]]) assert.equal(longShape(w, h), "");
});
