// The tool in hand, and the board's own buttons: undo, zoom, snap, fullscreen.
import { boundsOf, frameAround } from "../../models/canvas-boxes.js";
import { isLinear, makeElement } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { db } from "../../models/db.js";
import { ICONS } from "../../views/canvas/icons.js";
import { lineBox } from "../../views/canvas/render.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { canRedo, canUndo, change, dom, els, elsById, forgetRect, schedule, select, selectedEls } from "./core.js";
import { commitEdit, isEditing } from "./typing.js";
import { pointerHooks } from "./hand.js";

const TOOLS = [
	["select", "V", "Selection"],
	["rectangle", "R", "Rectangle"],
	["ellipse", "O", "Ellipse"],
	["arrow", "A", "Arrow"],
	["line", "L", "Line"],
	["draw", "D", "Draw"],
	["text", "T", "Text"],
	["icon", "I", "Icon"],
	["frame", "F", "Frame"],
	["comment", "C", "Comment"],
];
export const KEY_TOOL = Object.fromEntries(TOOLS.map(([t, k]) => [k.toLowerCase(), t]));

export function paintTools() {
	$("#cv-tools").innerHTML =
		TOOLS.map(([t, k, label]) => `<button type="button" class="cv-tool" data-tool="${t}" aria-pressed="${cv.tool === t}" title="${label} (${k})" aria-label="${label}" aria-keyshortcuts="${k}">${ICONS[t]}<kbd>${k}</kbd></button>`).join("") +
		`<span class="cv-tools__sep" aria-hidden="true"></span>` +
		`<button type="button" class="cv-tool" data-add="cards" title="Add cards (Alt+C)" aria-label="Add cards" aria-keyshortcuts="Alt+C">${ICONS.card}</button>` +
		`<button type="button" class="cv-tool" data-picture title="Add pictures (P)" aria-label="Add pictures" aria-keyshortcuts="P">${ICONS.image}<kbd>P</kbd></button>` +
		`<span class="cv-tools__sep" aria-hidden="true"></span><button type="button" class="cv-tool cv-tool--snap" data-snap aria-pressed="${cv.snap}" title="Snap (Z): to the dots and to other elements" aria-label="Snap" aria-keyshortcuts="Z">${ICONS.snap}<kbd>Z</kbd></button>`;
}

export function paintView() {
	$("#cv-view").innerHTML = `<button type="button" class="cv-btn" data-view="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${ICONS.undo}</button><button type="button" class="cv-btn" data-view="redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo">${ICONS.redo}</button><span class="cv-view__sep" aria-hidden="true"></span><button type="button" class="cv-btn" data-view="out" title="Zoom out (Ctrl −)" aria-label="Zoom out">${ICONS.zoomOut}</button><button type="button" class="cv-view__zoom" data-view="reset" data-cv-zoom-label title="Zoom to 100%" aria-label="Zoom to 100%">100%</button><button type="button" class="cv-btn" data-view="in" title="Zoom in (Ctrl +)" aria-label="Zoom in">${ICONS.zoomIn}</button><button type="button" class="cv-btn" data-view="recenter" title="Re-center (Shift+1)" aria-label="Re-center">${ICONS.recenter}</button><button type="button" class="cv-btn" data-view="full" title="Fullscreen" aria-label="Fullscreen" aria-pressed="false">${ICONS.fullscreen}</button>`;
}

/** Fullscreen: the side panel and the tabs hide, and the browser goes full screen where it can. */
export function setFull(on) {
	document.documentElement.classList.toggle("cv-full", on);
	const b = $('[data-view="full"]');
	if (b) {
		b.setAttribute("aria-pressed", String(on));
		b.innerHTML = on ? ICONS.exitFullscreen : ICONS.fullscreen;
		b.title = on ? "Leave fullscreen" : "Fullscreen";
		b.setAttribute("aria-label", b.title);
	}
	const el = document.documentElement;
	if (on && !document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
	if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
	forgetRect();
	schedule();
}

export function paintUndo() {
	const u = $('[data-view="undo"]');
	const r = $('[data-view="redo"]');
	if (u) u.disabled = !canUndo();
	if (r) r.disabled = !canRedo();
}

export function setTool(t) {
	if (isEditing()) commitEdit();
	// The Frame tool with things picked: one frame around them all, at once.
	if (t === "frame" && cv.tool === "select" && frameSelection()) return;
	cv.tool = t;
	if (t !== "draw") cv.pen.mode = "pen";
	dom.root.dataset.inHand = t;
	$("#cv-tools")
		.querySelectorAll("[data-tool]")
		.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === t)));
	if (t === "icon") pointerHooks.openIcon(null);
	schedule();
}

/** Puts a frame around what's picked (and behind it). True when it did. */
function frameSelection() {
	const sel = selectedEls().filter((e) => e.type !== "frame" || cv.selected.size > 1);
	if (!sel.length || (sel.length === 1 && sel[0].type === "frame")) return false;
	const byId = elsById();
	const box = boundsOf(sel.map((e) => (isLinear(e) ? lineBox(e, byId) : e)));
	if (!box) return false;
	const frame = makeElement("frame", {
		name: `Frame ${els().filter((e) => e.type === "frame").length + 1}`,
		...frameAround(box, cv.snap),
	});
	// Behind the first of them, so it holds them rather than covering them.
	change(() => {
		const list = els();
		const first = Math.min(...sel.map((e) => list.indexOf(e)));
		list.splice(Math.max(0, first), 0, frame);
	});
	select([frame.id]);
	toast(`Framed ${sel.length} element${sel.length === 1 ? "" : "s"}`, 1200);
	return true;
}

export function setSnap(on) {
	cv.snap = on;
	$("[data-snap]")?.setAttribute("aria-pressed", String(on));
	db.setSetting("canvasSnap", on);
	toast(on ? "Snap on" : "Snap off", 900);
}
