// The doorway: what home opens on. A few words, the search box and a few
// ways in fill the first screen; the cards are a scroll below it
// (styles/home/door.css says why). This file keeps it in step with the
// thread: whether it shows, where the search bar rests, its words and its
// background picture. controllers/door.js wires its buttons.
import { doorPhrase } from "../models/door.js";
import { state } from "../models/state.js";
import { $ } from "./dom.js";
import { app, home, thread, threadInner } from "./elements.js";
import { resetReveal } from "./thread/reveal.js";

export const door = $("#door");
export const doorMore = $("#door-more");
const phrase = $("#door-phrase");
const slot = $("#door-slot");
const bg = $("#door-bg");
const topbar = $(".topbar");

// Scrolled this far from the top, the doorway is behind: the search bar
// rises to the top of the screen. It comes back only at the very top, so it
// doesn't flicker in between.
const LEAVE_AT = 40;
const ENTER_AT = 8;

/** How tall the doorway is on the thread (0 while a search hides it). */
export const doorHeight = () => door.offsetHeight;

/** Whether home is showing the doorway now. */
export const atDoor = () => app.classList.contains("app--door");

/**
 * Puts the search bar where the doorway keeps its place for it. `still`:
 * with no glide (the first time, and when the window changes size).
 */
export function placeBar({ still = false } = {}) {
	if (!door.offsetHeight) return;
	const pad = parseFloat(getComputedStyle(topbar).paddingTop) || 0;
	const y = Math.max(0, Math.round(slot.offsetTop - pad));
	if (still) topbar.classList.add("topbar--still");
	home.style.setProperty("--door-y", `${y}px`);
	if (still) {
		void topbar.offsetWidth;
		requestAnimationFrame(() => topbar.classList.remove("topbar--still"));
	}
}

/**
 * Shows the doorway or the top bar, by where the thread is: at the top of
 * home with no search on, the doorway; anywhere else, the bar. Called on a
 * scroll, a search, a change of tab and a redraw.
 */
export function syncDoor() {
	const searching = !!state.query.trim();
	app.classList.toggle("app--searching", searching);
	const onCards = !app.classList.contains("app--shelf") && !app.classList.contains("app--canvas");
	const top = thread.scrollTop;
	const was = atDoor();
	const on = onCards && !searching && (was ? top <= LEAVE_AT : top <= ENTER_AT);
	if (on === was) return;
	app.classList.toggle("app--door", on);
	if (on) {
		placeBar();
		// Back at the start: the cards rise in again on the next scroll down.
		resetReveal(threadInner);
	}
}

// One phrase a visit: the same words stay while the app is open.
const PHRASE_KEY = "sy-door-phrase";

/** The words over the search box, picked once per visit for the time of day. `fresh` picks again. */
export function setPhrase({ fresh = false } = {}) {
	let saved = null;
	try {
		saved = fresh ? null : sessionStorage.getItem(PHRASE_KEY);
	} catch (_) {
		/* no session storage */
	}
	let rand = saved === null ? NaN : Number(saved);
	if (!Number.isFinite(rand)) {
		rand = Math.random();
		try {
			sessionStorage.setItem(PHRASE_KEY, String(rand));
		} catch (_) {
			/* private mode: a new phrase each time is fine */
		}
	}
	const words = doorPhrase({ name: state.name, rand });
	if (phrase.textContent === words) return;
	phrase.textContent = words;
	// New words arrive the way the first ones did.
	phrase.style.animation = "none";
	void phrase.offsetWidth;
	phrase.style.animation = "";
	placeBar({ still: true });
}

/** Display > Cards under the search, and Home background, put on screen. */
export function applyDoor() {
	app.classList.toggle("app--noscroll", !state.homeScroll);
	const photo = state.homeBackgroundUrl || state.homeBackground || "";
	door.classList.toggle("door--photo", !!photo);
	app.classList.toggle("app--photo", !!photo);
	if (photo) bg.style.setProperty("--door-photo", `url("${photo}")`);
	else bg.style.removeProperty("--door-photo");
	doorMore.hidden = !state.homeScroll || !state.notes.length;
	const value = document.getElementById("home-bg-value");
	if (value) value.textContent = state.homeBackgrounds.length
		? `${state.homeBackgrounds.length} of 20`
		: state.homeBackground ? "Your photo" : "None";
	const toggle = document.getElementById("toggle-home-scroll");
	if (toggle) toggle.setAttribute("aria-checked", String(!!state.homeScroll));
}

/** Home starts at the doorway: before the first draw, so nothing moves into place. */
export function openDoor() {
	app.classList.add("app--door");
	applyDoor();
	placeBar({ still: true });
	// The doorway's size changes with the window and the phrase's lines.
	if (window.ResizeObserver) new ResizeObserver(() => placeBar({ still: true })).observe(door);
	document.fonts?.ready.then(() => placeBar({ still: true }));
}
