// The line at the side panel's right edge, on a computer: it drags, the arrow
// keys move it, and a double-click or Home brings back the usual width. Kept on
// this device. Only the panel follows a drag: every step of the page's own
// width would lay the cards out again.
import { $ } from "../views/dom.js";
import { fitSide, previewSideWidth, setSideWidth, SIDE_WIDTH, sideWidth } from "../views/side.js";
import { markNarrow } from "../views/strip.js";

const WIDTH_KEY = "sy-side-width";
const STEP = 16;

function resize(px) {
	const width = setSideWidth(px);
	markNarrow();
	try {
		if (width === SIDE_WIDTH) localStorage.removeItem(WIDTH_KEY);
		else localStorage.setItem(WIDTH_KEY, String(width));
	} catch (_) {
		/* private mode: the usual width next time */
	}
}

export function initSideResize() {
	try {
		setSideWidth(Number(localStorage.getItem(WIDTH_KEY)) || SIDE_WIDTH);
	} catch (_) {
		/* no storage: the usual width */
	}
	addEventListener("resize", () => {
		fitSide();
		markNarrow();
	});

	const root = document.documentElement;
	const line = $("#side-gap");
	line.addEventListener("pointerdown", (e) => {
		if (e.button !== 0) return;
		e.preventDefault();
		const from = e.clientX;
		const before = sideWidth();
		let px = before;
		line.setPointerCapture(e.pointerId);
		line.classList.add("pane-gap--dragging");
		root.classList.add("panes-resizing");
		const move = (ev) => previewSideWidth((px = before + ev.clientX - from));
		const end = (ev) => {
			line.removeEventListener("pointermove", move);
			line.removeEventListener("pointerup", end);
			line.removeEventListener("pointercancel", end);
			line.classList.remove("pane-gap--dragging");
			root.classList.remove("panes-resizing");
			previewSideWidth(null);
			if (ev.type === "pointerup" && px !== before) resize(px);
		};
		line.addEventListener("pointermove", move);
		line.addEventListener("pointerup", end);
		line.addEventListener("pointercancel", end);
	});
	line.addEventListener("dblclick", () => resize(SIDE_WIDTH));
	line.addEventListener("keydown", (e) => {
		if (e.key === "ArrowLeft") resize(sideWidth() - STEP);
		else if (e.key === "ArrowRight") resize(sideWidth() + STEP);
		else if (e.key === "Home") resize(SIDE_WIDTH);
		else return;
		e.preventDefault();
	});
}
