import assert from "node:assert/strict";
import { test } from "node:test";
import { schema } from "../src/models/markdown-schema.js";
import { answerFor } from "../src/utils/smart-math.js";
import { lineText, roomForAnswer } from "../src/views/editor/math-ghost.js";

const sup = (t) => schema.text(t, [schema.marks.sup.create()]);
const sub = (t) => schema.text(t, [schema.marks.sub.create()]);
const line = (...parts) => {
	const p = schema.nodes.paragraph.create(null, parts.map((x) => (typeof x === "string" ? schema.text(x) : x)));
	return lineText(p, p.content.size);
};

test("superscript characters are powers", () => {
	assert.equal(answerFor("x(x²+6)="), "x³+6x");
	assert.equal(answerFor("x⁴·x="), "x⁵");
	assert.equal(answerFor("2¹⁰="), "1024");
	assert.equal(answerFor("2⁻¹="), "0.5");
});

test("spaced sums get spaced answers", () => {
	assert.equal(answerFor("(x+1)^2 ="), "x² + 2x + 1");
	assert.equal(answerFor("(x+1)^2="), "x²+2x+1");
	assert.equal(answerFor("Lunch 12+8.5="), "20.5");
});

test("subscript variables", () => {
	assert.equal(answerFor("x₁(x₁+x₂)="), "x₁x₂+x₁²");
	assert.equal(answerFor("2x₁+3x₁="), "5x₁");
});

test("superscript and subscript marks in the editor", () => {
	assert.equal(answerFor(line("x(x", sup("2"), "+6)=")), "x³+6x");
	assert.equal(answerFor(line("x·x", sup("2="))), "x³");
	assert.equal(answerFor(line("x", sub("1"), "+x", sub("1"), "=")), "2x₁");
	assert.equal(answerFor(line("2", sup("10"), " =")), "1024");
});

test("a sum between words is answered", () => {
	assert.equal(answerFor("lop 2+2="), "4");
	assert.equal(answerFor("2+2=4 and 3+3="), "6");
	assert.equal(answerFor("==2+2="), null);
	assert.equal(answerFor(`${"many words ".repeat(60)}12*3=`), "36");
	for (const after of ["", " ", " qw 2", ", then", ") more", " (each)"]) assert.equal(roomForAnswer(after, "4"), true, after);
	for (const after of ["4", " 4 qw", " 5", "qw", " -4", " $4", ".5"]) assert.equal(roomForAnswer(after, "4"), false, after);
	assert.equal(roomForAnswer(" x² + 2x", "x²+2x"), false);
});
