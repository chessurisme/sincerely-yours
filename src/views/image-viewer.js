// The image viewer.
//
// The full image, fitted to the screen. Pinch, the wheel / trackpad, double-tap
// and the +/- buttons zoom (1x–6x) around the point under the finger or cursor;
// drag pans once zoomed. Transform is translate + scale from the top-left corner.
// When the card has more than one image, the viewer is a carousel: swipe (at
// 100%), the side arrows or the arrow keys step through them in reading order.
import { $, $$ } from "./dom.js";
import { readerAtts, readerBody, readerLead } from "./reader/elements.js";

// The gesture under way (controllers/image-viewer.js); opening the viewer clears it.
export const gesture = {
	pinch: null, // two fingers down: { dist, scale } when they landed
	pan: null, // one finger or the mouse down: where it started
	lastTap: 0, // when the last tap ended, to catch a double-tap
};

export const viewer = $("#viewer");
export const viewerStage = $("#viewer-stage");
export const viewerImg = $("#viewer-img");
export const viewerLevel = $("#viewer-level");
const ZOOM_MIN = 1;
const ZOOM_MAX = 6;
export const view = { scale: 1, x: 0, y: 0 };
export const pointers = new Map();
let viewerReturnFocus = null;
export let viewerSet = [];
export let viewerIndex = 0;

export function applyView(animate = false) {
	viewer.classList.toggle("viewer--animate", animate);
	viewerImg.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
	viewer.classList.toggle("viewer--zoomed", view.scale > 1.001);
	viewerLevel.textContent = `${Math.round(view.scale * 100)}%`;
	$("#viewer-out").disabled = view.scale <= ZOOM_MIN + 0.001;
	$("#viewer-in").disabled = view.scale >= ZOOM_MAX - 0.001;
}

/** Keep the zoomed image covering the stage: no panning it off into empty space. */
export function clampView() {
	const w = viewerImg.offsetWidth * view.scale;
	const h = viewerImg.offsetHeight * view.scale;
	const sw = viewerStage.clientWidth;
	const sh = viewerStage.clientHeight;
	const baseX = (sw - viewerImg.offsetWidth) / 2;
	const baseY = (sh - viewerImg.offsetHeight) / 2;
	// x/y are offsets from the image's resting (centered) spot.
	const fit = (off, size, stage, base) => (size <= stage ? (stage - size) / 2 - base : Math.min(-base, Math.max(stage - size - base, off)));
	view.x = fit(view.x, w, sw, baseX);
	view.y = fit(view.y, h, sh, baseY);
}

/** Zoom to `next`, keeping the stage point (cx, cy) fixed under the finger / cursor. */
export function zoomAt(next, cx, cy, animate = false) {
	const scale = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next));
	const rect = viewerImg.getBoundingClientRect();
	const stage = viewerStage.getBoundingClientRect();
	// The image's own point under (cx, cy), in unscaled pixels.
	const ix = (cx - rect.left) / view.scale;
	const iy = (cy - rect.top) / view.scale;
	const baseX = stage.left + (viewerStage.clientWidth - viewerImg.offsetWidth) / 2;
	const baseY = stage.top + (viewerStage.clientHeight - viewerImg.offsetHeight) / 2;
	view.scale = scale;
	view.x = cx - baseX - ix * scale;
	view.y = cy - baseY - iy * scale;
	clampView();
	applyView(animate);
}

// A picture this much taller (or wider) than the screen scrolls at full width (or height).
const EXTREME = 1.8;
let fitWhole = false; // "Show the whole picture" was pressed for this one

/**
 * A very tall picture (a long screenshot, an infographic) fills the screen's
 * width and scrolls down; a very wide one fills its height and scrolls across.
 * Any other fits whole. The fit button switches a long one between the two.
 */
