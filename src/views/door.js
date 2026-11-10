// The doorway: what home opens on. A few words and ways in fill the first
// screen; the search row and cards are a scroll below it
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
export const doorPeek = $("#door-peek");
const phrase = $("#door-phrase");
const bg = $("#door-bg");
const topbar = $(".topbar");

let background = null;
let backgroundReady = false;
let backgroundRun = 0;
let realPhrase = "";

function showReadyPhrase() {
	phrase.textContent = backgroundReady && realPhrase ? realPhrase : "Sincerely Yours";
}

/**
 * The background's preview: the picture alone, the words, the box and the
 * buttons put away. The eye stays, to bring them back.
 */
export function setPeek(on) {
	if (app.classList.contains("app--peek") === on) return;
	app.classList.toggle("app--peek", on);
	doorPeek.setAttribute("aria-pressed", String(on));
	doorPeek.setAttribute("aria-label", on ? "Back to home" : "Preview the background");
	doorPeek.title = on ? "Back to home" : "Preview the background";
	doorPeek.querySelector("use").setAttribute("href", on ? "#i-eye-off" : "#i-eye");
}

/** How tall the doorway is on the thread (0 while a search hides it). */
export const doorHeight = () => door.offsetHeight;

/** Whether home is showing the doorway now. */
export const atDoor = () => app.classList.contains("app--door");

/** Keeps the search row on the active tab, with CSS doing its sticky placement. */
export function placeBar() {
	syncDoor();
}

/**
 * Keeps the doorway and tabs in step with the thread. Called on a
 * scroll, a search, a change of tab and a redraw.
 */
export function syncDoor() {
	const searching = !!state.query.trim();
	app.classList.toggle("app--searching", searching);
	const onCards = !app.classList.contains("app--shelf") && !app.classList.contains("app--canvas");
	// One search input, in normal flow below the hero. Other tabs keep their bar.
	if (onCards && topbar.parentElement !== thread) thread.insertBefore(topbar, threadInner);
	else if (!onCards && topbar.parentElement !== home) home.prepend(topbar);
	const top = thread.scrollTop;
	app.classList.toggle("app--cards-visible", searching || (onCards && top >= door.offsetHeight - 1 && state.homeScroll));
	const was = atDoor();
	const on = onCards && !searching && top < door.offsetHeight - 1;
	door.inert = !on;
	if (on === was) return;
	app.classList.toggle("app--door", on);
	if (!on) setPeek(false);
	if (on) {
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
	realPhrase = doorPhrase({ name: state.name, rand });
	showReadyPhrase();
}

/** Display > Cards under the search, and Home background, put on screen. */
export function applyDoor() {
	app.classList.toggle("app--noscroll", !state.homeScroll);
	const photo = state.homeBackgroundUrl || state.homeBackground || "";
	if (photo !== background) {
		background = photo;
		backgroundReady = !photo;
		const run = ++backgroundRun;
		showReadyPhrase();
		if (photo) {
			const image = new Image();
			const ready = () => {
				if (run !== backgroundRun) return;
				backgroundReady = true;
				showReadyPhrase();
			};
			image.onload = () => image.decode().then(ready, ready);
			image.onerror = ready;
			image.src = photo;
		}
	}
	door.classList.toggle("door--photo", !!photo);
	app.classList.toggle("app--photo", !!photo);
	if (photo) bg.style.setProperty("--door-photo", `url("${photo}")`);
	else bg.style.removeProperty("--door-photo");
	doorMore.hidden = !state.homeScroll || !state.notes.length;
	doorPeek.hidden = !photo;
	if (!photo) setPeek(false);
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
