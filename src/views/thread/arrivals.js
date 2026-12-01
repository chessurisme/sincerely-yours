// Cards that have just arrived from outside: shared into the app (the share
// sheet, the extension), or saved on another device and brought in by a sync.
//
// Each one shows first as a faux card: a blank card the size of the real
// one, shimmering, in its place on the thread. A moment later (or, for a
// link, once its page has been read: controllers/link-cards.js) the faux
// card gives way to the real one in the same spot, so the card is seen to
// arrive instead of just being there.
//
// markArriving() is told the notes' ids before the thread is drawn; the
// thread hands every tile it draws to arriveTile().
import { articleInFlight } from "../../models/link-fetches.js";
import { reduceMotion } from "../media-queries.js";
import { isParked } from "./virtual.js";

/** The least a faux card shows, so it reads as a card on its way. */
const FAUX_MS = 900;
/** How long the faux card takes to give way to the real one (styles/home/thread.css). */
const SETTLE_MS = 520;
/** More than this many at once is a restore, not an arrival: they just show. */
const MAX_AT_ONCE = 12;

// Note id → the earliest moment (performance.now()) its faux card may turn into the card.
const arriving = new Map();

/** These notes are arriving: their cards start as faux cards the next time the thread is drawn. */
export function markArriving(ids) {
	if (reduceMotion.matches || !ids.length || ids.length > MAX_AT_ONCE) return;
	const at = performance.now() + FAUX_MS;
	for (const id of ids) arriving.set(id, at);
}

function settle(tile) {
	const faux = tile.querySelector(":scope > .faux");
	tile.classList.remove("tile--arriving");
	tile.classList.add("tile--arrived");
	setTimeout(() => {
		tile.classList.remove("tile--arrived");
		faux?.remove();
	}, SETTLE_MS);
}

/** A tile the thread has drawn: if its note is arriving, it starts as a faux card. */
export function arriveTile(tile) {
	if (!arriving.size) return;
	const id = tile.dataset.id;
	const at = arriving.get(id);
	if (at === undefined) return;
	if (!tile.querySelector(":scope > .faux")) {
		const faux = document.createElement("span");
		faux.className = "faux";
		faux.setAttribute("aria-hidden", "true");
		faux.innerHTML = `<span class="faux__line"></span><span class="faux__line"></span><span class="faux__line faux__line--short"></span>`;
		tile.append(faux);
	}
	tile.classList.remove("tile--arrived");
	tile.classList.add("tile--arriving");
	const check = () => {
		// Drawn again meanwhile: the new tile has its own faux card and its own wait.
		// (Parked off the page while the screen is elsewhere is still this drawing.)
		if (!tile.isConnected && !isParked(tile)) return;
		// A link still being read stays a faux card till its card is ready.
		if (articleInFlight.has(id)) return void setTimeout(check, 250);
		arriving.delete(id);
		settle(tile);
	};
	setTimeout(check, Math.max(0, at - performance.now()));
}
