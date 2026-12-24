// The image viewer.
//
// The full image, fitted to the screen. Pinch, the wheel / trackpad, double-tap
// and the +/- buttons zoom (1x–6x) around the point under the finger or cursor;
// drag pans once zoomed. Transform is translate + scale from the top-left corner.
// When the card has more than one image, the viewer is a carousel: swipe (at
// 100%), the side arrows or the arrow keys step through them in reading order.
import { captionOf, realWords } from "../models/captions.js";
import { pictureSources } from "../models/space.js";
import { state } from "../models/state.js";
import { $, $$ } from "./dom.js";
import { trapFocus } from "./focus.js";
import { readerAtts, readerBody, readerLead } from "./reader/elements.js";
import { rubberClamp, swapUse } from "../utils/motion.js";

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
let releaseFocus = null;
let growFrom = null; // where the tapped picture sat on the page, until its larger self has loaded
export let viewerSet = [];
export let viewerIndex = 0;
let renderedX = 0;

export function applyView(animate = false) {
	viewer.classList.toggle("viewer--animate", animate && Math.abs(view.x - renderedX) < 0.5);
	renderedX = view.x;
	viewerImg.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
	viewer.classList.toggle("viewer--zoomed", view.scale > 1.001);
	viewerLevel.textContent = `${Math.round(view.scale * 100)}%`;
	$("#viewer-out").disabled = view.scale <= ZOOM_MIN + 0.001;
	$("#viewer-in").disabled = view.scale >= ZOOM_MAX - 0.001;
}

