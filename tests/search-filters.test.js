import { test } from "node:test";
import assert from "node:assert/strict";
import { filterChip, splitWords, tidySearch, wordLabel } from "../src/models/search-filters.js";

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

test("each plain word is its own chip, and a phrase or a two-word date is one", () => {
	assert.deepEqual(splitWords("Pie  apple"), { words: ["Pie", "apple"], rest: "" });
	assert.deepEqual(splitWords('lisbon "rainy window" -food').words, ["lisbon", '"rainy window"', "-food"]);
	assert.deepEqual(splitWords("photos Last week").words, ["photos", "Last week"]);
	assert.deepEqual(splitWords("blue").words, ["blue"]);
	assert.deepEqual(splitWords("  "), { words: [], rest: "" });
});

test("a filter that asks for nothing yet stays in the box", () => {
	assert.deepEqual(splitWords("pie type:aud is:nope #"), { words: ["pie"], rest: "type:aud is:nope #" });
});

test("a word's chip says it plainly", () => {
	assert.equal(wordLabel("pie"), "pie");
	assert.equal(wordLabel("-pie"), "Not pie");
	assert.equal(wordLabel('"rainy window"'), "“rainy window”");
	assert.equal(wordLabel("-"), "-");
});

test("either word, and a day of a month, are one chip each", () => {
	assert.deepEqual(splitWords('trip cats || "big dogs" May 19th').words, ["trip", 'cats || "big dogs"', "May 19th"]);
	assert.equal(wordLabel('cats || "big dogs"'), "cats or “big dogs”");
	assert.deepEqual(splitWords("cats ||"), { words: ["cats"], rest: "||" });
});

test("tag: and a space after the colon are read as meant", () => {
	assert.equal(tidySearch("tag:trip"), "tag:trip"); // still being typed
	assert.equal(tidySearch("tag:trip "), "#trip ");
	assert.equal(tidySearch("site: YOUTUBE tag: trip", true), "site:YOUTUBE #trip");
	assert.equal(tidySearch("space: rainy window", true), "space: rainy window");
});

test("the newer filters are chips too", () => {
	assert.equal(filterChip("is:main").label, "No nested cards");
	assert.equal(filterChip("format:pdf").label, "PDF");
	assert.equal(filterChip("text:car").label, "Text: car");
	assert.equal(filterChip("object:car").label, "Shows: car");
	assert.equal(filterChip("on:may-19th").label, "May 19th");
});
