// Times in a note (0:45, 1:02:30) that jump the reader's video to that moment.
// The text stays as typed; each time is only tinted, and a click on it calls
// the seeker the reader gave (setTimeSeeker). Used by the reader's notes pad.
import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { findTimecodes } from "../../utils/timecodes.js";

let seeker = () => false; // (seconds) -> true when the video moved

export function setTimeSeeker(fn) {
	seeker = fn;
}

function decorations(doc) {
	const decos = [];
	doc.descendants((node, pos) => {
		if (node.isTextblock && node.type.spec.code) return false;
		if (!node.isText) return true;
		// Inline code keeps its text as written: no link.
		if (node.marks.some((m) => m.type.name === "code")) return false;
		// Each text run is checked on its own; a time split across two marks is not found.
		for (const t of findTimecodes(node.text)) {
			const from = pos + t.index;
			decos.push(Decoration.inline(from, from + t.length, { class: "timecode", "data-timecode": String(t.seconds) }));
		}
		return false;
	});
	return DecorationSet.create(doc, decos);
}

export function timecodesPlugin() {
	return new Plugin({
		state: {
			init: (_, { doc }) => decorations(doc),
			apply: (tr, old) => (tr.docChanged ? decorations(tr.doc) : old),
		},
		props: {
			decorations(state) {
				return this.getState(state);
			},
			handleDOMEvents: {
				click(view, e) {
					const el = e.target.closest ? e.target.closest("[data-timecode]") : null;
					if (!el) return false;
					e.preventDefault();
					seeker(Number(el.dataset.timecode));
					return true;
				},
			},
		},
	});
}
