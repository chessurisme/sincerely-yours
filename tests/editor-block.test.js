// What the cursor's line is, for the Notepad's toolbar (models/editor-block.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { AllSelection, EditorState, TextSelection } from "prosemirror-state";
import { parseMarkdown } from "../src/models/markdown-schema.js";
import { blockAt } from "../src/models/editor-block.js";

/** The block around `word` in `markdown`. */
function at(markdown, word) {
	const doc = parseMarkdown(markdown);
	let pos = 0;
	doc.descendants((node, p) => {
		if (node.isText && node.text.includes(word)) pos = p + node.text.indexOf(word);
	});
	return blockAt(EditorState.create({ doc, selection: TextSelection.create(doc, pos) }));
}

test("blockAt says the kind of text, the list and the box around the cursor", () => {
	assert.deepEqual(at("Plain words", "words"), { text: "paragraph", list: "", box: "" });
	assert.equal(at("### A head", "head").text, "heading3");
	assert.equal(at("```\nlet a\n```", "let").text, "code");
	assert.equal(at("- dot", "dot").list, "bullet");
	assert.equal(at("1. one", "one").list, "ordered");
	assert.equal(at("- [ ] tent", "tent").list, "task");
	assert.equal(at("> said", "said").box, "quote");
	assert.deepEqual(at("> [!info|blue]\n> - inside", "inside"), { text: "paragraph", list: "bullet", box: "callout" });
});

test("blockAt names the closest list when one sits in another", () => {
	assert.equal(at("1. one\n   - [ ] box\n", "box").list, "task");
	assert.equal(at("- [ ] box\n  1. deep\n", "deep").list, "ordered");
});

test("with the whole note picked, its first line speaks for it", () => {
	const doc = parseMarkdown("- dot\n\nwords");
	assert.equal(blockAt(EditorState.create({ doc, selection: new AllSelection(doc) })).list, "bullet");
});
