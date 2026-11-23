// The home thread: taps, keys and checkboxes on cards, and scrolling. A box
// on the shelf shows the same cards and takes the same taps.
import { db } from "../models/db.js";
import { saveNoteChange } from "../models/note-commands.js";
import { toast } from "../views/components/sheet.js";
import { state } from "../models/state.js";
import { setCheckboxInMarkdown, sortChecklistMarkdown } from "../utils/markdown.js";
import { fillCard } from "../views/cards/card.js";
import { showLinkConfirm } from "../views/dialogs.js";
import { app, thread, threadInner } from "../views/elements.js";
import { lift } from "../views/lift-menu.js";
import { boxCards } from "../views/shelf.js";
import { reduceMotion } from "../views/media-queries.js";
import { cardResize, markOverflow, scheduleLayout } from "../views/thread/masonry.js";
import { boardEl, sizeBoard } from "../views/thread/board.js";
import { attachmentClick } from "./attachments.js";
import { openLift } from "./lift-menu.js";
import { go } from "./router.js";
import { markDirty } from "./sync.js";
import { EASE_IN_OUT, EASE_OUT, exitMs, swapUse } from "../utils/motion.js";
import { syncDoor } from "../views/door.js";
import { openedTheme, setOpenedTheme } from "../views/thread/themes.js";
import { allTiles } from "../views/thread/virtual.js";
import { searchHistory, showSearch } from "./search.js";
import { makeBoxFrom } from "./shelf.js";

const toTop = document.getElementById("to-top");

// Scrolling into older entries tucks the top bar and the editor away (mymind's floating header);
// scrolling back toward the newest brings them back.
let lastTop = 0;
let scrollTick = false;

export function initThread() {
	document.addEventListener("sy-lost-star", (event) => db.setSetting("lostStarToday", event.detail).catch(() => {}));
	cardResize.observe(threadInner);
	window.addEventListener("resize", markOverflow);
	thread.addEventListener(
		"scroll",
		() => {
			if (scrollTick) return;
			scrollTick = true;
			requestAnimationFrame(() => {
				scrollTick = false;
				// Both read before anything changes: read after, each made the browser
				// work the whole page out again.
				const top = thread.scrollTop;
				const height = thread.clientHeight;
				const delta = top - lastTop;
				// At the very top, the doorway; below it, the bar (views/door.js).
				syncDoor({ top });
				if (top < 24 || delta < -6) app.classList.remove("app--scrolled");
				else if (delta > 6 && top > 60) app.classList.add("app--scrolled");
				lastTop = top;
				// Far enough down (two screens), the button back to the top shows.
				toTop.hidden = top < height * 2;
			});
		},
		{ passive: true },
	);
	// The cork board's hide / show, remembered on this device. The board is
	// swapped for its other form and eases from the old height to the new
	// one, so the cards under it glide up or down with it.
	threadInner.addEventListener("click", (e) => {
		const old = e.target.closest("[data-board-toggle]") && threadInner.querySelector(".board");
		if (!old) return;
		state.boardHidden = !state.boardHidden;
		db.setSetting("boardHidden", state.boardHidden);
		const from = old.offsetHeight;
		const next = boardEl();
		old.replaceWith(next);
		sizeBoard(next);
		const toggle = next.querySelector("[data-board-toggle]");
		toggle.focus({ preventScroll: true });
		// The eye crossfades from what it was to what it is now.
		const eye = toggle.querySelector("svg");
		const want = eye.querySelector("use").getAttribute("href");
		eye.querySelector("use").setAttribute("href", want === "#i-eye" ? "#i-eye-off" : "#i-eye");
		swapUse(eye, want);
		if (reduceMotion.matches) return;
		// The board's height moves (in and out: it's on screen); what's in it is
		// uncovered through a mask, top down, while the old form is still going.
		const to = next.offsetHeight;
		const opts = { duration: to < from ? exitMs(480) : 480, easing: EASE_IN_OUT };
		next.animate([{ height: `${from}px`, overflow: "hidden" }, { height: `${to}px`, overflow: "hidden" }], opts);
		for (const child of next.children)
			child.animate(
				[
					{ clipPath: "inset(0 0 100% 0)", opacity: 0.4 },
					{ clipPath: "inset(0 0 0 0)", opacity: 1 },
				],
				{ duration: 360, easing: EASE_OUT },
			);
		markOverflow();
	});
	// A theme (views/thread/themes.js): a tap shows its cards; "Make it a box" keeps them together on the shelf.
	threadInner.addEventListener("click", (e) => {
		// (.theme, not just [data-theme]: the page itself carries data-theme="dark",
		// which made every tap here, "Make it a box" among them, look like a theme's.)
		const tile = e.target.closest(".theme[data-theme]");
		if (tile) {
			const theme = setOpenedTheme(tile.dataset.theme);
			if (!theme) return;
			showSearch(theme.query);
			searchHistory(state.query);
			return;
		}
		const make = e.target.closest("[data-theme-box]");
		const theme = make && openedTheme();
		if (!theme) return;
		// A tag's theme can keep filling itself: the box is offered as a smart one.
		const tag = theme.key.startsWith("tag:") ? theme.key.slice(4) : "";
		const shown = allTiles().map((t) => t.dataset.id);
		makeBoxFrom({ name: theme.label, tag, cards: theme.ids.length >= shown.length ? theme.ids : shown });
	});
	toTop.addEventListener("click", () => {
		thread.scrollTo({ top: 0, behavior: reduceMotion.matches ? "auto" : "smooth" });
		toTop.hidden = true;
	});
	wireCards(thread);
	wireCards(boxCards);
}

/** Taps and keys on the cards inside `root`. */
function wireCards(root) {
	root.addEventListener("click", async (e) => {
		if (attachmentClick(e)) return;
		const checkbox = e.target.closest('.card__body input[type="checkbox"]');
		if (checkbox) {
			e.stopPropagation();
			const card = checkbox.closest(".card");
			const note = state.notes.find((n) => n.id === card.dataset.id);
			if (!note) return;
			const index = Number(checkbox.dataset.checkboxIndex);
			const ticked = setCheckboxInMarkdown(note.body, index, checkbox.checked);
			let updated = {
				...note,
				body: note.sortChecked ? sortChecklistMarkdown(ticked) : ticked,
				updatedAt: new Date().toISOString(),
			};
			try { updated = await saveNoteChange(updated, { base: note }); }
			catch (_) { fillCard(card, note); toast("The checkbox change was not saved. Please try again."); return; }
			if (updated.body !== ticked) {
				fillCard(card, updated);
				scheduleLayout();
			}
			markDirty({ now: true });
			return;
		}
		const link = e.target.closest(".card__body a[href]:not(.wikilink)");
		if (link) {
			e.preventDefault();
			e.stopPropagation();
			showLinkConfirm(link.href);
			return;
		}
		// A plain tap reads the card (or its title); a long press (handled above) opens the menu.
		const tile = e.target.closest(".tile");
		if (tile && (lift.hidden || lift.classList.contains("is-closing"))) go(`note/${tile.dataset.id}`);
	});
	root.addEventListener("keydown", (e) => {
		const card = e.target.closest(".card");
		if (!card) return;
		if (e.key === "Enter") {
			e.preventDefault();
			go(`note/${card.dataset.id}`);
		} else if (e.key === " ") {
			e.preventDefault();
			const note = state.notes.find((n) => n.id === card.dataset.id);
			if (note) openLift(note, card);
		}
	});
}
