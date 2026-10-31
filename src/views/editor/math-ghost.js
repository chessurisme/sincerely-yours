// Smart math in the editor: type a sum and "=" ("2+2=", "sqrt(81)=",
// "(x+x)(2x-x)=") and its answer shows after the cursor in grey, not yet
// typed. A swipe across the note, Tab, the right arrow or a tap on the
// answer types it in; anything else typed carries on as usual, and Escape
// hides it. Not in code.
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "../../models/markdown-schema.js";
import { answerFor } from "../../utils/smart-math.js";

const key = new PluginKey("mathGhost");
const SWIPE = 40; // px across, and mostly sideways

/** The answer on offer at the cursor: { pos, text }, or null. */
function offerAt(state) {
	const { selection } = state;
	if (!selection.empty) return null;
	const { $from } = selection;
	const parent = $from.parent;
	if (!parent.isTextblock || parent.type.spec.code) return null;
	// Only at the end of the line, right after the "=".
	if (parent.textBetween($from.parentOffset, parent.content.size, "", "").trim()) return null;
	if (schema.marks.code.isInSet(state.storedMarks || $from.marks())) return null;
	const before = parent.textBetween(0, $from.parentOffset, "\n", " ").split("\n").pop();
	if (!/=\s*$/.test(before)) return null;
	const answer = answerFor(before);
	if (!answer) return null;
	// Spaced like the sum: "2 + 2 =" gets " 4", "2+2=" gets "4".
	const space = /\s=$/.test(before) ? " " : "";
	return { pos: $from.pos, text: space + answer };
}

function accept(view) {
	const offer = key.getState(view.state);
	if (!offer) return false;
	view.dispatch(view.state.tr.insertText(offer.text, offer.pos).scrollIntoView());
	return true;
}

export function mathGhostPlugin() {
	let touch = null;
	return new Plugin({
		key,
		state: {
			init: (_, state) => offerAt(state),
			apply(tr, prev, _old, state) {
				if (tr.getMeta(key) === "hide") return null;
				// Hidden with Escape: stays hidden until the line changes.
				if (prev === null && !tr.docChanged && !tr.selectionSet) return null;
				return offerAt(state);
			},
		},
		props: {
			decorations(state) {
				const offer = key.getState(state);
				if (!offer) return null;
				const ghost = Decoration.widget(
					offer.pos,
					(view) => {
						const span = document.createElement("span");
						span.className = "math-ghost";
						span.textContent = offer.text;
						span.title = "Swipe, or press Tab, to fill in";
						span.setAttribute("aria-label", `Answer: ${offer.text}. Press Tab to fill it in.`);
						span.addEventListener("mousedown", (e) => {
							e.preventDefault();
							accept(view);
						});
						return span;
					},
					{ side: 1, key: `math-${offer.text}`, ignoreSelection: true },
				);
				return DecorationSet.create(state.doc, [ghost]);
			},
			handleKeyDown(view, event) {
				if (!key.getState(view.state)) return false;
				if ((event.key === "Tab" && !event.shiftKey) || event.key === "ArrowRight") {
					event.preventDefault();
					return accept(view);
				}
				if (event.key === "Escape") {
					view.dispatch(view.state.tr.setMeta(key, "hide"));
					return true;
				}
				return false;
			},
			handleDOMEvents: {
				touchstart(view, event) {
					const t = event.touches[0];
					touch = key.getState(view.state) && event.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
					return false;
				},
				touchend(view, event) {
					if (!touch) return false;
					const t = event.changedTouches[0];
					const dx = t.clientX - touch.x;
					const dy = t.clientY - touch.y;
					touch = null;
					if (Math.abs(dx) < SWIPE || Math.abs(dy) > Math.abs(dx) * 0.6) return false;
					if (event.cancelable) event.preventDefault();
					return accept(view);
				},
			},
		},
	});
}
