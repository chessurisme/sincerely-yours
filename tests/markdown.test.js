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
	"math in a heading": "Words\n\n## Area $x^2$ of it",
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

// ── A long note's card gets only its start ─────────────────────────────────
import { CARD_TEXT_MAX, cardMarkdown } from "../src/utils/markdown.js";

test("a short note's card has all of it", () => {
	assert.equal(cardMarkdown(""), "");
	assert.equal(cardMarkdown(undefined), undefined);
	const md = "Hello\n\nworld";
	assert.equal(cardMarkdown(md), md);
	const edge = "a".repeat(CARD_TEXT_MAX);
	assert.equal(cardMarkdown(edge), edge);
});

test("a long note's card is cut at a blank line, and stays far under the whole", () => {
	const para = "Some words in a paragraph that goes on for a while. ".repeat(6);
	const md = Array.from({ length: 2000 }, () => para).join("\n\n");
	const out = cardMarkdown(md);
	assert.ok(out.length <= CARD_TEXT_MAX && out.length > CARD_TEXT_MAX / 2);
	assert.ok(md.startsWith(out));
	assert.ok(out.endsWith(para), "not cut in the middle of a paragraph");
});

test("one long line with no breaks is still cut", () => {
	const md = "word ".repeat(10000);
	assert.equal(cardMarkdown(md).length, CARD_TEXT_MAX);
});

test("a picture kept in the text is never cut in half", () => {
	const pic = "![1.00](data:image/webp;base64," + "A".repeat(20000) + ")";
	const md = "hello\n\n" + pic + "\n\nafter";
	const out = cardMarkdown(md);
	assert.ok(out.includes(pic), "the whole picture stays");
	assert.ok(out.endsWith(")"));
	// A picture that ends before the cut doesn't move it.
	const early = "![a](x.png)\n\n" + "filler words here\n".repeat(1500);
	assert.ok(cardMarkdown(early).length < early.length);
});

test("a code or math block cut open is closed", () => {
	const code = "intro\n\n```js\n" + "let x = 1;\n".repeat(2000) + "```\n\nafter";
	const out = cardMarkdown(code);
	assert.ok(out.endsWith("\n```"));
	assert.ok(!out.includes("after"));
	const tilde = "~~~~\n" + "line\n".repeat(3000) + "~~~~";
	assert.ok(cardMarkdown(tilde).endsWith("\n~~~~"));
	const math = "$$\n" + "x + y \\\\\n".repeat(2000) + "$$";
	assert.ok(cardMarkdown(math).endsWith("\n$$"));
	// A block that closed before the cut is left alone.
	const closed = "```\ncode\n```\n\n" + "text line\n".repeat(2000);
	assert.ok(!cardMarkdown(closed).endsWith("```"));
});

test("links whose address is further down still work on the card", () => {
	const md = "See [the site][1] now.\n\n" + "filler words here\n".repeat(1500) + "\n[1]: https://example.com";
	const out = cardMarkdown(md);
	assert.ok(out.length < md.length);
	assert.ok(out.endsWith("\n\n[1]: https://example.com"));
});

test("checklist boxes keep their order, so ticking one on a card ticks the right line", () => {
	const md = Array.from({ length: 1500 }, (_, i) => `- [ ] task ${i}`).join("\n");
	const out = cardMarkdown(md);
	// The card's boxes are the note's first ones, in order, none skipped.
	const lines = out.split("\n");
	assert.ok(lines.length > 100 && lines.length < 1500);
	lines.forEach((l, i) => assert.equal(l, `- [ ] task ${i}`));
});

test("a [[link]] to another card is saved as typed, not escaped", () => {
	const round = (md) => serializeMarkdown(parseMarkdown(md));
	assert.equal(round("See [[b659ef49]] and [[My note]]."), "See [[b659ef49]] and [[My note]].");
	assert.equal(round("[[b659ef49]] first"), "[[b659ef49]] first");
	// Lone brackets keep their escapes, and so does [[a]](url), which would read back as a link.
	assert.equal(round("a \\[x\\] b"), "a \\[x\\] b");
	assert.equal(round("\\[\\[a\\]\\](u)"), "\\[\\[a\\]\\](u)");
});

test("a blank line between a table cell's paragraphs survives saving and opening again", () => {
	const p = (t) => schema.nodes.paragraph.create(null, t ? schema.text(t) : null);
	const row = (...cells) => schema.nodes.table_row.create(null, cells);
	const doc = schema.nodes.doc.create(null, [
		schema.nodes.table.create(null, [
			row(schema.nodes.table_header.create(null, [p("A")])),
			row(schema.nodes.table_cell.create(null, [p("one"), p(), p("two")])),
		]),
	]);
	const md = serializeMarkdown(doc);
	const cell = parseMarkdown(md).firstChild.child(1).child(0);
	assert.equal(cell.childCount, 3);
	assert.equal(cell.child(1).content.size, 0);
	assert.equal(serializeMarkdown(parseMarkdown(md)), md);
	// A cell that is only an empty line stays empty.
	const empty = schema.nodes.doc.create(null, [schema.nodes.table.create(null, [row(schema.nodes.table_header.create(null, [p("A")])), row(schema.nodes.table_cell.create(null, [p()]))])]);
	assert.ok(!serializeMarkdown(empty).includes("<br"));
});
