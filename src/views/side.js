// The side panel (index.html #side): which place is lit, and the drawer on a
// phone opening and closing. controllers/side.js wires it; views/pins.js
// fills its list of pinned cards.
import { $, $$ } from "./dom.js";

export const side = $("#side");
export const sideBackdrop = $("#side-backdrop");
const root = document.documentElement;
const app = $("#app");

// The page behind an open drawer: how far it shrinks, and its corners, round by the first third of the way.
const STEP_BACK = 0.07;
const CORNER = 24;

/** Whether a phone's drawer is open. */
export const drawerOpen = () => root.classList.contains("side-open");

/** Opens or closes the drawer (a phone). Focus goes in with it and back out after. */
let returnFocus = null;
export function setDrawer(open) {
	if (drawerOpen() === open) return;
	if (open) {
		root.classList.add("side-moving");
		// The page's box is made at full size first, or it would have nothing to shrink from.
		void getComputedStyle(app).scale;
	}
	root.classList.toggle("side-open", open);
	// Waits for the motion itself, never a timer: on a slow phone a timer ends first, and the page blinks out.
	if (!open) Promise.allSettled(app.getAnimations().map((a) => a.finished)).then(() => drawerOpen() || root.classList.remove("side-moving"));
	if (open) {
		returnFocus = document.activeElement;
		side.querySelector("[aria-current='page']")?.focus({ preventScroll: true }) || side.querySelector(".side__item")?.focus({ preventScroll: true });
	} else if (returnFocus?.isConnected && side.contains(document.activeElement)) {
		returnFocus.focus({ preventScroll: true });
		returnFocus = null;
	}
}

/** Holds the open drawer part way under a finger: `p` is 1 open, 0 shut; null lets go, and CSS eases it home. */
export function placeDrawer(p) {
	const held = p !== null;
	root.classList.toggle("side-dragging", held);
	side.style.translate = held ? `${(p - 1) * 100}% 0` : "";
	sideBackdrop.style.opacity = held ? p : "";
	app.style.scale = held ? 1 - STEP_BACK * p : "";
	app.style.borderRadius = held ? `${CORNER * Math.min(1, p / 0.3)}px` : "";
}

/** Folds the panel away on a computer, or brings it back. */
export function setFolded(folded) {
	root.classList.toggle("side-folded", folded);
}

/** Whether the panel is the drawer kind now (a phone or a narrow window). */
export const isDrawer = () => !matchMedia("(min-width: 1024px)").matches;

/** Lights the place `path` is in: its row, or a pinned card's or Index's name. */
export function markSide(path) {
	const place = path.startsWith("canvas") ? "canvas" : path.startsWith("index") ? "index" : path;
	for (const el of $$("[data-side-path]", side)) {
		if (el.dataset.sidePath === place || el.dataset.sidePath === path) el.setAttribute("aria-current", "page");
		else el.removeAttribute("aria-current");
	}
}
