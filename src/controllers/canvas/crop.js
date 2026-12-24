// Adjusting a cropped picture, as in Figma: double-click it and the whole picture
// shows faded around the window; drag a size handle to crop (the window changes,
// the picture stays), drag inside to move what the window shows, scroll (or
// the + and - buttons, or the arrow keys) to zoom in, Enter or Done to finish.
// What is kept on the element: iw, ih (the picture's own size), fx, fy (which part
// shows, 0 to 1) and zoom; models/canvas-check.js and views/canvas/render.js read them.
// Loaded on first use (controllers/canvas/canvas.js), with its small stylesheet.
import { cv } from "../../models/canvas-session.js";
import { begin, dom, end, select, touch } from "./core.js";

const MAX_ZOOM = 8;
let on = null; // { el, ghost, bar, drag }

const unit = (v) => Math.min(1, Math.max(0, v));

function imageSize(src) {
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => resolve({ w: img.naturalWidth || 0, h: img.naturalHeight || 0 });
		img.onerror = () => resolve({ w: 0, h: 0 });
		img.src = src;
	});
}

/** Where the whole picture lies on the element: its size, and its corner. */
function place(el) {
	const k = Math.max(el.w / el.iw, el.h / el.ih) * (el.zoom || 1);
	const w = el.iw * k;
	const h = el.ih * k;
	return { w, h, x: (el.w - w) * (el.fx ?? 0.5), y: (el.h - h) * (el.fy ?? 0.5) };
}

function paint() {
	const { el, ghost } = on;
	const p = place(el);
	ghost.setAttribute("transform", `translate(${el.x} ${el.y})`);
	ghost.innerHTML = `<image href="${el.src}" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" preserveAspectRatio="none" opacity="0.32"/><rect class="cv-crop__full" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" vector-effect="non-scaling-stroke"/><rect class="cv-crop__win" width="${el.w}" height="${el.h}" vector-effect="non-scaling-stroke"/>`;
}

/** Puts the picture at x, y on the element (it always covers the window), as focus fractions. */
function moveTo(x, y) {
	const { el } = on;
	const p = place(el);
	const rx = el.w - p.w;
	const ry = el.h - p.h;
	el.fx = rx ? unit(x / rx) : 0.5;
	el.fy = ry ? unit(y / ry) : 0.5;
	touch(el.id);
	paint();
}

/** Zooms about the middle of the window: what is there stays there. */
function zoomBy(f) {
	const { el } = on;
	const p = place(el);
	const u = (el.w / 2 - p.x) / p.w;
	const v = (el.h / 2 - p.y) / p.h;
	el.zoom = Math.min(MAX_ZOOM, Math.max(1, Math.round((el.zoom || 1) * f * 100) / 100));
	const q = place(el);
	moveTo(el.w / 2 - u * q.w, el.h / 2 - v * q.h);
}

const toLocal = (e) => {
	const r = dom.svg.getBoundingClientRect();
	return [(e.clientX - r.left - cv.view.x) / cv.view.z - on.el.x, (e.clientY - r.top - cv.view.y) / cv.view.z - on.el.y];
};

