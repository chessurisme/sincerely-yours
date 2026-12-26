// The side panel (views/side.js): on a phone, a drawer that the menu buttons
// open and a tap outside, a swipe (side-drag.js), Escape or a choice closes; on a computer, always
// there, and folded away (remembered on this device) by its own button.
// Search opens a pop-up with the cursor in it (controllers/palette.js, loaded on the first tap). And the pinned cards on Home
// (views/pins.js): a tap reads one, "See all" finds them all on Cards.
import { state } from "../models/state.js";
import { $ } from "../views/dom.js";
import { computer } from "../views/media-queries.js";
import { backRow, pinsRow, setSideFold } from "../views/pins.js";
import { drawSideCards } from "../views/side-cards.js";
import { drawerOpen, hideTabs, isDrawer, setDrawer, setFolded, side, sideBackdrop } from "../views/side.js";
import { initDropToIndex } from "./drop-to-index.js";
import { initPinOrder } from "./pin-order.js";
import { go } from "./route.js";
import { initSideDrag } from "./side-drag.js";
import { initSideResize } from "./side-resize.js";
import { searchHistory, showSearch } from "./search.js";

const FOLDED_KEY = "sy-side-folded";

function rememberFolded(folded) {
	try {
		if (folded) localStorage.setItem(FOLDED_KEY, "1");
		else localStorage.removeItem(FOLDED_KEY);
	} catch (_) {
		/* private mode: it unfolds again next time */
	}
}

/**
 * A phone's keyboard makes the window shorter (index.html: resizes-content).
 * Told by the height, not the focus: the back gesture shuts the keyboard and
 * leaves the cursor where it was.
 */
function watchKeyboard() {
	let wide = 0;
	let tall = 0;
	const measure = () => {
		if (innerWidth !== wide) [wide, tall] = [innerWidth, 0];
		tall = Math.max(tall, innerHeight);
		hideTabs(isDrawer() && innerHeight < tall * 0.75);
	};
	// The full height is read as the cursor goes in, before the keyboard is up.
	document.addEventListener("focusin", (e) => isDrawer() && e.target.matches("input, textarea, [contenteditable]") && measure());
	addEventListener("resize", () => isDrawer() && measure());
}

export function initSide() {
	initSideResize();
	watchKeyboard();
	try {
		setFolded(localStorage.getItem(FOLDED_KEY) === "1");
	} catch (_) {
		/* no storage: the panel starts open */
	}
	// Every button that opens the panel: Home's, the cards' bar, the canvas's, the tabs'.
	document.addEventListener("click", (e) => {
		if (!e.target.closest("[data-side-open]")) return;
		if (isDrawer()) {
			setDrawer(true);
			drawSideCards();
		}
		else {
			setFolded(false);
			drawSideCards();
			rememberFolded(false);
		}
	});
	$("#side-close").addEventListener("click", () => {
		if (isDrawer()) setDrawer(false);
		else {
			setFolded(true);
			rememberFolded(true);
		}
	});
	sideBackdrop.addEventListener("click", () => setDrawer(false));
	document.addEventListener("keydown", (e) => {
		if (e.key === "Escape" && drawerOpen()) {
			e.stopPropagation();
			setDrawer(false);
		}
	});
	// On a phone a choice closes the drawer, even one that changes nothing (the place you're on).
	side.addEventListener("click", (e) => {
		if (e.target.closest("button") && isDrawer() && !e.target.closest("#side-close, [data-card-more], [data-index-more], [data-side-fold]")) setDrawer(false);
	});
	// A pinned Index's "…", or a right-click on its row: the Index's own menu, loaded with the Index pages.
	const indexMenu = (button, at = null) => {
		const index = (state.indexes || []).find((x) => x.id === button.dataset.indexMore);
		if (index) import("./indexes.js").then((m) => m.indexMenu(index, at ? { at } : { anchor: button }));
	};
	side.addEventListener("click", (e) => {
		const button = e.target.closest("[data-index-more]");
		if (button) indexMenu(button);
	});
	side.addEventListener("contextmenu", (e) => {
		const button = e.target.closest("[data-index-row]")?.querySelector("[data-index-more]");
		if (!button) return;
		e.preventDefault();
		indexMenu(button, { x: e.clientX, y: e.clientY });
	});
	// The Pinned label folds its list away or opens it.
	side.addEventListener("click", (e) => {
		const fold = e.target.closest("[data-side-fold]");
		if (!fold) return;
		const list = document.getElementById(fold.getAttribute("aria-controls"));
		if (!list) return;
		const open = list.hidden;
		list.hidden = !open;
		fold.setAttribute("aria-expanded", String(open));
		setSideFold(fold.dataset.sideFold, open);
	});
	// Grown to the computer's layout with the drawer open: the panel is just there.
	computer.addEventListener("change", () => setDrawer(false));

	initSideDrag();
	// The pinned Indexes and cards: grabbed, they move up or down.
	initPinOrder();
	// Any card dragged onto an Index goes into it.
	initDropToIndex();

	const searchBtn = $("#side-search");
	// Fetched as the pointer arrives, so the pop-up is there by the tap.
	searchBtn.addEventListener("pointerenter", () => import("./palette.js"), { once: true });
	searchBtn.addEventListener("click", () => import("./palette.js").then((m) => m.openPalette()));
	// New note on the cards' bar (a phone) opens the editor, as the panel's does.
	$("#btn-new").addEventListener("click", () => $("#editor-open").click());

	// The pinned cards on Home, and the ones that came back today.
	for (const row of [pinsRow, backRow]) row.addEventListener("click", (e) => {
		const away = e.target.closest("[data-put-away]");
		if (away) return void import("./come-back.js").then((m) => m.putAway(away.dataset.putAway));
		if (e.target.closest("[data-pins-all]")) {
			go("cards");
			showSearch("is:pinned");
			searchHistory("is:pinned");
			return;
		}
		const pin = e.target.closest(".home-pin[data-id]");
		if (pin) go(`note/${pin.dataset.id}`);
	});
	for (const row of [pinsRow, backRow]) row.addEventListener("keydown", (e) => {
		const pin = e.target.closest(".home-pin[data-id]");
		if (pin && (e.key === "Enter" || e.key === " ")) {
			e.preventDefault();
			go(`note/${pin.dataset.id}`);
		}
	});
}