export function shapeViewer() {
	const w = viewerImg.naturalWidth;
	const h = viewerImg.naturalHeight;
	if (!w || !h) return;
	const sw = viewerStage.clientWidth || innerWidth;
	const sh = viewerStage.clientHeight || innerHeight;
	const tall = h / w > (sh / sw) * EXTREME;
	const wide = w / h > (sw / sh) * EXTREME;
	const scroll = (tall || wide) && !fitWhole;
	viewer.classList.toggle("viewer--scroll", scroll);
	viewer.classList.toggle("viewer--tall", tall);
	viewer.classList.toggle("viewer--wide", wide);
	const fit = $("#viewer-fit");
	fit.hidden = !(tall || wide);
	const label = scroll ? "Show the whole picture" : tall ? "Fill the width" : "Fill the height";
	fit.setAttribute("aria-label", label);
	fit.title = label;
	fit.setAttribute("aria-pressed", String(!scroll));
	viewerStage.scrollTo(0, 0);
}

export function toggleFitWhole() {
	fitWhole = !fitWhole;
	view.scale = 1;
	view.x = view.y = 0;
	applyView();
	shapeViewer();
}

export function stageCenter() {
	const r = viewerStage.getBoundingClientRect();
	return [r.left + r.width / 2, r.top + r.height / 2];
}

/** Every image in the open card that the viewer can show, in reading order. */
function readerImages() {
	return [
		...(readerLead.hidden ? [] : [readerLead]),
		...$$("#reader-options img"),
		...$$("img", readerBody).filter((img) => !img.closest("a[href]")),
		...$$(".att--image img", readerAtts),
	].filter((img) => img.getAttribute("src"));
}

/** Show image `i` of the set at 100%; `dir` (-1 / 1) slides it in from that side. */
function showViewerImage(i, dir = 0) {
	viewerIndex = i;
	fitWhole = false;
	viewer.classList.remove("viewer--scroll", "viewer--tall", "viewer--wide");
	$("#viewer-fit").hidden = true;
	const img = viewerSet[i];
	viewerImg.src = img.src;
	viewerImg.alt = img.alt || "";
	// A book cover keeps its book shape (square spine, rounded fore-edge) here too.
	viewer.dataset.shape = img.parentElement?.dataset.shape || "";
	// The picture's caption (or, failing that, its description) under it.
	const caption = $("#viewer-caption");
	const figcaption = img.closest("figure") && img.closest("figure").querySelector("figcaption");
	caption.textContent = ((figcaption && figcaption.textContent) || img.getAttribute("title") || img.alt || "").trim();
	caption.hidden = !caption.textContent;
	view.scale = 1;
	view.x = 0;
	view.y = 0;
	applyView();
	const many = viewerSet.length > 1;
	const count = $("#viewer-count");
	count.hidden = !many;
	count.textContent = `${i + 1} / ${viewerSet.length}`;
	$("#viewer-prev").hidden = $("#viewer-next").hidden = !many;
	$("#viewer-prev").disabled = i === 0;
	$("#viewer-next").disabled = i === viewerSet.length - 1;
	if (dir && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
		viewerImg.animate([{ translate: `${dir * 48}px 0`, opacity: 0 }, { translate: "0 0", opacity: 1 }], {
			duration: 220,
			easing: "cubic-bezier(0.23, 1, 0.32, 1)",
		});
	}
}

/** Step to the previous (-1) or next (1) image; false at either end. */
export function stepViewer(dir) {
	const i = viewerIndex + dir;
	if (i < 0 || i >= viewerSet.length) return false;
	showViewerImage(i, dir);
	return true;
}

export function openViewer(img) {
	viewerReturnFocus = document.activeElement;
	viewerSet = readerImages();
	let i = viewerSet.indexOf(img);
	if (i < 0) {
		viewerSet = [img];
		i = 0;
	}
	pointers.clear();
	gesture.pinch = gesture.pan = null;
	viewer.hidden = false;
	showViewerImage(i);
	$("#viewer-close").focus({ preventScroll: true });
}

export function closeViewer() {
	if (viewer.hidden) return;
	viewer.hidden = true;
	viewer.classList.remove("viewer--picking");
	$("#viewer-dropper").setAttribute("aria-pressed", "false");
	$("#viewer-picked").hidden = true;
	viewerImg.removeAttribute("src");
	viewerSet = [];
	if (viewerReturnFocus && viewerReturnFocus.isConnected) viewerReturnFocus.focus({ preventScroll: true });
	viewerReturnFocus = null;
}
