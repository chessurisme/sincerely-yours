// A canvas in a note: its Mermaid is the truth, the board is laid out from it,
// and a change on the board is written back as Mermaid. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown, serializeMarkdown } from "../src/models/markdown-schema.js";
import { addBox, boxAt, boxesOf, linked, readBoard, removeBox, renameBox, shapeOf, START, toggleLink, turn, writeBoard } from "../src/models/inline-canvas.js";

test("a ```mermaid fence reads as a canvas and writes back the same", () => {
	const md = 'Before\n\n```mermaid\nflowchart LR\n    A["Start"] --> B["Go"]\n```\n\nAfter';
	const doc = parseMarkdown(md);
	const block = doc.child(1);
	assert.equal(block.type.name, "canvas_block");
	assert.equal(block.attrs.code, 'flowchart LR\n    A["Start"] --> B["Go"]');
	assert.equal(serializeMarkdown(doc).trimEnd(), md);
});

test("other fences stay code", () => {
	assert.equal(parseMarkdown("```js\nlet a = 1\n```").firstChild.type.name, "code_block");
});

test("backticks inside the code get a longer fence", () => {
	const doc = parseMarkdown("x");
	const node = doc.type.schema.nodes.canvas_block.create({ code: 'flowchart TD\n    A["```"]' });
	const out = serializeMarkdown(doc.type.create(null, [node]));
	assert.match(out, /^````mermaid\n/);
	assert.equal(parseMarkdown(out).firstChild.attrs.code, 'flowchart TD\n    A["```"]');
});

test("the starting canvas is one box", () => {
	const { els, ok } = readBoard(START);
	assert.ok(ok);
	assert.equal(boxesOf(els).length, 1);
	assert.equal(boxesOf(els)[0].text, "Idea");
});

test("adding a box joined to another writes an arrow, and keeps the way it runs", () => {
	const code = 'flowchart LR\n    A["Start"]';
	const { els } = readBoard(code);
	const { els: next, id } = addBox(els, { from: "A", text: "Next" });
	const out = writeBoard(next, code);
	assert.match(out, /^flowchart LR\n/);
	assert.match(out, new RegExp(`${id}\\["Next"\\]`));
	assert.match(out, new RegExp(`A --> ${id}`));
	// Read again, it's the same board.
	const again = readBoard(out).els;
	assert.equal(boxesOf(again).length, 2);
	assert.ok(linked(again, "A", id));
});

test("a flowchart shaped like a tree stays a flowchart", () => {
	const code = 'flowchart TD\n    A["a"] --- B["b"]';
	assert.match(writeBoard(readBoard(code).els, code), /^flowchart TD/);
});

test("a mind map grows with bare lines and stays a mind map", () => {
	const code = "mindmap\n  root((Plan))\n    A[One]";
	const { els } = readBoard(code);
	assert.ok(shapeOf(code).mind);
	const root = boxesOf(els).find((b) => b.text === "Plan");
	const { els: next } = addBox(els, { from: root.id, text: "Two", mind: true });
	const out = writeBoard(next, code);
	assert.match(out, /^mindmap\n/);
	assert.match(out, /Two/);
});

test("linking twice takes the link away; removing a box takes its lines", () => {
	const code = 'flowchart TD\n    A["a"]\n    B["b"]';
	let { els } = readBoard(code);
	els = toggleLink(els, "A", "B");
	assert.ok(linked(els, "A", "B"));
	assert.match(writeBoard(els, code), /A --> B/);
	assert.ok(!linked(toggleLink(els, "B", "A"), "A", "B"));
	const gone = removeBox(els, "B");
	assert.equal(boxesOf(gone).length, 1);
	assert.doesNotMatch(writeBoard(gone, code), /-->/);
});

test("renaming a box changes its words in the code", () => {
	const code = 'flowchart TD\n    A["a"]';
	const out = writeBoard(renameBox(readBoard(code).els, "A", 'Say "hi"'), code);
	assert.match(out, /A\["Say #quot;hi#quot;"\]/);
	assert.equal(boxesOf(readBoard(out).els)[0].text, 'Say "hi"');
});

test("an empty board is still a flowchart", () => {
	const code = 'flowchart LR\n    A["a"]';
	assert.equal(writeBoard(removeBox(readBoard(code).els, "A"), code), "flowchart LR");
	assert.deepEqual(readBoard("flowchart LR").els, []);
});

test("turning swaps down and across", () => {
	assert.equal(turn('flowchart TD\n    A["a"]'), 'flowchart LR\n    A["a"]');
	assert.equal(turn("graph LR\nA-->B"), "graph TD\nA-->B");
	assert.equal(turn("mindmap\n  root"), "mindmap\n  root");
});

test("code that can't be read says so", () => {
	assert.equal(readBoard("this is not mermaid at all").ok, false);
});

test("a tap finds the box under it", () => {
	const { els } = readBoard('flowchart LR\n    A["a"] --> B["b"]');
	const b = els.find((e) => e.id === "B");
	assert.equal(boxAt(els, b.x + 2, b.y + 2).id, "B");
	assert.equal(boxAt(els, -500, -500), null);
});
