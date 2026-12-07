import { test } from "node:test";
import assert from "node:assert/strict";
import { tightenEmphasis } from "../src/utils/tight-emphasis.js";

test("a space inside emphasis marks is trimmed", () => {
	assert.equal(tightenEmphasis("*“How do I monetise this?” *"), "*“How do I monetise this?”*");
	assert.equal(tightenEmphasis("so ** bold** here"), "so **bold** here");
	assert.equal(tightenEmphasis("an _idea _, then"), "an _idea_, then");
	assert.equal(tightenEmphasis("***both ***"), "***both***");
});

test("lists, sums, code and tight emphasis stay as they are", () => {
	for (const md of ["* item*", "  * item*", "5 * 3 * 2", "*fine*", "a `* x*` b", "```\n*a *\n```", "    *a *", "snake_case_name", "2 * 3"]) assert.equal(tightenEmphasis(md), md, md);
	assert.equal(tightenEmphasis("- *x *"), "- *x*");
});
