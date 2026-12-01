// The side panel (views/side.js): on a phone, a drawer that the menu buttons
// open and a tap outside, Escape or a choice closes; on a computer, always
// there, and folded away (remembered on this device) by its own button.
// Search opens Cards ready to type. And the pinned cards on Home
// (views/pins.js): a tap reads one, "See all" finds them all on Cards.
import { $ } from "../views/dom.js";
import { pinsRow } from "../views/pins.js";
import { drawSideCards } from "../views/side-cards.js";
import { drawerOpen, isDrawer, setDrawer, setFolded, side, sideBackdrop } from "../views/side.js";
import { go, openCardsSearch } from "./router.js";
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

export function initSide() {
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
		if (e.target.closest("button") && isDrawer() && !e.target.closest("#side-close, [data-card-more]")) setDrawer(false);
	});
	// Grown past a phone's width with the drawer open: the panel is just there.
	matchMedia("(min-width: 1024px)").addEventListener("change", () => setDrawer(false));

	$("#side-search").addEventListener("click", openCardsSearch);
	// New note on the cards' bar (a phone) opens the editor, as the panel's does.
	$("#btn-new").addEventListener("click", () => $("#editor-open").click());

	// The pinned cards on Home.
	pinsRow.addEventListener("click", (e) => {
		if (e.target.closest("[data-pins-all]")) {
			go("cards");
			showSearch("is:pinned");
			searchHistory("is:pinned");
			return;
		}
		const pin = e.target.closest(".home-pin");
		if (pin) go(`note/${pin.dataset.id}`);
	});
	pinsRow.addEventListener("keydown", (e) => {
		const pin = e.target.closest(".home-pin");
		if (pin && (e.key === "Enter" || e.key === " ")) {
			e.preventDefault();
			go(`note/${pin.dataset.id}`);
		}
	});
}
