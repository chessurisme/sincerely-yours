// The wikilink and color-swatch decorations are redone line by line as the
// text changes; they should always match doing the whole note again.
import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorState, TextSelection } from "prosemirror-state";
import { parseMarkdown, schema } from "../src/models/markdown-schema.js";
import { changedRanges, textblocksIn } from "../src/views/editor/changed-blocks.js";
import { footnotePlugin } from "../src/views/editor/footnote.js";

// What the decorations look like, without the widget functions.
const shape = (set, doc) =>
	set
		.find(0, doc.content.size)
		.map((d) => `${d.from}-${d.to}:${d.spec.key || ""}${JSON.stringify(d.type.attrs || {})}`)
		.sort();

async function plugins() {
	globalThis.CSS ??= { supports: () => true };
	const { wikilinkPlugin } = await import("../src/views/editor/wikilinks.js");
	const { colorSwatchPlugin } = await import("../src/views/editor/color-swatch.js");
	return [wikilinkPlugin(), colorSwatchPlugin()];
}

function rand(seed) {
	return () => {
		seed = (seed * 1103515245 + 12345) & 0x7fffffff;
		return seed / 0x7fffffff;
	};
}

const BITS = ["a", " ", "[[", "]]", "[[Note]]", "[[Other]]", "#fff", "rgb(1,2,3)", "\n", "x"];

test("decorations made line by line match a full rebuild", async () => {
	const ps = await plugins();
	const md = "Hello [[One]] and #c50\n\n- item [[Two]] rgb(0 0 0)\n- more\n\n> quote [[Three]]\n\nplain";
	const r = rand(7);
	let state = EditorState.create({ doc: parseMarkdown(md), plugins: ps });
	for (let i = 0; i < 400; i++) {
		const size = state.doc.content.size;
		const tr = state.tr;
		const pick = r();
		const at = Math.floor(r() * size);
		const sel = TextSelection.near(state.doc.resolve(at));
		if (pick < 0.4) {
			const bit = BITS[Math.floor(r() * BITS.length)];
			tr.setSelection(sel);
			if (bit === "\n") tr.split(tr.selection.from);
			else tr.insertText(bit);
		} else if (pick < 0.55) {
			const to = Math.min(size, at + 1 + Math.floor(r() * 6));
			try {
				tr.delete(at, to);
			} catch (_) {
				continue;
			}
		} else if (pick < 0.65) {
			const to = Math.min(size, at + 1 + Math.floor(r() * 8));
			tr.addMark(at, to, schema.marks.strong.create());
		} else {
			tr.setSelection(sel);
		}
		state = state.apply(tr);
		const fresh = EditorState.create({ doc: state.doc, selection: state.selection, plugins: ps });
		for (const p of ps) {
			assert.deepEqual(shape(p.getState(state), state.doc), shape(p.getState(fresh), fresh.doc), `step ${i}, ${p.key}`);
		}
	}
});

test("a mark added counts as a change to its line", () => {
	const state = EditorState.create({ doc: parseMarkdown("one\n\ntwo\n\nthree") });
	const tr = state.tr.addMark(6, 9, schema.marks.strong.create());
	const blocks = textblocksIn(tr.doc, changedRanges(tr)).map((b) => b.node.textContent);
	assert.deepEqual(blocks, ["two"]);
});

test("a footnote typed into a note with none is still renumbered", () => {
	let state = EditorState.create({ doc: parseMarkdown("plain text"), plugins: [footnotePlugin()] });
	const link = schema.marks.link.create({ href: "#fn-5", title: null });
	state = state.apply(state.tr.insert(1, schema.text("5", [link])));
	const hrefs = [];
	state.doc.descendants((n) => {
		const l = n.isText && schema.marks.link.isInSet(n.marks);
		if (l) hrefs.push(l.attrs.href);
	});
	assert.deepEqual(hrefs, ["#fn-1"]);
});
