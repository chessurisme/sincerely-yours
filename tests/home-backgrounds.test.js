import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_HOME_BACKGROUNDS, nextHomeBackground, normalizeHomeBackgrounds } from "../src/models/home-backgrounds.js";

const backgrounds = (count) => Array.from({ length: count }, (_, i) => ({ id: `bg-${i}`, name: `Photo ${i}`, type: "image/jpeg", size: 12 }));

test("home backgrounds are normalized, unique, and capped at 20", () => {
	const list = backgrounds(MAX_HOME_BACKGROUNDS + 1);
	list.splice(1, 0, list[0], { id: "bad", name: "Not an image", type: "text/plain", size: 10 });
	assert.equal(normalizeHomeBackgrounds(list).length, MAX_HOME_BACKGROUNDS);
	assert.deepEqual(normalizeHomeBackgrounds(null), []);
});

test("home backgrounds rotate in order and wrap around", () => {
	const list = backgrounds(3);
	assert.equal(nextHomeBackground(list, null).id, "bg-0");
	assert.equal(nextHomeBackground(list, "bg-0").id, "bg-1");
	assert.equal(nextHomeBackground(list, "bg-2").id, "bg-0");
	assert.equal(nextHomeBackground([], null), null);
});
