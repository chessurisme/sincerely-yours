// Smart math in the editor: type a sum and "=" ("2+2=", "sqrt(81)=",
// "(x+x)(2x-x)=", "x(x²+6)=" with the 2 as superscript) and its answer
// shows after the cursor in grey, not yet typed, at the end of a line or between
// words. A swipe across the note, Tab, a tap on the answer or (at the end of a
// line) the right arrow types it in; anything else typed carries on as usual,
// and Escape hides it. Not in code.
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "../../models/markdown-schema.js";
import { answerFor } from "../../utils/smart-math.js";

const key = new PluginKey("mathGhost");
const SWIPE = 40; // px across, and mostly sideways

const LOWER = { 0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉" };

/**
 * The line's text up to `end`, with raised and lowered text spelled out for
 * the sum: superscript "2" after x reads "x^(2)", subscript "1" reads "x₁".
 */
export function lineText(block, end) {
	let text = "";
	block.content.cut(0, end).forEach((node) => {
		if (!node.isText) {
			text += " ";
			return;
		}
		if (schema.marks.sup.isInSet(node.marks)) {
			// An "=" typed while still raised still ends the sum.
			const [, raised, eq] = /^(.*?)(\s*=?\s*)$/s.exec(node.text);
			text += (raised.trim() ? `^(${raised})` : raised) + eq;
		}
		else if (schema.marks.sub.isInSet(node.marks)) text += node.text.replace(/\d/g, (d) => LOWER[d]);
		else text += node.text;
	});
	return text;
}

/**
 * Whether `answer` can go in front of `after`, the rest of the line: nothing, or
 * words a space or a mark away. Not when a number or the answer itself is there already.
 */
export function roomForAnswer(after, answer) {
	const rest = after.trimStart();
	if (!rest) return true;
	if (/^[^\s.,;:!?)\]}…"'’”]/.test(after)) return false;
	if (/^[-−+~≈]?\s*\p{Sc}?\s*[.,]?\d/u.test(rest)) return false;
	return !rest.replace(/\s/g, "").startsWith(answer.replace(/\s/g, ""));
}

/** The answer on offer at the cursor: { pos, text, last } (`last`: nothing follows it on the line), or null. */
function offerAt(state) {
	const { selection } = state;
	if (!selection.empty) return null;
	const { $from } = selection;
	const parent = $from.parent;
	if (!parent.isTextblock || parent.type.spec.code) return null;
	if (schema.marks.code.isInSet(state.storedMarks || $from.marks())) return null;
	const before = lineText(parent, $from.parentOffset);
	if (!/=\s*$/.test(before)) return null;
	const answer = answerFor(before);
	if (!answer) return null;
	// A line break or a picture ends the line.
	const after = parent.textBetween($from.parentOffset, parent.content.size, "", "\n").split("\n")[0];
	if (!roomForAnswer(after, answer)) return null;
	// Spaced like the sum: "2 + 2 =" gets " 4", "2+2=" gets "4".
	const space = /\s=$/.test(before) ? " " : "";
	return { pos: $from.pos, text: space + answer, last: !after.trim() };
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
				const offer = key.getState(view.state);
				if (!offer) return false;
				// Between words the right arrow still walks through the text.
				if ((event.key === "Tab" && !event.shiftKey) || (event.key === "ArrowRight" && offer.last)) {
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
