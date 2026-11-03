// Color swatches in the body editor, as a ProseMirror decoration plugin: the
// swatch is a widget, so it never ends up in the saved markdown.
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { createSwatch, findColors } from "../../utils/colors.js";
import { changedRanges, redoBlocks, textblocksIn } from "./changed-blocks.js";

// ── Editor ────────────────────────────────────────────────────────────────

/** The swatches for the colors in one textblock. */
function blockDecorations(block, blockPos) {
	const decos = [];
	block.forEach((node, offset) => {
		if (!node.isText) return;
		const pos = blockPos + 1 + offset;
		for (const { from, css } of findColors(node.text)) {
			// `marks` draws the swatch inside the same inline wrappers as the
			// text, so it sits inside an inline-code pill rather than before it.
			decos.push(
				Decoration.widget(pos + from, () => createSwatch(css), {
					side: -1,
					marks: node.marks,
					ignoreSelection: true,
					key: `color-swatch:${css}`,
				}),
			);
		}
	});
	return decos;
}

function buildDecorations(doc) {
	const decos = [];
	doc.descendants((node, pos) => {
		if (!node.isTextblock) return true;
		decos.push(...blockDecorations(node, pos));
		return false;
	});
	return DecorationSet.create(doc, decos);
}

// After a change, only the lines it touched are looked at again.
function nextDecorations(tr, set) {
	if (!tr.docChanged) return set;
	return redoBlocks(set.map(tr.mapping, tr.doc), tr.doc, textblocksIn(tr.doc, changedRanges(tr)), blockDecorations);
}

const colorSwatchKey = new PluginKey("colorSwatch");

export function colorSwatchPlugin() {
	return new Plugin({
		key: colorSwatchKey,
		state: {
			init: (_, state) => buildDecorations(state.doc),
			apply: nextDecorations,
		},
		props: {
			decorations: (state) => colorSwatchKey.getState(state),
		},
	});
}