/** Moves the window's edges (handle h) to the board point bx, by; the picture stays where it is. */
function cropTo(bx, by) {
	const { el } = on;
	const { h, pic, x1: ox1, y1: oy1, x2: ox2, y2: oy2 } = on.drag;
	// The window stays inside the picture, and never so small the zoom would pass MAX_ZOOM.
	const minW = Math.max(8, pic.w / MAX_ZOOM);
	const minH = Math.max(8, pic.h / MAX_ZOOM);
	let x1 = ox1;
	let y1 = oy1;
	let x2 = ox2;
	let y2 = oy2;
	if (h.includes("w")) x1 = Math.min(Math.max(bx, pic.x), x2 - minW);
	if (h.includes("e")) x2 = Math.max(Math.min(bx, pic.x + pic.w), x1 + minW);
	if (h.includes("n")) y1 = Math.min(Math.max(by, pic.y), y2 - minH);
	if (h.includes("s")) y2 = Math.max(Math.min(by, pic.y + pic.h), y1 + minH);
	Object.assign(el, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
	// The zoom and focus that put the picture back at the same size and place.
	const base = Math.max(el.w / el.iw, el.h / el.ih);
	el.zoom = Math.min(MAX_ZOOM, Math.max(1, pic.w / el.iw / base));
	const p = place(el);
	const rx = el.w - p.w;
	const ry = el.h - p.h;
	el.fx = rx ? unit((pic.x - el.x) / rx) : 0.5;
	el.fy = ry ? unit((pic.y - el.y) / ry) : 0.5;
	touch(el.id);
	paint();
}

const onDown = (e) => {
	if (e.target.closest(".cv-crop__bar")) return;
	const [lx, ly] = toLocal(e);
	const p = place(on.el);
	// A size handle of the window: that crops (the picture stays put, the window changes).
	const handle = e.target.closest("[data-handle]");
	if (handle) {
		e.preventDefault();
		e.stopImmediatePropagation();
		dom.svg.setPointerCapture?.(e.pointerId);
		const { el } = on;
		on.drag = { h: handle.dataset.handle, id: e.pointerId, pic: { x: el.x + p.x, y: el.y + p.y, w: p.w, h: p.h }, x1: el.x, y1: el.y, x2: el.x + el.w, y2: el.y + el.h };
		return;
	}
	// Outside the picture and the window: done.
	if (lx < Math.min(0, p.x) || ly < Math.min(0, p.y) || lx > Math.max(on.el.w, p.x + p.w) || ly > Math.max(on.el.h, p.y + p.h)) return stop();
	e.preventDefault();
	e.stopImmediatePropagation();
	dom.svg.setPointerCapture?.(e.pointerId);
	on.drag = { x0: e.clientX, y0: e.clientY, px: p.x, py: p.y, id: e.pointerId };
};
const onMove = (e) => {
	const d = on.drag;
	if (!d || e.pointerId !== d.id) return;
	e.stopImmediatePropagation();
	if (d.h) {
		const [lx, ly] = toLocal(e);
		cropTo(lx + on.el.x, ly + on.el.y);
	} else moveTo(d.px + (e.clientX - d.x0) / cv.view.z, d.py + (e.clientY - d.y0) / cv.view.z);
};
const onUp = (e) => {
	if (!on.drag) return;
	e.stopImmediatePropagation();
	on.drag = null;
};
const onWheel = (e) => {
	e.preventDefault();
	e.stopImmediatePropagation();
	zoomBy(Math.exp(-e.deltaY / 300));
};
const onKey = (e) => {
	if (e.key === "Escape" || e.key === "Enter") stop();
	else if (e.key === "+" || e.key === "=") zoomBy(1.15);
	else if (e.key === "-") zoomBy(1 / 1.15);
	else if (e.key.startsWith("Arrow")) {
		const step = e.shiftKey ? 40 : 10;
		const p = place(on.el);
		moveTo(p.x + (e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0), p.y + (e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0));
	} else return;
	e.preventDefault();
	e.stopImmediatePropagation();
};

/** Starts adjusting a picture. */
export async function startCrop(el) {
	if (on) stop();
	if (!el.src) return;
	await import("../../styles/pages/canvas-crop.css");
	// A picture made before its size was kept: read it now.
	if (!el.iw || !el.ih) {
		const s = await imageSize(el.src);
		if (!s.w || !s.h) return;
		begin();
		el.iw = s.w;
		el.ih = s.h;
	} else begin();
	select([el.id]);
	const ghost = document.createElementNS("http://www.w3.org/2000/svg", "g");
	ghost.setAttribute("class", "cv-crop");
	ghost.style.pointerEvents = "none";
	// Under the elements, so only what the window doesn't cover shows.
	dom.layer.parentNode.insertBefore(ghost, dom.layer);
	const bar = document.createElement("div");
	bar.className = "cv-crop__bar";
	bar.innerHTML = '<button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="in" aria-label="Zoom in">+</button><button type="button" data-z="done" class="cv-crop__done">Done</button>';
	bar.addEventListener("click", (e) => {
		const b = e.target.closest("[data-z]");
		if (!b) return;
		if (b.dataset.z === "done") stop();
		else zoomBy(b.dataset.z === "in" ? 1.2 : 1 / 1.2);
	});
	dom.root.append(bar);
	on = { el, ghost, bar, drag: null };
	dom.svg.addEventListener("pointerdown", onDown, true);
	dom.svg.addEventListener("pointermove", onMove, true);
	dom.svg.addEventListener("pointerup", onUp, true);
	dom.svg.addEventListener("wheel", onWheel, { capture: true, passive: false });
	document.addEventListener("keydown", onKey, true);
	touch(el.id);
	paint();
}

/** Finishes: the choice is kept (and can be undone). */
export function stop() {
	if (!on) return;
	const { ghost, bar, el } = on;
	on = null;
	dom.svg.removeEventListener("pointerdown", onDown, true);
	dom.svg.removeEventListener("pointermove", onMove, true);
	dom.svg.removeEventListener("pointerup", onUp, true);
	dom.svg.removeEventListener("wheel", onWheel, { capture: true });
	document.removeEventListener("keydown", onKey, true);
	ghost.remove();
	bar.remove();
	end();
	touch(el.id);
}

export const cropping = () => !!on;
