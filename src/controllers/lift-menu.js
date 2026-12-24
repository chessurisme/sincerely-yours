// Long press on a card (on the thread, or pinned on Home). On a phone its menu
// comes up as the sheet from the bottom, like every other menu there
// (views/components/menu-sheet.js). On a larger touch screen the card lifts,
// and under it the same menu as the side panel's "…" (card-actions.js:
// cardMenuItems), in groups with lines between them. Share and More open in
// place, with a way back. A right-click with a mouse skips the lift and opens
// the small menu at the pointer (controllers/card-menu.js: openCardMenu).
import { hasCover, imageNote, isVideo } from "../models/note.js";
import { state } from "../models/state.js";
import { cardHTML, fillCard } from "../views/cards/card.js";
import { thread } from "../views/elements.js";
import { backRow, pinsRow } from "../views/pins.js";
import { lift, liftCard, liftMenu } from "../views/lift-menu.js";
import { spaceOpen } from "./same-space.js";
import { cardMenuItems, runCardAction } from "./card-actions.js";
import { openCardMenu } from "./card-menu.js";
import { phone } from "../views/media-queries.js";
import { exitMs, reduceMotion, settleVertically, stagger } from "../utils/motion.js";
import { haptic } from "../utils/haptics.js";

let pressTimer = 0;
let pressStart = null;
// How the last press began: a finger lifts the card, a mouse's right-click opens the small menu.
let lastPointer = "mouse";
let liftedNote = null;
let selectedLiftCard = null;
let liftFocusTimer = 0;
// The original card's position and size for the vertical lift.
let liftFrom = null;

export function cancelPress() {
	clearTimeout(pressTimer);
	pressTimer = 0;
	if (pressStart) {
		pressStart.el.classList.remove("card--pressing");
		pressStart = null;
	}
}

export function openLift(note, card = null) {
	clearTimeout(liftClosing);
	clearTimeout(liftFocusTimer);
	if (selectedLiftCard && selectedLiftCard !== card) {
		selectedLiftCard.classList.remove("card--selected");
	}
	const targetCard = card || (pressStart && pressStart.el);
	if (targetCard) {
		targetCard.classList.add("card--selected");
		selectedLiftCard = targetCard;
	}
	if (pressStart) {
		pressStart = null;
	}
	lift.classList.remove("is-closing");
	liftedNote = note;
	liftItems = cardMenuItems(note);
	drawMenu(liftItems);
	liftCard.innerHTML = cardHTML(note).replace(/^<article[^>]*>|<\/article>$/g, "");
	fillCard(liftCard, note);
	liftCard.classList.remove("card--clipped");
	lift.hidden = false;
	lift.querySelector(".lift__stage").scrollTop = 0;
	// The card rises vertically and the menu's actions settle in underneath it.
	liftFrom = targetCard && targetCard.isConnected ? targetCard.getBoundingClientRect() : null;
	liftCard.classList.toggle("card--flying", !!settleVertically(liftCard, liftFrom, { duration: 450 }));
	requestAnimationFrame(() => {
		// A cover card is a picture with its title on it: no fade over its foot.
		if (!imageNote(note) && !isVideo(note) && !hasCover(note) && liftCard.scrollHeight > liftCard.clientHeight + 2) liftCard.classList.add("card--clipped");
		// Let the overlay settle before focusing the first action; focusing during the
		// long-press transition can make mobile browsers jump the underlying thread.
		liftFocusTimer = setTimeout(() => {
			if (!lift.hidden) liftMenu.querySelector("li:not([hidden]) button").focus({ preventScroll: true });
		}, 400);
	});
}

let liftItems = [];

/** One row of the lift's menu: its words, and its icon at the end. */
function rowEl(item) {
	const li = document.createElement("li");
	const b = document.createElement("button");
	b.type = "button";
	b.className = `menu__item${item.danger ? " menu__item--danger" : ""}`;
	b.setAttribute("role", "menuitem");
	const name = document.createElement("span");
	name.className = "menu__label";
	name.textContent = item.label;
	let icon = item.icon;
	if (item.id === "space") {
		// Same Space looks faded until there are 50 cards (a tap says how many to go).
		b.classList.add("menu__item--space");
		b.classList.toggle("menu__item--locked", !spaceOpen());
		name.classList.add("menu__space-label");
	}
	if (item.sub) {
		b.dataset.sub = item.id;
		b.setAttribute("aria-haspopup", "menu");
		icon = "chevron-right";
	} else if (item.back) {
		b.dataset.back = "";
		b.classList.add("menu__item--back");
	} else b.dataset.action = item.id;
	if (item.back) b.insertAdjacentHTML("beforeend", '<svg class="icon icon--16" aria-hidden="true"><use href="#i-chevron-left" /></svg>');
	b.append(name);
	if (item.value) {
		const v = document.createElement("span");
		v.className = "menu__value";
		v.textContent = item.value;
		b.append(v);
	}
	if (icon) b.insertAdjacentHTML("beforeend", `<svg class="icon icon--16 menu__icon${item.id === "space" ? " menu__space-icon" : ""}" aria-hidden="true"><use href="#i-${icon}" /></svg>`);
	li.append(b);
	return li;
}

/** Draws the menu's rows; a line goes between groups. */
function drawMenu(items) {
	liftMenu.replaceChildren(
		...items.map((item) => {
			if (item !== "-") return rowEl(item);
			const sep = document.createElement("li");
			sep.className = "menu__sep";
			sep.setAttribute("role", "separator");
			return sep;
		}),
	);
	stagger(liftMenu);
}

/** Share or More opens in place: its rows, with a way back at the top. */
function openSub(id) {
	const item = liftItems.find((i) => i !== "-" && i.id === id);
	if (!item) return;
	drawMenu([{ back: true, label: item.label }, "-", ...item.sub.map((s) => (s === "-" ? s : { ...s, icon: s.icon || item.icon }))]);
	liftMenu.querySelector("button")?.focus({ preventScroll: true });
}

