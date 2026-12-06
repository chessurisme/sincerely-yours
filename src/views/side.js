// The side panel (index.html #side): which place is lit, and the drawer on a
// phone opening and closing. controllers/side.js wires it; views/pins.js
// fills its list of pinned cards.
import { $, $$ } from "./dom.js";

export const side = $("#side");
export const sideBackdrop = $("#side-backdrop");
const root = document.documentElement;

/** Whether a phone's drawer is open. */
export const drawerOpen = () => root.classList.contains("side-open");

/** Opens or closes the drawer (a phone). Focus goes in with it and back out after. */
let returnFocus = null;
export function setDrawer(open) {
	if (drawerOpen() === open) return;
	root.classList.toggle("side-open", open);
	sideBackdrop.hidden = !open;
	if (open) {
		returnFocus = document.activeElement;
		side.querySelector("[aria-current='page']")?.focus({ preventScroll: true }) || side.querySelector(".side__item")?.focus({ preventScroll: true });
	} else if (returnFocus?.isConnected && side.contains(document.activeElement)) {
		returnFocus.focus({ preventScroll: true });
		returnFocus = null;
	}
}

/** Folds the panel away on a computer, or brings it back. */
export function setFolded(folded) {
	root.classList.toggle("side-folded", folded);
}

/** Whether the panel is the drawer kind now (a phone or a narrow window). */
export const isDrawer = () => !matchMedia("(min-width: 1024px)").matches;

/** Lights the place `path` is in: its row, or a pinned card's or box's name. */
export function markSide(path) {
	const place = path.startsWith("shelf") ? "shelf" : path.startsWith("canvas") ? "canvas" : path.startsWith("index") ? "index" : path;
	for (const el of $$("[data-side-path]", side)) {
		if (el.dataset.sidePath === place || el.dataset.sidePath === path) el.setAttribute("aria-current", "page");
		else el.removeAttribute("aria-current");
	}
}
