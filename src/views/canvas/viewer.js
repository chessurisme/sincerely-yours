// A canvas card in the reader: the canvas fills the reader's whole side, a
// preview to roam around (drag or swipe to move, pinch, wheel or the buttons
// to zoom, page by page) and a button to open it on the Canvas to change it.
// Things that can fold wear their button: a tap shuts or opens a branch, for
// this look only (the card itself isn't changed).
import { state } from "../../models/state.js";
import { ICONS } from "./icons.js";
import { fillReal, realHolder } from "./real.js";
import { picture } from "./render.js";

const theme = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

export function canvasViewerEl(n) {
	const root = document.createElement("div");
	root.className = "cv-viewer";
	const pages = n.canvas.pages;
	let page = 0;
	let view = { x: 0, y: 0, z: 1 };
	let pic = null;
	let mind = null; // models/canvas-mind.js, read at the first fold here
	const folds = pages.map(() => new Map()); // per page: id -> folded shut here, over what the card says

	root.innerHTML = `
		<div class="cv-viewer__stage" tabindex="0" aria-label="Canvas preview: drag to move around, pinch or scroll with Ctrl to zoom">
			<div class="cv-viewer__board"></div>
		</div>
		<div class="cv-viewer__bar">
			<div class="cv-viewer__pages" role="tablist" aria-label="Pages"></div>
			<a class="cv-viewer__cta" href="#/canvas/${encodeURIComponent(n.id)}" data-nav="canvas/${n.id}">${ICONS.grip}<span>Show in Canvas</span></a>
			<span class="cv-viewer__tools">
				<button type="button" class="cv-btn" data-z="out" aria-label="Zoom out" title="Zoom out">${ICONS.zoomOut}</button>
				<button type="button" class="cv-btn" data-z="in" aria-label="Zoom in" title="Zoom in">${ICONS.zoomIn}</button>
				<button type="button" class="cv-btn" data-z="fit" aria-label="Re-center" title="Re-center">${ICONS.recenter}</button>
			</span>
		</div>`;
	const stage = root.querySelector(".cv-viewer__stage");
	const board = root.querySelector(".cv-viewer__board");
	const pagesEl = root.querySelector(".cv-viewer__pages");

	const apply = () => {
		board.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
	};
	// The stage fills the reader's side, so the reader's bar floats over its top
	// and this viewer's own bar over its foot: the picture fits in between
	// (--fit-top, --fit-bottom on the stage, styles/pages/canvas.css).
	let roamed = false; // moved or zoomed by hand: a new size of the stage leaves it where it is
	const fit = () => {
		roamed = false;
		if (!pic) return;
		const css = getComputedStyle(stage);
		const top = parseFloat(css.getPropertyValue("--fit-top")) || 0;
		const bottom = parseFloat(css.getPropertyValue("--fit-bottom")) || 0;
		const w = stage.clientWidth || 600;
		const h = Math.max(120, (stage.clientHeight || 360) - top - bottom);
		const z = Math.min(2, Math.max(0.05, Math.min(w / pic.w, h / pic.h)));
		view = { x: (w - pic.w * z) / 2, y: top + (h - pic.h * z) / 2, z };
		apply();
	};
	// The window, or the notes beside it, changing size: fitted again.
	if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => !roamed && fit()).observe(stage);
	const draw = ({ stay = false } = {}) => {
		const over = folds[page];
		// The card's own elements are never changed: a fold here is a copy.
		let els = over.size ? pages[page].elements.map((e) => (over.has(e.id) ? { ...e, collapsed: over.get(e.id) } : e)) : pages[page].elements;
		// A mind map closes up round what is folded here, as on the Canvas.
		const done = new Set();
		for (const id of mind ? over.keys() : []) {
			const plan = mind.mindLayout(els, id);
			if (!plan || done.has(plan.root)) continue;
			done.add(plan.root);
			els = els.map((e) => (plan.ys.has(e.id) && plan.ys.get(e.id) !== e.y ? { ...e, y: plan.ys.get(e.id) } : e));
		}
		const was = pic;
		const byId = new Map(els.map((e) => [e.id, e]));
		const ctx = { notes: new Map(state.notes.map((x) => [x.id, x])), boxes: new Map(state.boxes.map((b) => [b.id, b])) };
		pic = els.length ? picture(els, { theme: theme(), byId, ...ctx, pad: 32, background: false, real: { realHolder }, folds: "all" }) : null;
		board.innerHTML = pic ? pic.svg : '<p class="cv-viewer__empty">This page is empty.</p>';
		fillReal(board, ctx);
		pagesEl.innerHTML =
			pages.length > 1 ? pages.map((p, i) => `<button type="button" class="cv-page${i === page ? " is-on" : ""}" role="tab" aria-selected="${i === page}" data-page="${i}" title="${p.name.replace(/"/g, "&quot;")}">${i + 1}</button>`).join("") : "";
		if (stay && was && pic) {
			// The picture's corner moved as things folded: the board stays where it was.
			view = { ...view, x: view.x + (pic.x - was.x) * view.z, y: view.y + (pic.y - was.y) * view.z };
			apply();
		} else requestAnimationFrame(fit);
	};
	const toggleFold = async (id) => {
		const el = pages[page].elements.find((e) => e.id === id);
		if (!el) return;
		mind ||= await import("../../models/canvas-mind.js");
		const over = folds[page];
		const shut = !(over.has(id) ? over.get(id) : !!el.collapsed);
		over.set(id, shut);
		// The branches under it fold shut with it, as on the Canvas.
		if (shut) for (const k of mind.foldUnder(pages[page].elements.map((e) => (over.has(e.id) ? { ...e, collapsed: over.get(e.id) } : e)), id)) over.set(k, true);
		draw({ stay: true });
	};

	const zoomAt = (k, cx, cy) => {
		const z = Math.min(6, Math.max(0.05, view.z * k));
		const r = stage.getBoundingClientRect();
		const px = cx === undefined ? r.width / 2 : cx - r.left;
		const py = cy === undefined ? r.height / 2 : cy - r.top;
		view = { x: px - ((px - view.x) / view.z) * z, y: py - ((py - view.y) / view.z) * z, z };
		roamed = true;
		apply();
	};

	// Drag (or swipe) to roam; two fingers to pinch.
	const pts = new Map();
	let start = null;
	let tap = null; // where a press began, to tell a tap on a fold button from a drag
	stage.addEventListener("pointerdown", (e) => {
		tap = pts.size ? null : { x: e.clientX, y: e.clientY };
		stage.setPointerCapture(e.pointerId);
		pts.set(e.pointerId, [e.clientX, e.clientY]);
		start = { view: { ...view }, pts: new Map(pts) };
		stage.classList.add("is-moving");
	});
	stage.addEventListener("pointermove", (e) => {
		if (!pts.has(e.pointerId) || !start) return;
		pts.set(e.pointerId, [e.clientX, e.clientY]);
		const now = [...pts.values()];
		const was = [...start.pts.values()];
		if (now.length >= 2 && was.length >= 2) {
			const d0 = Math.hypot(was[0][0] - was[1][0], was[0][1] - was[1][1]) || 1;
			const d1 = Math.hypot(now[0][0] - now[1][0], now[0][1] - now[1][1]) || 1;
			const c0 = [(was[0][0] + was[1][0]) / 2, (was[0][1] + was[1][1]) / 2];
			const c1 = [(now[0][0] + now[1][0]) / 2, (now[0][1] + now[1][1]) / 2];
			const r = stage.getBoundingClientRect();
			const z = Math.min(6, Math.max(0.05, start.view.z * (d1 / d0)));
			const wx = (c0[0] - r.left - start.view.x) / start.view.z;
			const wy = (c0[1] - r.top - start.view.y) / start.view.z;
			view = { x: c1[0] - r.left - wx * z, y: c1[1] - r.top - wy * z, z };
		} else if (now.length === 1 && was.length === 1) {
			view = { ...start.view, x: start.view.x + now[0][0] - was[0][0], y: start.view.y + now[0][1] - was[0][1] };
		}
		roamed = true;
		apply();
	});
	const up = (e) => {
		if (tap && e.type === "pointerup" && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 6) {
			const mark = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-fold]");
			if (mark && board.contains(mark)) toggleFold(mark.dataset.fold);
		}
		tap = null;
		pts.delete(e.pointerId);
		start = pts.size ? { view: { ...view }, pts: new Map(pts) } : null;
		if (!pts.size) stage.classList.remove("is-moving");
	};
	stage.addEventListener("pointerup", up);
	stage.addEventListener("pointercancel", up);
	stage.addEventListener(
		"wheel",
		(e) => {
			// Ctrl + wheel (or a trackpad pinch) zooms; a plain wheel scrolls the page past it.
			if (!(e.ctrlKey || e.metaKey)) return;
			e.preventDefault();
			zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
		},
		{ passive: false },
	);
	stage.addEventListener("dblclick", (e) => {
		if (!document.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-fold]")) fit();
	});
	root.querySelector(".cv-viewer__tools").addEventListener("click", (e) => {
		const b = e.target.closest("[data-z]");
		if (!b) return;
		if (b.dataset.z === "fit") fit();
		else zoomAt(b.dataset.z === "in" ? 1.25 : 0.8);
	});
	pagesEl.addEventListener("click", (e) => {
		const b = e.target.closest("[data-page]");
		if (!b) return;
		page = Number(b.dataset.page);
		draw();
	});
	draw();
	return root;
}
