// Putting pins on pictures and PDF pages (views/reader/pins.js). A picture's
// pin is put down from the viewer a tap on it opens: "Pin a comment here",
// then a tap on the spot. A PDF page has the same button over it, shown on a
// long press (or while pointed at, on a computer). The pin's comment opens in
// the comments pane to write, like any comment
// (controllers/reader/comments.js); a tap on a pin brings its comment up
// there. Escape (or the button again) stops putting one down. The eye beside
// it hides or shows all the pins (hidden at first).
import { db } from "../../models/db.js";
import { currentReaderNote } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { closeViewer, syncPinTools, viewer, viewerImg, viewerIndex, viewerSet } from "../../views/image-viewer.js";
import { reader } from "../../views/reader/elements.js";
import { paintPins } from "../../views/reader/pins.js";
import { addPinComment, openComment } from "./comments.js";

const LONG_PRESS_MS = 500;
let placing = null; // the PDF page waiting for a tap

function startPlacing(surface) {
	stopPlacing();
	placing = surface;
	surface.classList.add("pin-placing");
	reader.classList.add("reader--placing-pin");
	toast("Tap the spot to pin a comment there");
}

function stopPlacing() {
	if (placing) placing.classList.remove("pin-placing");
	placing = null;
	reader.classList.remove("reader--placing-pin");
}

/** Hides or shows every pin in the reader, remembered on this device. */
function setPinsHidden(hidden) {
	state.pinsHidden = hidden;
	db.setSetting("pinsHidden", hidden);
	const n = currentReaderNote();
	if (n) paintPins(n);
	if (!viewer.hidden) syncPinTools(viewerSet[viewerIndex]);
	toast(hidden ? "Pins hidden" : "Pins shown");
}

/** A pin at (x, y) of `target`: the pins show, and its comment opens to write. */
function newPin(target, x, y) {
	if (state.pinsHidden) setPinsHidden(false);
	addPinComment(target, x, y);
}

/** A PDF page's buttons, shown on a long press there; any other tap puts them away. */
function showPageTools(page) {
	reader.querySelectorAll(".pdf-page--tools").forEach((p) => p !== page && p.classList.remove("pdf-page--tools"));
	page?.classList.add("pdf-page--tools");
}

function initViewerPins() {
	$("#viewer-pin").addEventListener("click", () => {
		const on = !viewer.classList.contains("viewer--pinning");
		viewer.classList.toggle("viewer--pinning", on);
		$("#viewer-pin").setAttribute("aria-pressed", String(on));
		if (on) toast("Tap the spot to pin a comment there");
	});
	$("#viewer-pins-eye").addEventListener("click", () => setPinsHidden(!state.pinsHidden));
	// The spot, as a share of the picture's width and height (it may be zoomed or moved).
	viewerImg.addEventListener("click", (e) => {
		if (!viewer.classList.contains("viewer--pinning")) return;
		e.stopPropagation();
		const target = viewer.dataset.pinTarget;
		const r = viewerImg.getBoundingClientRect();
		const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
		const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
		closeViewer();
		if (target) newPin(target, x, y);
	});
}

export function initReaderPins() {
	initViewerPins();
	// Caught on the way down, before a tap on a PDF's words starts a selection.
	reader.addEventListener(
		"click",
		(e) => {
			if (!e.target.closest(".pdf-page--tools")) showPageTools(null);
			const eye = e.target.closest(".pins-toggle");
			if (eye) {
				e.preventDefault();
				e.stopImmediatePropagation();
				setPinsHidden(!state.pinsHidden);
				return;
			}
			const add = e.target.closest(".pin-add");
			if (add) {
				e.preventDefault();
				e.stopImmediatePropagation();
				const surface = add.closest(".pdf-page")?.querySelector("[data-pin-target]");
				if (surface && surface === placing) stopPlacing();
				else if (surface) startPlacing(surface);
				return;
			}
			const dot = e.target.closest(".pin");
			if (dot) {
				e.preventDefault();
				e.stopImmediatePropagation();
				stopPlacing();
				openComment(dot.dataset.pin);
				return;
			}
			if (!placing) return;
			e.preventDefault();
			e.stopImmediatePropagation();
			const surface = e.target.closest("[data-pin-target]");
			if (!placing.isConnected || surface !== placing) {
				stopPlacing();
				return;
			}
			const r = surface.getBoundingClientRect();
			const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
			const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
			stopPlacing();
			newPin(surface.dataset.pinTarget, x, y);
		},
		true,
	);
	// A long press on a PDF page shows its buttons (a touch screen has no pointing at).
	let press = null;
	const cancel = () => {
		if (press) clearTimeout(press.timer);
		press = null;
	};
	reader.addEventListener("pointerdown", (e) => {
		const page = e.target.closest(".pdf-page");
		if (!page || e.target.closest(".pic-frame__tools, .pin")) return;
		cancel();
		press = { x: e.clientX, y: e.clientY, timer: setTimeout(() => showPageTools(page), LONG_PRESS_MS) };
	});
	reader.addEventListener("pointermove", (e) => {
		if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) cancel();
	});
	["pointerup", "pointercancel"].forEach((t) => reader.addEventListener(t, cancel));
	// Ahead of the reader's own Escape (which closes the card).
	window.addEventListener(
		"keydown",
		(e) => {
			if (e.key !== "Escape") return;
			if (placing) {
				e.stopImmediatePropagation();
				stopPlacing();
			} else if (viewer.classList.contains("viewer--pinning")) {
				e.stopImmediatePropagation();
				viewer.classList.remove("viewer--pinning");
				$("#viewer-pin").setAttribute("aria-pressed", "false");
			}
		},
		true,
	);
}