/** Keep the zoomed image covering the stage: no panning it off into empty space. */
export function clampView(rubber = false) {
	const w = viewerImg.offsetWidth * view.scale;
	const h = viewerImg.offsetHeight * view.scale;
	const sw = viewerStage.clientWidth;
	const sh = viewerStage.clientHeight;
	const baseX = (sw - viewerImg.offsetWidth) / 2;
	const baseY = (sh - viewerImg.offsetHeight) / 2;
	// x/y are offsets from the image's resting (centered) spot.
	// Held (`rubber`), past an edge it still follows the finger, ever more
	// stiffly; let go, it eases back to the edge.
	const fit = (off, size, stage, base) => {
		if (size <= stage) return rubber ? rubberClamp(off, (stage - size) / 2 - base, (stage - size) / 2 - base, stage / 2) : (stage - size) / 2 - base;
		const lo = stage - size - base;
		const hi = -base;
		return rubber ? rubberClamp(off, lo, hi, stage / 2) : Math.min(hi, Math.max(lo, off));
	};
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

/**
 * Every picture opens whole, fitted to the screen, however tall or wide;
 * pinch or zoom in to see it closer.
 */
export function shapeViewer() {
	viewerStage.scrollTo(0, 0);
	const from = growFrom;
	growFrom = null;
	if (!from || !from.width || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
	// It grows out of the picture that was tapped.
	const to = viewerImg.getBoundingClientRect();
	if (!to.width) return;
	const scale = from.width / to.width;
	const x = from.left - to.left;
	const y = from.top + from.height / 2 - (to.top + (to.height * scale) / 2);
	viewerImg.animate([{ translate: `${x}px ${y}px`, scale }, { translate: "0 0", scale: 1 }], { duration: 280, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
}

export function stageCenter() {
	const r = viewerStage.getBoundingClientRect();
	return [r.left + r.width / 2, r.top + r.height / 2];
}

/** Every picture in the open card, in reading order, those still waiting for their file too. */
function readerPictures() {
	return [
		...(readerLead.hidden ? [] : [readerLead]),
		...$$("#reader-options img"),
		...$$("img", readerBody).filter((img) => !img.closest("a[href]")),
		...$$(".att--image img", readerAtts),
	];
}

/** The ones the viewer can show. */
const readerImages = () => readerPictures().filter((img) => img.getAttribute("src"));

/**
 * The bigger copy of a cover from sites that size it in the address: Amazon
 * and Goodreads ("._SY160_.jpg"), Open Library ("-M.jpg"). Anything else is
 * left as it is.
 */
export function largerCover(src) {
	if (!/^https?:/.test(src || "")) return src;
	if (/(?:media-amazon|images-amazon|ssl-images-amazon|gr-assets)\.com\//.test(src)) return src.replace(/\._[A-Z][A-Z0-9_,]*_(\.\w+)(?=$|\?)/, "$1");
	if (/covers\.openlibrary\.org\//.test(src)) return src.replace(/-[SM](\.jpg)(?=$|\?)/, "-L$1");
	return src;
}

/** Where a picture in the open card comes from, as models/space.js: pictureSources names it. */
export function sourceOf(img, n) {
	const file = img.closest("[data-att]");
	if (file) return `file:${file.dataset.att}`;
	const slide = /^slide:(.+)$/.exec(img.dataset.pinKey || "");
	if (slide) return (n.attachments || []).some((a) => a.id === slide[1]) ? `file:${slide[1]}` : slide[1];
	const src = img.getAttribute("src") || "";
	// The page may write an address a little differently ("é" as "%C3%A9").
	return pictureSources(n).find((s) => s === src || (s.startsWith("https:") && URL.canParse(s) && new URL(s).href === img.src)) || src;
}

/**
 * The words to show under a picture of card `n`: the person's own caption, then
 * the words it came with (a page's caption, a description), then the AI's. "" when
 * there are none, or only a file's name.
 */
export function captionText(img, n) {
	const kept = captionOf(n, sourceOf(img, n));
	if (kept?.byHand) return kept.text;
	const under = img.closest("figure")?.querySelector("figcaption");
	return realWords(under?.textContent) || realWords(img.getAttribute("title")) || (img.dataset.captioned ? "" : realWords(img.alt)) || kept?.text || "";
}

/** Screen readers hear a picture's caption in the open card, never its file's name. */
export function describePicture(img, n) {
	const text = captionText(img, n);
	if (text === img.alt) return;
	if (!text && !img.alt) return;
	img.alt = text || "Picture";
	img.dataset.captioned = "true"; // its words are the caption's now, not its own
}

export const describePictures = (n) => readerPictures().forEach((img) => describePicture(img, n));

/** Show image `i` of the set at 100%; `dir` (-1 / 1) slides it in from that side. */
function showViewerImage(i, dir = 0) {
	viewerIndex = i;
	$("#viewer-picked").hidden = true;
	syncPinTools(viewerSet[i]);
	const img = viewerSet[i];
	// A book cover keeps its book shape (square spine, rounded fore-edge) here too.
	viewer.dataset.shape = img.parentElement?.dataset.shape || "";
	// A cover asks the site for its bigger copy, and falls back to the one shown.
	const big = viewer.dataset.shape ? largerCover(img.src) : img.src;
	viewerImg.onerror = big === img.src ? null : () => ((viewerImg.onerror = null), (viewerImg.src = img.src));
	viewerImg.src = big;
	viewerImg.alt = img.alt || "";
	// Its caption is shown, asked for and written over by controllers/reader/caption.js.
	viewer.dispatchEvent(new CustomEvent("sy-viewer-picture", { detail: { img } }));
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
	growFrom = img.getBoundingClientRect();
	viewer.hidden = false;
	showViewerImage(i);
	// Focus is kept in only while its card is the page: with panes, the one beside it can be at work.
	releaseFocus = trapFocus(viewer, { active: () => location.hash.startsWith("#/note/") });
	$("#viewer-close").focus({ preventScroll: true });
}

/** Which picture is open and how it is zoomed, to come back to; null when none is. */
export function viewerPlace() {
	if (viewer.hidden || !viewerSet.length) return null;
	return { src: viewerSet[viewerIndex].src, index: viewerIndex, ...view };
}

/** Opens the picture of `place` again as it was left, with no motion. */
export function reopenViewer(place) {
	const images = readerImages();
	const img = images[place.index]?.src === place.src ? images[place.index] : images.find((x) => x.src === place.src);
	if (!img) return;
	viewer.classList.add("viewer--still");
	openViewer(img);
	growFrom = null;
	Object.assign(view, { scale: place.scale, x: place.x, y: place.y });
	applyView();
}

export function closeViewer() {
	if (viewer.hidden) return;
	viewer.hidden = true;
	growFrom = null;
	releaseFocus?.();
	releaseFocus = null;
	viewer.classList.remove("viewer--pinning", "viewer--still");
	viewer.dispatchEvent(new CustomEvent("sy-viewer-closed")); // the color picker goes with it
	$("#viewer-picked").hidden = true;
	viewerImg.removeAttribute("src");
	viewerSet = [];
	if (viewerReturnFocus && viewerReturnFocus.isConnected) viewerReturnFocus.focus({ preventScroll: true });
	viewerReturnFocus = null;
}

/**
 * The viewer's pin tools, for a picture that can take pins (its frame in the
 * reader is a pin surface): "Pin a comment here", and the eye that shows or
 * hides the pins when this picture has some (controllers/reader/pins.js).
 */
export function syncPinTools(img) {
	const surface = img && img.closest && img.closest("[data-pin-target]");
	viewer.dataset.pinTarget = surface ? surface.dataset.pinTarget : "";
	viewer.classList.remove("viewer--pinning");
	const pin = $("#viewer-pin");
	pin.hidden = !surface;
	pin.setAttribute("aria-pressed", "false");
	const eye = $("#viewer-pins-eye");
	eye.hidden = !(surface && surface.querySelector(".pin"));
	const label = state.pinsHidden ? "Show the pins" : "Hide the pins";
	eye.setAttribute("aria-label", label);
	eye.title = label;
	eye.setAttribute("aria-pressed", String(!state.pinsHidden));
	swapUse(eye.querySelector("svg") || eye, state.pinsHidden ? "#i-eye" : "#i-eye-off");
}
