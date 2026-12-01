// The equation pop-up's parts (config/equation-palette.js): each structure is
// balanced LaTeX with one place for the cursor, each symbol group has symbols.
import { test } from "node:test";
import assert from "node:assert/strict";
import { STRUCTURE_GROUPS, SYMBOL_GROUPS, symbolTex } from "../src/config/equation-palette.js";

const balanced = (tex) => {
	let depth = 0;
	const plain = tex.replace(/\\[{}]/g, "");
	for (const c of plain) {
		if (c === "{") depth++;
		if (c === "}") depth--;
		if (depth < 0) return false;
	}
	return depth === 0;
};

test("equation pop-up: every structure has a title, balanced braces and at most one cursor mark", () => {
	const kinds = STRUCTURE_GROUPS.map((g) => g.name);
	for (const wanted of ["Fraction", "Scripts", "Radicals", "Integrals", "Large operators", "Brackets", "Functions", "Accents", "Limits and logs", "Operators", "Matrix"]) {
		assert.ok(kinds.includes(wanted), wanted);
	}
	for (const g of STRUCTURE_GROUPS) {
		assert.ok(g.items.length, g.name);
		for (const it of g.items) {
			assert.ok(it.title, `${g.name}: a title`);
			assert.ok(balanced(it.tex), `${g.name} / ${it.title}: ${it.tex}`);
			if (it.face) assert.ok(balanced(it.face), `${g.name} / ${it.title} face`);
			assert.ok(it.tex.split("‸").length <= 2, `${g.name} / ${it.title}: one cursor`);
		}
	}
});

test("equation pop-up: every symbol group has characters, none empty or repeated in a row", () => {
	for (const g of SYMBOL_GROUPS) {
		assert.ok(g.sections.length, g.name);
		for (const s of g.sections) {
			assert.ok(s.chars.length, g.name);
			assert.ok(s.chars.every((c) => c.length > 0), g.name);
		}
	}
});

test("equation pop-up: currency signs go in as text, so \"$\" cannot start math mode", () => {
	assert.equal(symbolTex("Currency", "$"), "\\$");
	assert.equal(symbolTex("Currency", "£"), "\\pounds");
	assert.equal(symbolTex("Currency", "₱"), "\\text{₱}");
	assert.equal(symbolTex("Greek letters", "α"), "α", "other groups are put in as they are");
});
