// Long press on a card (on the thread, or in a box on the shelf): it lifts,
// and a menu offers play (for music), edit, cover, add to box, date, copy,
// share and delete.
import { isSocialPost } from "../models/social.js";
import { refreshCard } from "./link-cards.js";
import { startSelecting } from "./select-cards.js";
import { BOARD_SIZE, togglePin } from "../models/board.js";
import { copyItem } from "../models/copied.js";
import { saveNoteChange } from "../models/note-commands.js";
import { nowPlaying } from "../models/now-playing.js";
import { isPlayable } from "../views/reader/music.js";
import { hasCover, imageNote, isCanvas, isReadOnly, isVideo, isWebArticle, noteText } from "../models/note.js";
import { state } from "../models/state.js";
import { dayKey } from "../utils/dates.js";
import { cardHTML, fillCard } from "../views/cards/card.js";
import { openDatePicker } from "../views/components/datepicker.js";
import { toast } from "../views/components/sheet.js";
import { thread } from "../views/elements.js";
import { boxCards, boxPage } from "../views/shelf.js";
import { pinsRow } from "../views/pins.js";
import { lift, liftCard, liftMenu } from "../views/lift-menu.js";
import { renderThread } from "../views/thread/thread.js";
import { openEditor } from "./composer/composer.js";
import { chooseDownload } from "./downloads.js";
import { chooseCover } from "./cover.js";
import { confirmDeleteNote, shareNote } from "./note-actions.js";
import { chooseBoxes } from "./shelf.js";
import { openSameSpace, spaceOpen } from "./same-space.js";
import { markDirty } from "./sync.js";
import { go } from "./router.js";
import { arcFrom, exitMs, reduceMotion, stagger } from "../utils/motion.js";

let pressTimer = 0;
let pressStart = null;
let liftedNote = null;
let selectedLiftCard = null;
let liftFocusTimer = 0;
// Where the lifted card came from, so it can glide there and back.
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
	// Music that plays here: Play (or Stop, while it's playing) in the player in the corner.
	const playing = nowPlaying.id === note.id;
	liftMenu.querySelector('[data-action="play"]').parentElement.hidden = !isPlayable(note);
	liftMenu.querySelector("[data-play-label]").textContent = playing ? "Stop" : "Play";
	liftMenu.querySelector("[data-play-icon]").setAttribute("href", playing ? "#i-stop" : "#i-play");
	liftMenu.querySelector('[data-action="edit"]').parentElement.hidden = isReadOnly(note) && !isCanvas(note);
	liftMenu.querySelector('[data-action="cover"]').parentElement.hidden = !isWebArticle(note);
	// A card made from a link can read it again (prices, a page that changed).
	// A social post was read on its site by the extension: the app can't read it again.
	liftMenu.querySelector('[data-action="refresh"]').parentElement.hidden = !(note.article && (note.article.link || note.article.url)) || isSocialPost(note);
	liftMenu.querySelector("[data-pin-label]").textContent = note.pinnedAt ? "Unpin from Home" : "Pin to Home";
	// Same Space looks faded until there are 50 cards (a tap says how many to go).
	liftMenu.querySelector('[data-action="space"]').classList.toggle("menu__item--locked", !spaceOpen());
	liftCard.innerHTML = cardHTML(note).replace(/^<article[^>]*>|<\/article>$/g, "");
	fillCard(liftCard, note);
	liftCard.classList.remove("card--clipped");
	lift.hidden = false;
	lift.querySelector(".lift__stage").scrollTop = 0;
	// The card rises out of its own place on an arc (one card, moved, not a
	// copy faded in), and the menu's actions settle in under it, 30ms apart.
	liftFrom = targetCard && targetCard.isConnected ? targetCard.getBoundingClientRect() : null;
	liftCard.classList.toggle("card--flying", !!(liftFrom && arcFrom(liftCard, liftFrom, { duration: 450 })));
	stagger(liftMenu);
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
	// Out the way it came, 20% quicker: the menu shrinks back toward the
	// card, the card glides home, and what's underneath is usable at once.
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
		const dx = home.left - now.left;
		const dy = home.top - now.top;
		liftCard.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(${home.width / now.width || 1})`, opacity: 0 }], {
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

/** Long press and right-click on the cards inside `root`, which scrolls in `scroller`. */
function wirePress(root, scroller) {
	root.addEventListener("pointerdown", (e) => {
		// A pinned card on Home is one link, its face inert: the press finds the card in it.
		const card = e.target.closest(".card") || e.target.closest(".home-pin")?.querySelector(".card");
		if (!card || e.button !== 0) return;
		if (e.target.closest('.card__body input[type="checkbox"], .card__body a[href]')) return;
		cancelPress();
		pressStart = { el: card, x: e.clientX, y: e.clientY };
		card.classList.add("card--pressing");
		pressTimer = setTimeout(() => {
			const note = state.notes.find((n) => n.id === card.dataset.id);
			if (note) {
				if (navigator.vibrate) navigator.vibrate(12);
				openLift(note, card);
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
		if (note) openLift(note, card);
	});
}

export function initLiftMenu() {
	wirePress(thread, thread);
	wirePress(boxCards, boxPage);
	wirePress(pinsRow, pinsRow);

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

	liftMenu.addEventListener("click", async (e) => {
		const btn = e.target.closest("[data-action]");
		if (!btn || !liftedNote) return;
		const note = liftedNote;
		const action = btn.dataset.action;
		closeLift();
		// The player (controllers/music-player.js) hears this as the reader's disc does.
		if (action === "play") document.dispatchEvent(new CustomEvent("music:toggle", { detail: { id: note.id } }));
		if (action === "edit" && isCanvas(note)) go(`canvas/${note.id}`);
		else if (action === "edit" && !isReadOnly(note)) openEditor(note);
		if (action === "cover" && isWebArticle(note)) chooseCover(note);
		if (action === "box") chooseBoxes(note);
		if (action === "space") openSameSpace(note);
		if (action === "refresh") refreshCard(note.id);
		if (action === "select") startSelecting(note.id);
		if (action === "download") chooseDownload(note);
		if (action === "pin") {
			const result = await togglePin(note);
			if (result === "full") toast(`Home holds ${BOARD_SIZE} pinned cards. Unpin one first`);
			else {
				renderThread({ keepScroll: true });
				markDirty({ now: true });
				toast(result === "pinned" ? "Pinned to Home" : "Taken off Home");
			}
		}
		if (action === "date") {
			openDatePicker({
				date: new Date(note.createdAt),
				onSave: async (when) => {
					let updated = { ...note, createdAt: when.toISOString(), dayKey: dayKey(when), updatedAt: new Date().toISOString() };
					delete updated.editedAt;
					updated = await saveNoteChange(updated, { base: note });
					state.notes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
					renderThread();
					markDirty({ now: true });
					toast("Date updated");
				},
			});
		}
		if (action === "copy") {
			// The words go to the clipboard, and the card itself waits to be
			// pasted on a canvas (a right-click or long press on an empty spot).
			const text = noteText(note);
			copyItem("card", note.id, text);
			try {
				await navigator.clipboard.writeText(text);
				toast("Copied");
			} catch (_) {
				toast("Copied to paste on a canvas");
			}
		}
		if (action === "share") shareNote(note);
		if (action === "delete") confirmDeleteNote(note);
	});
}
