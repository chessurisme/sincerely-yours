// Footnotes keep their numbers in order as marks are added and deleted.
import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorState, TextSelection } from "prosemirror-state";
import { parseMarkdown, serializeMarkdown } from "../src/models/markdown-schema.js";
import { footnotePlugin, insertFootnote } from "../src/views/editor/footnote.js";

const THREE = "A[1](#fn-1) B[2](#fn-2) C[3](#fn-3)\n\n---\n\n1. one\n2. two\n3. three";
const stateOf = (md) => EditorState.create({ doc: parseMarkdown(md), plugins: [footnotePlugin()] });
const md = (state) => serializeMarkdown(state.doc).trimEnd();

/** The position of the `n`th character `ch` in the doc's text. */
function posOf(state, text) {
	let at = -1;
	state.doc.descendants((node, pos) => {
		if (at < 0 && node.isText && node.text.includes(text)) at = pos + node.text.indexOf(text);
		return at < 0;
	});
	return at;
}

test("deleting a mark takes its note and renumbers the rest", () => {
	let state = stateOf(THREE);
	const at = posOf(state, "2");
	state = state.apply(state.tr.delete(at, at + 1));
	assert.equal(md(state), "A[1](#fn-1) B C[2](#fn-2)\n\n---\n\n1. one\n2. three");
});

test("deleting the only mark takes the notes and their line", () => {
	let state = stateOf("A[1](#fn-1) end\n\n---\n\n1. one");
	const at = posOf(state, "1");
	state = state.apply(state.tr.delete(at, at + 1));
	assert.equal(md(state), "A end");
});

test("a footnote added between two others takes its place in the order", () => {
	let state = stateOf("A[1](#fn-1) B C[2](#fn-2)\n\n---\n\n1. one\n2. two");
	const at = posOf(state, " C") ;
	state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at)));
	insertFootnote(state, (tr) => (state = state.apply(tr)));
	state = state.apply(state.tr.insertText("new"));
	assert.equal(md(state), "A[1](#fn-1) B[2](#fn-2) C[3](#fn-3)\n\n---\n\n1. one\n2. new\n3. two");
});

test("a numbered list under a line, with no footnotes, is left alone", () => {
	let state = stateOf("Intro\n\n---\n\n3. three\n4. four");
	state = state.apply(state.tr.insertText("!", 1));
	assert.equal(md(state), "!Intro\n\n---\n\n3. three\n4. four");
});

test("writing after the notes moves them back to the very bottom", () => {
	let state = stateOf("A[1](#fn-1) end\n\n---\n\n1. one");
	// A paragraph written after the notes.
	state = state.apply(state.tr.insert(state.doc.content.size, state.schema.nodes.paragraph.create(null, state.schema.text("Later words"))));
	assert.equal(md(state), "A[1](#fn-1) end\n\nLater words\n\n---\n\n1. one");
});

test("an empty line after the notes, or a list under a line with no marks, stays", () => {
	let state = stateOf("A[1](#fn-1) end\n\n---\n\n1. one");
	state = state.apply(state.tr.insert(state.doc.content.size, state.schema.nodes.paragraph.create()));
	assert.equal(md(state).startsWith("A[1](#fn-1) end\n\n---\n\n1. one"), true);
	let own = stateOf("Intro\n\n---\n\n1. mine");
	own = own.apply(own.tr.insert(own.doc.content.size, own.schema.nodes.paragraph.create(null, own.schema.text("After"))));
	assert.equal(md(own), "Intro\n\n---\n\n1. mine\n\nAfter");
});
