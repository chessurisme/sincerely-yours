// The home thread: taps, keys and checkboxes on cards, and scrolling.
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import { showLinkConfirm } from "../views/dialogs.js";
import { app, thread, threadInner } from "../views/elements.js";
import { lift } from "../views/lift-menu.js";
import { reduceMotion } from "../views/media-queries.js";
import { cardResize, markOverflow, scheduleLayout } from "../views/thread/masonry.js";
import { attachmentClick } from "./attachments.js";
import { tickOnCard } from "./card-tick.js";
import { openLift } from "./lift-menu.js";
import { go } from "./route.js";
import { openCardBeside } from "./strip.js";
import { openedTheme, setOpenedTheme } from "../views/thread/themes.js";
import { allTiles } from "../views/thread/virtual.js";
import { searchHistory, showSearch } from "./search.js";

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
								if (top < 24 || delta < -6) app.classList.remove("app--scrolled");
				else if (delta > 6 && top > 60) app.classList.add("app--scrolled");
				lastTop = top;
				// Far enough down (two screens), the button back to the top shows.
				toTop.hidden = top < height * 2;
			});
		},
		{ passive: true },
	);
	// A theme (views/thread/themes.js): a tap shows its cards; "Make it an Index" keeps them together in one.
	threadInner.addEventListener("click", (e) => {
		// (.theme, not just [data-theme]: the page itself carries data-theme="dark",
		// which made every tap here, "Make it an Index" among them, look like a theme's.)
		const tile = e.target.closest(".theme[data-theme]");
		if (tile) {
			const theme = setOpenedTheme(tile.dataset.theme);
			if (!theme) return;
			showSearch(theme.query);
			searchHistory(state.query);
			return;
		}
		const make = e.target.closest("[data-theme-index]");
		const theme = make && openedTheme();
		if (!theme) return;
		// A tag's theme can keep filling itself: the Index is offered following it.
		const tag = theme.key.startsWith("tag:") ? theme.key.slice(4) : "";
		const shown = allTiles().map((t) => t.dataset.id);
		const noteIds = theme.ids.length >= shown.length ? theme.ids : shown;
		import("./indexes.js").then((m) => m.openCreate({ from: { name: theme.label, about: tag ? { tag } : null, noteIds } }));
	});
	toTop.addEventListener("click", () => {
		thread.scrollTo({ top: 0, behavior: reduceMotion.matches ? "auto" : "smooth" });
		toTop.hidden = true;
	});
	wireCards(thread);
}

/** Taps and keys on the cards inside `root`. */
function wireCards(root) {
	root.addEventListener("click", async (e) => {
		if (attachmentClick(e)) return;
		const checkbox = e.target.closest('.card__body input[type="checkbox"]');
		if (checkbox) {
			e.stopPropagation();
			if (await tickOnCard(checkbox)) scheduleLayout();
			return;
		}
		const link = e.target.closest(".card__body a[href]:not(.wikilink)");
		if (link) {
			e.preventDefault();
			e.stopPropagation();
			showLinkConfirm(link.href);
			return;
		}
		// Under a note found by a search, the card it sits on opens in a new tab.
		const onCard = e.target.closest("[data-open-parent]");
		if (onCard && (lift.hidden || lift.classList.contains("is-closing"))) {
			e.stopPropagation();
			openCardBeside(onCard.dataset.openParent);
			return;
		}
		// A plain tap reads the card (or its title); a long press (handled above) opens the menu.
		const tile = e.target.closest(".tile");
		// A link still being read can't be opened yet: it would open as a bare link.
		if (tile?.dataset.fetching) return;
		if (tile && (lift.hidden || lift.classList.contains("is-closing"))) go(`note/${tile.dataset.id}`);
	});
	root.addEventListener("keydown", (e) => {
		const card = e.target.closest(".card");
		if (!card) return;
		if (e.key === "Enter") {
			e.preventDefault();
			if (card.closest(".tile")?.dataset.fetching) return;
			go(`note/${card.dataset.id}`);
		} else if (e.key === " ") {
			e.preventDefault();
			const note = state.notes.find((n) => n.id === card.dataset.id);
			if (note) openLift(note, card);
		}
	});
}
