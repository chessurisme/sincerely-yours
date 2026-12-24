// The keys (not while typing): V select, R rectangle, O ellipse, A arrow, L line,
// D draw, T text, I icon, F frame, C comment, Z snap on or off; Ctrl+Z / Ctrl+Shift+Z
// undo and redo, Ctrl+D duplicate, Ctrl+C / X / V copy, cut and paste, Delete,
// Ctrl+K make a component of what's picked, Ctrl+G group and Ctrl+Shift+G
// ungroup what's picked, Alt+L lock, Alt+P present and Alt+E edit again, Ctrl+A pick all,
// arrows nudge, Ctrl + / − zoom, Shift+1 everything in view.
import { GRID, isLinear } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { isSheetOpen, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { change, deselect, recenter, redo, saveNow, select, selectedEls, undo, visibleEls, zoomTo } from "./core.js";
import { startEdit, TEXT_KEYS, toggleTextStyle } from "./pointer.js";
import { deleteSelected, duplicate, groupSelected, reorder, toggleLock, ungroupSelected } from "./toolbar.js";
import { openComment } from "./comments.js";
import { createComponent } from "./components.js";
import { closeDrawer, openDrawer } from "./drawer.js";
import { exitPresent, presentKeys, startPresent } from "./late.js";
import { closePops, hidePanel } from "./panels.js";
import { KEY_TOOL, paintUndo, setSnap, setTool } from "./tools.js";

export const typing = (t) => t instanceof Element && !!t.closest("input, textarea, select, [contenteditable='true'], .ProseMirror");

export function onKey(e) {
	if (!cv.active || !document.documentElement.classList.contains("cv-on")) return;
	if (isSheetOpen() || !$("#lift").hidden) return;
	if (typing(e.target)) return;
	const mod = e.ctrlKey || e.metaKey;
	const k = e.key.toLowerCase();
	// Alt+P presents (the tools step aside), Alt+E goes back to editing; while presenting, the keys are its own.
	if (e.altKey && !mod && (e.code === "KeyP" || e.code === "KeyE")) {
		e.preventDefault();
		if (e.code === "KeyP") startPresent();
		else exitPresent();
		return;
	}
	if (cv.present) return presentKeys(e);
	if (e.altKey && !mod && e.code === "KeyC") {
		e.preventDefault();
		openDrawer("cards");
		return;
	}
	if (e.altKey && !mod && e.code === "KeyL") {
		e.preventDefault();
		const locked = toggleLock();
		if (locked === true) toast("Locked (Alt+L to unlock)", 1200);
		else if (locked === false) toast("Unlocked", 1000);
		return;
	}
	if (mod) {
		// Ctrl/Cmd + B, I, U and Shift+X style the picked texts and shapes.
		const style = TEXT_KEYS[e.shiftKey ? `+${e.code}` : e.code];
		if (style && toggleTextStyle(style)) {
			e.preventDefault();
			paintUndo();
			return;
		}
		if (k === "z" && !e.shiftKey) undo();
		else if ((k === "z" && e.shiftKey) || k === "y") redo();
		else if (k === "d") duplicate();
		else if (k === "k") createComponent();
		else if (k === "g") {
			if (e.shiftKey) ungroupSelected();
			else groupSelected();
		}
		else if (k === "a") select(visibleEls().map((x) => x.id));
		else if (k === "=" || k === "+") zoomTo(cv.view.z * 1.2);
		else if (k === "-") zoomTo(cv.view.z / 1.2);
		else if (k === "0") zoomTo(1);
		else if (k === "]") reorder(e.shiftKey ? "front" : "forward");
		else if (k === "[") reorder(e.shiftKey ? "back" : "backward");
		else if (k === "s") saveNow();
		else return; // c, x, v: the copy, cut and paste events below
		e.preventDefault();
		paintUndo();
		return;
	}
	if (e.altKey) return;
	if (k === "p") {
		e.preventDefault();
		$("#cv-file").click();
		return;
	}
	if (k === "delete" || k === "backspace") {
		e.preventDefault();
		deleteSelected();
		return;
	}
	if (k === "escape") {
		if (!$("#cv-pop").hidden) closePops();
		else if (!$("#cv-code").hidden) hidePanel($("#cv-code"));
		else if (!$("#cv-cards").hidden) closeDrawer();
		else if (cv.tool !== "select") setTool("select");
		else deselect();
		return;
	}
	if (k === "enter" && cv.selected.size === 1) {
		const el = selectedEls()[0];
		if (el.type === "text" || el.type === "shape" || el.type === "frame") {
			e.preventDefault();
			startEdit(el);
		} else if (el.type === "comment") openComment(el);
		return;
	}
	if (k.startsWith("arrow") && cv.selected.size) {
		e.preventDefault();
		const step = e.shiftKey ? GRID : 1;
		const dx = k === "arrowleft" ? -step : k === "arrowright" ? step : 0;
		const dy = k === "arrowup" ? -step : k === "arrowdown" ? step : 0;
		change(() =>
			selectedEls()
				.filter((x) => !x.locked)
				.forEach((x) => {
					x.x += dx;
					x.y += dy;
					if (isLinear(x)) {
						x.x1 += dx;
						x.x2 += dx;
						x.y1 += dy;
						x.y2 += dy;
					}
				}),
		);
		return;
	}
	if (e.shiftKey && (e.key === "!" || e.code === "Digit1")) {
		recenter();
		return;
	}
	if (e.code === "KeyZ" || k === "z") {
		e.preventDefault();
		if (!e.repeat) setSnap(!cv.snap);
		return;
	}
	if (KEY_TOOL[k] && !e.shiftKey) {
		e.preventDefault();
		setTool(KEY_TOOL[k]);
	}
}
