// Opening a note in the editor and saving it again must not change it: a
// round trip that loses or adds anything would quietly change notes each time
// they're edited. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown, schema, serializeMarkdown } from "../src/models/markdown-schema.js";

// The app trims the ends when it saves (utils/markdown.js trimMarkdown).
const roundTrip = (md) => serializeMarkdown(parseMarkdown(md)).trimEnd();

// Each of these is written the way the editor itself saves it, so it must come back the same.
const STABLE = {
	paragraphs: "First line\n\nSecond paragraph",
	marks: "**bold** *italic* ~~gone~~ ==marked== ++under++ `code`",
	raised: "E = mc^2^ and H~2~O",
	bullets: "- one\n- two\n  - nested",
	numbers: "1. one\n2. two\n3. three",
	letters: "a. apple\nb. banana\nc. cherry",
	roman: "i.   one\nii.  two\niii. three\niv.  four",
	"upper letters": "A. Big\nB. Bigger",
	"letters inside numbers": "1. one\n2. two\n   a. sub a\n   b. sub b\n3. three",
	tasks: "- [ ] milk\n- [x] bread",
	heading: "## A heading\n\nText under it",
	callout: "> [!pencil]\n> A callout",
	code: "```\na. not a list\n```",
	footnote: "Footnote here[1](#fn-1).\n\n---\n\n1. The note",
	table: "| a | b |\n| --- | --- |\n| 1 | 2 |",
	"escaped marker": "a\\. not a list",
	"escaped caret": "2\\^10",
	"math in a line": "Energy $E = mc^2$ here",
	"math block": "$$\n\\frac{a}{b}\n$$",
	"math in a table": "| a | b |\n| --- | --- |\n| $x^2$ | 2 |",
	"prices stay text": "Costs $5 and $10, or $5-$6",
	"escaped dollars": "I paid \\$5 then 6\\$",
};

for (const [name, md] of Object.entries(STABLE)) {
	test(`round trip keeps ${name}`, () => {
		assert.equal(roundTrip(md), md);
	});
}

test("a second round trip changes nothing", () => {
	for (const md of ["plain 2^10 text ~ tilde", "h. alone", "I. Intro\nII. Body", "Some *mixed* **text** with [a link](https://example.org)"]) {
		const once = roundTrip(md);
		assert.equal(roundTrip(once), once, md);
	}
});

test("letters and Roman numerals become lists of their kind", () => {
	assert.equal(parseMarkdown("a. x\nb. y").firstChild.attrs.kind, "lower-alpha");
	assert.equal(parseMarkdown("I. x\nII. y").firstChild.attrs.kind, "upper-roman");
	assert.equal(parseMarkdown("1. x\n2. y").firstChild.attrs.kind, null);
});

test("a letter alone that doesn't start a list stays text", () => {
	assert.equal(parseMarkdown("h. alone").firstChild.type.name, "paragraph");
});

test("nothing is lost from unreadable markdown", () => {
	const doc = parseMarkdown("just text");
	assert.equal(doc.textContent, "just text");
});

test("LaTeX math reads as math", () => {
	const inline = parseMarkdown("Area $\\pi r^2$").firstChild.lastChild;
	assert.equal(inline.type.name, "math_inline");
	assert.equal(inline.attrs.tex, "\\pi r^2");
	const block = parseMarkdown("$$\na \\\\\nb\n$$").firstChild;
	assert.equal(block.type.name, "math_block");
	assert.equal(block.textContent, "a \\\\\nb");
	assert.equal(parseMarkdown("$$x+y$$").firstChild.type.name, "math_block");
});

test("dollars typed as text don't turn into math", () => {
	const doc = schema.node("doc", null, [schema.node("paragraph", null, [schema.text("I paid $5 then 6$")]), schema.node("paragraph", null, [schema.text("$$ not math")])]);
	const back = parseMarkdown(serializeMarkdown(doc));
	assert.equal(back.childCount, 2);
	assert.equal(back.firstChild.textContent, "I paid $5 then 6$");
	assert.equal(back.lastChild.textContent, "$$ not math");
	assert.equal(back.firstChild.childCount, 1);
});
