// The home thread: taps, keys and checkboxes on cards, and scrolling. A box
// on the shelf shows the same cards and takes the same taps.
import { db } from "../models/db.js";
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
import { previewCard } from "./card-preview.js";

// How long a tap on a card that previews waits to see if a second one follows.
const DOUBLE_CLICK_MS = 260;
let openTimer = 0;
const toTop = document.getElementById("to-top");
import { openLift } from "./lift-menu.js";
import { go } from "./router.js";
import { markDirty } from "./sync.js";

// Scrolling into older entries tucks the top bar and the editor away (mymind's floating header);
// scrolling back toward the newest brings them back.
let lastTop = 0;
let scrollTick = false;

export function initThread() {
	cardResize.observe(threadInner);
	window.addEventListener("resize", markOverflow);
	thread.addEventListener(
		"scroll",
		() => {
			if (scrollTick) return;
			scrollTick = true;
			requestAnimationFrame(() => {
				scrollTick = false;
				const top = thread.scrollTop;
				const delta = top - lastTop;
				if (top < 24 || delta < -6) app.classList.remove("app--scrolled");
				else if (delta > 6 && top > 60) app.classList.add("app--scrolled");
				lastTop = top;
				// Far enough down (two screens), the button back to the top shows.
				toTop.hidden = top < thread.clientHeight * 2;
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
		next.querySelector("[data-board-toggle]").focus({ preventScroll: true });
		if (reduceMotion.matches) return;
		const opts = { duration: 480, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };
		next.animate([{ height: `${from}px`, overflow: "hidden" }, { height: `${next.offsetHeight}px`, overflow: "hidden" }], opts);
		for (const child of next.children) child.animate([{ opacity: 0 }, { opacity: 1 }], { ...opts, duration: 320 });
		markOverflow();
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
			const updated = {
				...note,
				body: note.sortChecked ? sortChecklistMarkdown(ticked) : ticked,
				updatedAt: new Date().toISOString(),
			};
			state.notes = state.notes.map((n) => (n.id === updated.id ? updated : n));
			if (updated.body !== ticked) {
				fillCard(card, updated);
				scheduleLayout();
			}
			await db.putNote(updated);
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
		if (!tile || !lift.hidden) return;
		const card = tile.querySelector(".card");
		// A card playing in place keeps taps on it for its player.
		if (card.classList.contains("card--previewing") && e.target.closest(".card")) return;
		// A card that previews, or holds a video or recording, waits a beat: a second tap previews it instead.
		if (e.target.closest(".card") && (card.classList.contains("card--media") || card.querySelector(".att--video, .att--audio"))) {
			clearTimeout(openTimer);
			if (e.detail > 1) return;
			openTimer = setTimeout(() => go(`note/${tile.dataset.id}`), DOUBLE_CLICK_MS);
			return;
		}
		go(`note/${tile.dataset.id}`);
	});
	root.addEventListener("dblclick", async (e) => {
		const card = e.target.closest(".card");
		// A double-click on a playing video's own controls is the player's (full screen).
		if (!card || e.target.closest("video")) return;
		clearTimeout(openTimer);
		if (await previewCard(card, e)) scheduleLayout();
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