let liftClosing = 0;
function clearSelectedLiftCard() {
	for (const card of document.querySelectorAll(".card--selected, .card--pressing")) {
		card.classList.remove("card--selected", "card--pressing");
	}
	selectedLiftCard = null;
	if (pressStart) {
		pressStart = null;
	}
}
function closeLift() {
	if (lift.hidden || lift.classList.contains("is-closing")) return;
	clearTimeout(liftFocusTimer);
	liftedNote = null;
	clearSelectedLiftCard();
	clearTimeout(liftClosing);
	// The menu shrinks and the card settles vertically as the overlay fades.
	const home = liftFrom;
	liftFrom = null;
	if (reduceMotion.matches) {
		lift.classList.remove("is-closing");
		lift.hidden = true;
		return;
	}
	lift.classList.add("is-closing");
	if (home) {
		const now = liftCard.getBoundingClientRect();
		const dy = home.top - now.top;
		liftCard.animate([{ transform: "none", opacity: 1 }, { transform: `translateY(${dy}px) scale(${home.width / now.width || 1})`, opacity: 0 }], {
			duration: exitMs(450),
			easing: "cubic-bezier(0.645, 0.045, 0.355, 1)",
			fill: "forwards",
		});
	}
	liftClosing = setTimeout(() => {
		lift.classList.remove("is-closing");
		lift.hidden = true;
		liftCard.getAnimations().forEach((a) => a.cancel());
	}, exitMs(450));
}

/** The card's menu at a spot; the card stays lit while it is open. */
function openAt(note, card, x, y) {
	card.classList.add("card--selected");
	openCardMenu(note, { at: { x, y } }, { onClose: () => card.classList.remove("card--selected") });
}

/** A finger held on a card: the sheet on a phone, the lift on a larger touch screen. */
function held(note, card, x, y) {
	if (!phone.matches) return openLift(note, card);
	swallowLift();
	openAt(note, card, x, y);
}

/** The click some phones send when the held finger lifts would close the sheet, or open the card. */
function swallowLift() {
	const stop = (e) => {
		e.preventDefault();
		e.stopPropagation();
	};
	const lifted = () => {
		for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, lifted, true);
		setTimeout(() => window.removeEventListener("click", stop, true), 300);
	};
	window.addEventListener("click", stop, true);
	for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, lifted, true);
}

/** Long press and right-click on the cards inside `root`, which scrolls in `scroller`. */
function wirePress(root, scroller) {
	root.addEventListener("pointerdown", (e) => {
		// A pinned card on Home is one link, its face inert: the press finds the card in it.
		const card = e.target.closest(".card") || e.target.closest(".home-pin")?.querySelector(".card");
		lastPointer = e.pointerType || "mouse";
		if (!card || e.button !== 0) return;
		if (e.target.closest('.card__body input[type="checkbox"], .card__body a[href]')) return;
		cancelPress();
		pressStart = { el: card, x: e.clientX, y: e.clientY };
		card.classList.add("card--pressing");
		pressTimer = setTimeout(() => {
			const note = state.notes.find((n) => n.id === card.dataset.id);
			if (note) {
				haptic("press");
				held(note, card, e.clientX, e.clientY);
			}
			cancelPress();
		}, 450);
	});
	root.addEventListener("pointermove", (e) => {
		if (pressStart && Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 8) cancelPress();
	});
	["pointerup", "pointercancel", "pointerleave"].forEach((t) => root.addEventListener(t, cancelPress));
	scroller.addEventListener("scroll", cancelPress, { passive: true });
	// A right-click anywhere on a card (its pictures too) or the name under it opens the menu.
	root.addEventListener("contextmenu", (e) => {
		const tile = e.target.closest(".tile");
		const card = e.target.closest(".card") || (tile && tile.querySelector(".card"));
		if (!card) return;
		e.preventDefault();
		const note = state.notes.find((n) => n.id === card.dataset.id);
		if (!note) return;
		// A finger's long press is the timer above, or here when the browser says
		// so first; a mouse gets the small menu at the pointer.
		if (lastPointer === "touch" || lastPointer === "pen") {
			// No press waiting: the timer has opened the menu already.
			if (!pressStart) return;
			cancelPress();
			held(note, card, e.clientX, e.clientY);
			return;
		}
		cancelPress();
		openAt(note, card, e.clientX, e.clientY);
	});
}

export function initLiftMenu() {
	wirePress(thread, thread);
	wirePress(pinsRow, pinsRow);
	wirePress(backRow, backRow);

	lift.addEventListener("pointerdown", (e) => {
		if (e.target.closest("[data-lift-close]")) closeLift();
	});
	// The stage scrolls when the card and menu are taller than the screen, so it
	// takes the touches: a tap on its empty part (not a swipe) closes it too.
	lift.addEventListener("click", (e) => {
		if (e.target.hasAttribute("data-lift-close") || e.target.classList.contains("lift__stage")) closeLift();
	});
	document.addEventListener("keydown", (e) => {
		if (e.key === "Escape" && !lift.hidden) closeLift();
	});

	liftMenu.addEventListener("click", (e) => {
		if (e.target.closest("[data-sub]")) return openSub(e.target.closest("[data-sub]").dataset.sub);
		if (e.target.closest("[data-back]")) {
			drawMenu(liftItems);
			liftMenu.querySelector("button")?.focus({ preventScroll: true });
			return;
		}
		const btn = e.target.closest("[data-action]");
		if (!btn || !liftedNote) return;
		const note = liftedNote;
		closeLift();
		runCardAction(btn.dataset.action, note);
	});
}
