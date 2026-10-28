// Putting pins on pictures and PDF pages (views/reader/pins.js): "Pin a
// comment here", then a tap on the spot. The pin's comment opens in the
// comments pane to write, like any comment (controllers/reader/comments.js);
// a tap on a pin brings its comment up there. Escape (or the button again)
// stops putting one down. The eye beside it hides or shows all the pins.
import { db } from "../../models/db.js";
import { currentReaderNote } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { toast } from "../../views/components/sheet.js";
import { reader } from "../../views/reader/elements.js";
import { paintPins } from "../../views/reader/pins.js";
import { addPinComment, openComment } from "./comments.js";

let placing = null; // the picture or page waiting for a tap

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
	toast(hidden ? "Pins hidden" : "Pins shown");
}

export function initReaderPins() {
	// Caught on the way down, before a tap on a picture opens the viewer or a
	// tap on a PDF's words starts a selection.
	reader.addEventListener(
		"click",
		(e) => {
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
				const surface = add.closest(".pic-frame, .pdf-page")?.querySelector("[data-pin-target]");
				// Putting a pin down shows the pins again.
				if (state.pinsHidden) setPinsHidden(false);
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
			addPinComment(surface.dataset.pinTarget, x, y);
		},
		true,
	);
	// Ahead of the reader's own Escape (which closes the card).
	window.addEventListener(
		"keydown",
		(e) => {
			if (e.key === "Escape" && placing) {
				e.stopImmediatePropagation();
				stopPlacing();
			}
		},
		true,
	);
}
