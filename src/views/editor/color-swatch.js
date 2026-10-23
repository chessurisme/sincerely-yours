// Color swatches in the body editor, as a ProseMirror decoration plugin: the
// swatch is a widget, so it never ends up in the saved markdown.
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { createSwatch, findColors } from "../../utils/colors.js";

// ── Editor ────────────────────────────────────────────────────────────────

function buildDecorations(doc) {
	const decos = [];
	doc.descendants((node, pos) => {
		if (!node.isText) return;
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
	return DecorationSet.create(doc, decos);
}

const colorSwatchKey = new PluginKey("colorSwatch");

export function colorSwatchPlugin() {
	return new Plugin({
		key: colorSwatchKey,
		state: {
			init: (_, state) => buildDecorations(state.doc),
			apply: (tr, set) => (tr.docChanged ? buildDecorations(tr.doc) : set),
		},
		props: {
			decorations: (state) => colorSwatchKey.getState(state),
		},
	});
}
