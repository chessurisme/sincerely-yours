import assert from "node:assert/strict";
import { test } from "node:test";
import { diffWords } from "../src/utils/word-diff.js";

const join = (parts, skip) => parts.filter((p) => p.type !== skip).map((p) => p.text).join("");

test("joins back to both texts", () => {
	for (const [a, b] of [
		["the quick brown fox", "the slow brown fox jumps"],
		["", "all new"],
		["all gone", ""],
		["line one\nline two\n", "line one\nline 2\nline three\n"],
	]) {
		const parts = diffWords(a, b);
		assert.equal(join(parts, "del"), b);
		assert.equal(join(parts, "add"), a);
	}
});

test("marks only the words that changed", () => {
	const parts = diffWords("I like red apples", "I like green apples");
	assert.deepEqual(
		parts.filter((p) => p.type !== "same").map((p) => [p.type, p.text.trim()]),
		[
			["del", "red"],
			["add", "green"],
		],
	);
});

test("the same text has no changes", () => {
	assert.deepEqual(diffWords("same text", "same text"), [{ type: "same", text: "same text" }]);
});
