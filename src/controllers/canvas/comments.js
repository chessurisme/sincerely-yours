// The box of the comment that is open.
import { cv } from "../../models/canvas-session.js";
import { $ } from "../../views/dom.js";
import { change, dom, els, elsById, pinNum, schedule, toScreen } from "./core.js";
import { deleteSelected } from "./toolbar.js";
import { closePops } from "./panels.js";

let noteOpen = null; // the comment open: { id, isNew }

export function openComment(el, { isNew = false } = {}) {
	closePops();
	noteOpen = { id: el.id, isNew };
	const box = $("#cv-note");
	const ta = $("#cv-note-text");
	ta.value = el.text || "";
	$("#cv-note-num").textContent = `Pin ${pinNum(el.id)}`;
	$("#cv-note-when").textContent = el.createdAt ? new Date(el.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
	box.hidden = false;
	const root = dom.root.getBoundingClientRect();
	const [sx, sy] = toScreen(el.x + el.w, el.y);
	box.style.left = `${Math.max(8, Math.min(root.width - box.offsetWidth - 8, sx - root.left + 8))}px`;
	box.style.top = `${Math.max(8, Math.min(root.height - box.offsetHeight - 8, sy - root.top))}px`;
	setTimeout(() => ta.focus({ preventScroll: true }), 30);
}

export function closeNote() {
	if (!noteOpen) return;
	const { id, isNew } = noteOpen;
	noteOpen = null;
	$("#cv-note").hidden = true;
	const el = elsById().get(id);
	const text = $("#cv-note-text").value;
	if (!el) return;
	if (!text.trim() && isNew) {
		change(() => {
			const list = els();
			list.splice(list.indexOf(el), 1);
		});
		cv.selected.delete(id);
		schedule();
		return;
	}
	if (text !== el.text) change(() => (el.text = text));
}

/** Hears the open comment's box. */
export function initComments() {
	document.addEventListener("pointerdown", (e) => {
		// Taps on the board close it themselves (pointer.js), after any new pin is down.
		if (noteOpen && !e.target.closest("#cv-note, #cv-svg")) closeNote();
	});
	$("#cv-note-text").addEventListener("keydown", (e) => {
		e.stopPropagation();
		if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) closeNote();
	});
	$("#cv-note-del").addEventListener("click", () => {
		if (!noteOpen) return;
		const id = noteOpen.id;
		noteOpen = null;
		$("#cv-note").hidden = true;
		cv.selected = new Set([id]);
		deleteSelected();
	});
}
