// Find in the Notepad: every match sits on its own words, in any case, even
// after letters that grow when lowered.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "../src/models/markdown-schema.js";
import { findAll, lowerSameLength } from "../src/views/editor/find.js";

const words = (doc, matches) => matches.map((m) => doc.textBetween(m.from, m.to));

test("finds every match in any case, across lines", () => {
	const doc = parseMarkdown("Hello there\n\nhow are you? **HELLO** again");
	const found = findAll(doc, "hello");
	assert.equal(found.length, 2);
	assert.deepEqual(words(doc, found), ["Hello", "HELLO"]);
});

test("an empty query finds nothing", () => {
	assert.deepEqual(findAll(parseMarkdown("abc"), ""), []);
});

test("one letter finds each one", () => {
	const doc = parseMarkdown("sissy");
	assert.equal(findAll(doc, "s").length, 3);
});

test("a letter that lowers to two keeps later matches in place", () => {
	assert.equal(lowerSameLength("İstanbul").length, "İstanbul".length);
	const doc = parseMarkdown("İİ cat and cat");
	const found = findAll(doc, "cat");
	assert.deepEqual(words(doc, found), ["cat", "cat"]);
});
