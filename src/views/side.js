// The side panel (index.html #side): which place is lit, and the drawer on a
// phone opening and closing. controllers/side.js wires it; views/pins.js
// fills its list of pinned cards.
import { $, $$ } from "./dom.js";
import { computer } from "./media-queries.js";

export const side = $("#side");
export const sideBackdrop = $("#side-backdrop");
const root = document.documentElement;
const app = $("#app");
const tabbar = $("#tabbar");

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
		// The card you're on, or New Card: the places are the tabs at the foot, not in the drawer.
		(side.querySelector(".side__link[aria-current='page']") || side.querySelector(".side__item")).focus({ preventScroll: true });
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

// The panel's width on a computer.
export const SIDE_WIDTH = 260;
export const SIDE_MIN = 200;
const SIDE_MAX = 480;
let wanted = SIDE_WIDTH;
let width = SIDE_WIDTH;
const line = $("#side-gap");

/** The widest the panel can be in this window: the page keeps at least 60% of it. */
export const sideMax = () => Math.min(SIDE_MAX, Math.round(innerWidth * 0.4));
export const sideWidth = () => width;
const inside = (px) => Math.round(Math.max(SIDE_MIN, Math.min(px, sideMax())));

/** Sets the panel's width on a computer, and gives back the width it took. */
export function setSideWidth(px) {
	wanted = Math.round(Math.max(SIDE_MIN, Math.min(px, SIDE_MAX)));
	fitSide();
	return width;
}

/** Fits the width asked for to this window: a smaller window narrows the panel, a bigger one gives it back. */
export function fitSide() {
	// Not on a phone: reading innerWidth there lays the page out first.
	if (isDrawer()) return;
	width = inside(wanted);
	root.style.setProperty("--side-width", `${width}px`);
	line.setAttribute("aria-valuenow", String(width));
	line.setAttribute("aria-valuemin", String(SIDE_MIN));
	line.setAttribute("aria-valuemax", String(sideMax()));
}

/** While its line is dragged only the panel follows; the page waits for the end. null lets go. */
export function previewSideWidth(px) {
	if (px === null) side.style.removeProperty("--side-live");
	else side.style.setProperty("--side-live", `${inside(px)}px`);
}

/** Whether the panel is the drawer kind now (a phone or a narrow window). */
export const isDrawer = () => !computer.matches;

/** Takes a phone's tabs away while its keyboard is up: they would ride on top of it. */
export function hideTabs(away) {
	tabbar.classList.toggle("tabbar--away", away);
}

/** Lights the place `path` is in: its row, or a pinned card's or Index's name. */
export function markSide(path) {
	const place = path.startsWith("canvas") ? "canvas" : path.startsWith("index") ? "index" : path;
	for (const el of $$("[data-side-path]", side)) {
		if (el.dataset.sidePath === place || el.dataset.sidePath === path) el.setAttribute("aria-current", "page");
		else el.removeAttribute("aria-current");
	}
	// A phone's tabs. A card or the Notepad covers them; what they lit stays for when it closes.
	const tabs = $$("[data-tab-place]", tabbar);
	const covered = path === "editor" || path.startsWith("note/");
	tabbar.inert = !tabs.some((el) => el.dataset.tabPlace === place);
	if (covered) return;
	// Over an Index's page, which is a page over the view; under every other page.
	tabbar.classList.toggle("tabbar--over", place === "index" || place === "orbit");
	for (const el of tabs) {
		if (el.dataset.tabPlace === place) el.setAttribute("aria-current", "page");
		else el.removeAttribute("aria-current");
	}
}
