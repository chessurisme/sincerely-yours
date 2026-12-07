import { test } from "node:test";
import assert from "node:assert/strict";
import { filterChip } from "../src/models/search-filters.js";

test("filters the search knows become chips with plain words", () => {
	assert.deepEqual(filterChip("is:read"), { query: "is:read", label: "Read", icon: "i-check" });
	assert.equal(filterChip("IS:Unread").query, "is:unread");
	assert.equal(filterChip("has:comment").label, "Has comments");
	assert.equal(filterChip("from:nytimes").label, "From nytimes");
	assert.equal(filterChip("in:summer-trip").label, "In Summer trip");
	assert.equal(filterChip("on:last-week").label, "Last week");
	assert.equal(filterChip("before:2026").label, "Before 2026");
	assert.equal(filterChip("color:red").icon, "i-droplet");
});

test("a mood chip carries its mood meter color", () => {
	assert.deepEqual(filterChip("mood:nostalgic"), { query: "mood:nostalgic", label: "Nostalgic", mood: "blue" });
	assert.equal(filterChip("mood:burned-out").mood, "blue");
	assert.equal(filterChip("mood:yellow").label, "Yellow mood");
	assert.equal(filterChip("mood:pleasant").mood, "");
});

test("words the search doesn't know stay words", () => {
	for (const w of ["is:nope", "has:cats", "mood:nost", "on:someday", "color:nope", "type:article", "space:abc", "hello", "weird:thing", "from:"]) assert.equal(filterChip(w), null, w);
});
