// "Good find!": what was shared is a card already. It closes by itself after
// KEPT_MS (held down, it waits); "+ Add details" opens the card. Left alone,
// what `then` holds comes after it (asking why a link was saved).
import { $ } from "../views/dom.js";
import { kept, KEPT_MS } from "../views/kept.js";
import { go } from "./router.js";

let keptNoteId = null;
let keptThen = null;
// The close runs on its own timer (the bar only shows it), paused while held.
let keptTimer = 0;
let keptLeft = 0;
let keptFrom = 0;

function runKeptTimer() {
	clearTimeout(keptTimer);
	keptFrom = Date.now();
	keptTimer = setTimeout(closeKept, keptLeft);
}

function holdKept(on) {
	if (kept.hidden) return;
	kept.classList.toggle("is-held", on);
	if (on) {
		clearTimeout(keptTimer);
		keptLeft = Math.max(0, keptLeft - (Date.now() - keptFrom));
	} else runKeptTimer();
}

export function showKept(id, then = null) {
	keptNoteId = id;
	keptThen = then;
	keptLeft = KEPT_MS;
	runKeptTimer();
	kept.style.setProperty("--kept-time", `${KEPT_MS}ms`);
	kept.classList.remove("is-closing", "is-held");
	// Restart the drawing and the timer when one share follows another.
	kept.hidden = true;
	void kept.offsetWidth;
	kept.hidden = false;
	$("#kept-details").focus({ preventScroll: true });
}

function closeKept() {
	clearTimeout(keptTimer);
	if (kept.hidden || kept.classList.contains("is-closing")) return;
	kept.classList.add("is-closing");
	setTimeout(() => {
		kept.hidden = true;
		kept.classList.remove("is-closing", "is-held");
		const then = keptThen;
		keptThen = null;
		then?.();
	}, 400);
}

export function initKept() {
	kept.addEventListener("pointerdown", () => holdKept(true));
	kept.addEventListener("pointerup", () => holdKept(false));
	kept.addEventListener("pointercancel", () => holdKept(false));
	kept.addEventListener("click", (e) => {
		if (e.target.closest("#kept-details")) return;
		closeKept();
	});
	kept.addEventListener("keydown", (e) => {
		if (e.key === "Escape") closeKept();
	});
	$("#kept-details").addEventListener("click", () => {
		const id = keptNoteId;
		keptThen = null;
		closeKept();
		if (id) go(`note/${id}`);
	});
}
