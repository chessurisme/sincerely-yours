// Typing in place: the text box over an element.
import { lineMiddle } from "../../models/canvas-lines.js";
import { TEXT_SIZES, TEXT_STYLES } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { FONT_STACK, fontWeight, LABEL_SIZE, lineHeight, paint, textBox, textWidth, wrapText } from "../../views/canvas/render.js";
import { $ } from "../../views/dom.js";
import { begin, change, dom, els, elsById, end, getEl, schedule, selectedEls, theme, toScreen, touch } from "./core.js";
import { lastStyle } from "./hand.js";

let editing = null; // text being typed in place: { id, field, isNew }

/** Opens the text box over an element: a text's words, a shape's label, a frame's name. */
export function startEdit(el, { isNew = false, field } = {}) {
	if (editing) commitEdit();
	const f = field || (el.type === "frame" ? "name" : "text");
	editing = { id: el.id, field: f, isNew };
	if (!isNew) begin();
	const ta = $("#cv-edit");
	ta.value = el[f] || "";
	ta.hidden = false;
	ta.dataset.kind = el.type === "shape" ? "shape" : f === "name" ? "name" : f === "label" ? "label" : "text";
	markEditing();
	positionEditor();
	requestAnimationFrame(() => {
		ta.focus({ preventScroll: true });
		if (!isNew) ta.select();
	});
	schedule();
}

/**
 * Hides the drawn words of what is being typed in, so only the text box shows
 * them. Run again after each drawing: a new or redrawn node would otherwise show
 * its words under the box, a little off, as a second blurred copy.
 */
export function markEditing() {
	if (!editing) return;
	for (const n of dom.layer.querySelectorAll(`[data-el="${editing.id}"], [data-mark="${editing.id}"]`)) n.classList.add("cv-editing");
}

/**
 * Turns bold, italic, underline or strike on or off: for the text being typed
 * in, or else for the picked texts and shapes (on for all unless all have it).
 * Returns whether anything could take it.
 */
export function toggleTextStyle(key) {
	if (!TEXT_STYLES.includes(key)) return false;
	const styled = (e) => e && (e.type === "text" || e.type === "shape");
	if (editing) {
		const el = getEl(editing.id);
		// A frame's name and a line's label keep the plain look.
		if (!styled(el) || editing.field !== "text") return false;
		el[key] = !el[key];
		if (el.type === "text") {
			Object.assign(el, textBox(el));
			lastStyle.text[key] = el[key];
		}
		touch(el.id);
		positionEditor();
		return true;
	}
	const list = selectedEls().filter(styled);
	if (!list.length) return false;
	const on = !list.every((e) => e[key]);
	change(() =>
		list.forEach((e) => {
			e[key] = on;
			if (e.type === "text") Object.assign(e, textBox(e));
		}),
	);
	if (list.some((e) => e.type === "text")) lastStyle.text[key] = on;
	return true;
}

export function positionEditor() {
	if (!editing) return;
	const el = getEl(editing.id);
	const ta = $("#cv-edit");
	if (!el) return commitEdit();
	const z = cv.view.z;
	const root = dom.root.getBoundingClientRect();
	const kind = ta.dataset.kind;
	let size = TEXT_SIZES[el.size] || 20;
	let font = el.font || "sans";
	// Labels and frame names are plain; a text's and a shape's words wear their style.
	let style = kind === "text" || kind === "shape" ? el : null;
	let x = el.x;
	let y = el.y;
	let w = el.w;
	let h = el.h;
	if (kind === "name") {
		size = 13;
		font = "sans";
		style = null;
		y = el.y - 22;
		h = 20;
		w = Math.max(160, el.w);
	}
	if (kind === "label") {
		// A line's label: a small box on its middle.
		size = LABEL_SIZE;
		font = "sans";
		style = null;
		const [mx, my] = lineMiddle(el, elsById());
		const lines = String(ta.value || " ").split("\n");
		w = Math.max(96, ...lines.map((l) => textWidth(l, font, size) + 24));
		h = lines.length * lineHeight(size);
		x = mx - w / 2;
		y = my - h / 2;
	}
	const [sx, sy] = toScreen(x, y);
	ta.style.left = `${sx - root.left}px`;
	ta.style.top = `${sy - root.top}px`;
	ta.style.width = `${Math.max(kind === "text" ? 40 : 60, w * z + (kind === "text" ? 24 * z : 0))}px`;
	ta.style.height = `${Math.max(size * 1.4 * z, h * z)}px`;
	ta.style.fontSize = `${size * z}px`;
	ta.style.lineHeight = `${lineHeight(size) * z}px`;
	ta.style.fontFamily = FONT_STACK[font];
	ta.style.fontWeight = String(fontWeight(font, style));
	ta.style.fontStyle = style && style.italic ? "italic" : "normal";
	ta.style.textDecoration = [style && style.underline && "underline", style && style.strike && "line-through"].filter(Boolean).join(" ") || "none";
	ta.style.color = paint(kind === "name" ? "gray" : kind === "label" ? el.stroke : el.textColor || "ink", 0, theme());
	if (kind === "shape") {
		const lines = wrapText(ta.value || " ", font, size, Math.max(10, w - 16), style).length;
		const top = (h - lines * lineHeight(size)) / 2;
		ta.style.paddingTop = `${Math.max(0, top) * z}px`;
		ta.style.paddingInline = `${8 * z}px`;
	} else {
		ta.style.paddingTop = "0";
		ta.style.paddingInline = "0";
	}
}

function onEditInput() {
	if (!editing) return;
	const el = getEl(editing.id);
	if (!el) return;
	const ta = $("#cv-edit");
	el[editing.field] = ta.value;
	if (el.type === "text") Object.assign(el, textBox(el));
	touch(el.id);
	positionEditor();
}

export function commitEdit() {
	if (!editing) return;
	const { id, isNew } = editing;
	editing = null;
	const ta = $("#cv-edit");
	ta.hidden = true;
	ta.blur();
	const el = getEl(id);
	for (const n of dom.layer.querySelectorAll(`[data-el="${id}"], [data-mark="${id}"]`)) n.classList.remove("cv-editing");
	if (el && el.type === "text" && !String(el.text || "").trim()) {
		const i = els().indexOf(el);
		if (i >= 0) els().splice(i, 1);
		cv.selected.delete(id);
		touch(id);
		if (isNew) {
			// Nothing was typed: as if it never was.
			end();
			schedule();
			return;
		}
	} else if (el) {
		if (el.type === "text") Object.assign(el, textBox(el));
		touch(id);
	}
	end();
	schedule();
}
export const isEditing = () => !!editing;
/** The keys (with Ctrl or Cmd; "+" means with Shift too) that style a text. */
export const TEXT_KEYS = { KeyB: "bold", KeyI: "italic", KeyU: "underline", "+KeyX": "strike" };

/** Hears the text box. */
export function initTyping() {
	const ta = $("#cv-edit");
	ta.addEventListener("input", onEditInput);
	ta.addEventListener("blur", () => setTimeout(() => editing && document.activeElement !== ta && commitEdit(), 0));
	ta.addEventListener("keydown", (e) => {
		e.stopPropagation();
		// Ctrl/Cmd + B, I, U and Shift+X style the words while typing them.
		const style = (e.ctrlKey || e.metaKey) && !e.altKey && TEXT_KEYS[e.shiftKey ? `+${e.code}` : e.code];
		if (style) {
			e.preventDefault();
			toggleTextStyle(style);
			return;
		}
		if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey)) || (e.key === "Enter" && ta.dataset.kind === "name")) {
			e.preventDefault();
			commitEdit();
		}
	});
}
