// The doorway: Home. A few words, the search box, a few ways in and the
// pinned cards (views/pins.js), on a screen of their own; the cards are their
// own view, Cards (styles/home/door.css says why). This file keeps it in step:
// whether it shows, where the search bar rests, its words and its background
// picture. controllers/door.js wires its buttons.
import { doorPhrase } from "../models/door.js";
import { state } from "../models/state.js";
import { $ } from "./dom.js";
import { app, home, thread, threadInner } from "./elements.js";

export const door = $("#door");
export const doorPeek = $("#door-peek");
const phrase = $("#door-phrase");
const bg = $("#door-bg");
const topbar = $(".topbar");

let background = null;
let backgroundReady = false;
let backgroundRun = 0;
let realPhrase = "";
let phraseWait = 0;

function showReadyPhrase() {
	phrase.textContent = backgroundReady && realPhrase ? realPhrase : "Sincerely Yours";
	// A photo that never finishes decoding must not keep the placeholder up.
	clearTimeout(phraseWait);
	if (!backgroundReady) {
		phraseWait = setTimeout(() => {
			backgroundReady = true;
			showReadyPhrase();
		}, 1500);
	}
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

/** Whether home is showing the doorway now. */
export const atDoor = () => app.classList.contains("app--door");

/**
 * Keeps the doorway and the search row in step with the view in front
 * (controllers/router.js sets .app--door, .app--cards, .app--shelf,
 * .app--canvas). On Cards the row heads the cards and sticks at the top; on
 * the Shelf it searches the boxes. The input never moves while it's in use,
 * so typing into it never loses focus. Reads no sizes: cheap on every scroll.
 */
export function syncDoor() {
	app.classList.toggle("app--searching", !!state.query.trim());
	const onCards = app.classList.contains("app--cards");
	if (onCards && topbar.parentElement !== thread) thread.insertBefore(topbar, threadInner);
	else if (!onCards && topbar.parentElement !== home) home.prepend(topbar);
	const on = atDoor();
	door.inert = !on;
	if (!on) setPeek(false);
}


// The last phrase shown, so the next open picks a different one. An app kept
// open for days used to hold one phrase the whole time, so a new one is also
// picked when the app comes back after a while away.
const PHRASE_KEY = "sy-door-phrase-last";
const AWAY_MS = 10 * 60 * 1000;
let hiddenAt = 0;

/** The words over the search box: a new pick for the time of day each time it's called. */
export function setPhrase() {
	let last = "";
	try {
		last = localStorage.getItem(PHRASE_KEY) || "";
	} catch (_) {
		/* no storage: a repeat now and then is fine */
	}
	realPhrase = doorPhrase({ name: state.name, not: last });
	try {
		localStorage.setItem(PHRASE_KEY, realPhrase);
	} catch (_) {
		/* private mode */
	}
	showReadyPhrase();
}

document.addEventListener("visibilitychange", () => {
	if (document.hidden) hiddenAt = Date.now();
	else if (hiddenAt && Date.now() - hiddenAt > AWAY_MS && realPhrase) setPhrase();
});

/** Display > Home background, put on screen. */
export function applyDoor() {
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
	doorPeek.hidden = !photo;
	if (!photo) setPeek(false);
	const value = document.getElementById("home-bg-value");
	if (value) value.textContent = state.homeBackgrounds.length
		? `${state.homeBackgrounds.length} of 20`
		: state.homeBackground ? "Your photo" : "None";
}

/** Home starts at the doorway: before the first draw, so nothing moves into place. */
export function openDoor() {
	app.classList.add("app--door");
	applyDoor();
	syncDoor();
}
