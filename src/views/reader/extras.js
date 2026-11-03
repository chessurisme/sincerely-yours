// The reader's calls to action and the lyrics. Under a card's text: "Already
// read" (watched, listened to, bought) that ticks the card off, "Buy on
// Shopee" for a product, and "Listen on Spotify" (YouTube, the site) for a
// song. A song or a recording keeps its lyrics, written by the user, shown
// before these buttons and the summary.
import { cardType, doneLabel, doneWords, isDocument, isLocalAudio, isSongLink } from "../../models/note.js";
import { cardsToGo, spaceReady } from "../../models/space.js";
import { state } from "../../models/state.js";
import { $ } from "../dom.js";
import { hasMusicPlayer } from "./music.js";

const cta = $("#reader-cta");
const spaceBox = $("#reader-space");

/** The rainbow Same Space button, on every card. Faded (no shimmer) until there are 50 cards. */
function fillSpace() {
	const b = document.createElement("button");
	b.type = "button";
	const open = spaceReady(state.notes.length);
	b.className = `reader__space-btn${open ? "" : " reader__space-btn--locked"}`;
	b.dataset.spaceOpen = "";
	b.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-galaxy" /></svg><span>Same Space</span>`;
	b.setAttribute("aria-label", open ? "Same Space: cards that feel close to this one" : `Same Space opens at 50 cards, ${cardsToGo(state.notes.length)} to go`);
	spaceBox.replaceChildren(b);
}
const lyrics = $("#reader-lyrics");

function button(action, label, icon, primary = false) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = `reader__cta-btn${primary ? " reader__cta-btn--primary" : ""}`;
	b.dataset.cta = action;
	b.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${icon}" /></svg><span></span>`;
	b.querySelector("span").textContent = label;
	return b;
}

/** Whether a card gets the "Already …" button: link cards, and sounds and documents kept in a note. */
function canBeDone(n) {
	return !!n.article || isLocalAudio(n) || isDocument(n) || cardType(n) === "video";
}

export function fillExtras(n) {
	const btns = [];
	const a = n.article;
	if (a && a.type === "product" && /^https?:\/\//.test(a.url || "")) btns.push(button("buy", `Buy on ${a.source}`, "shopping-bag", true));
	// A song, album or playlist: listen where it came from (Spotify, YouTube, the
	// site), unless its player is on the card already ("Play on SoundCloud").
	if (a && ["music", "album", "playlist"].includes(a.type) && /^https?:\/\//.test(a.url || "") && !hasMusicPlayer(a)) {
		const where = (a.music && typeof a.music.service === "string" && a.music.service) || a.source;
		btns.push(button("listen", `Listen on ${where}`, "music-note", true));
	}
	if (canBeDone(n)) {
		const done = button("done", n.doneAt ? doneLabel(n) : doneWords(n).ask, "check");
		done.setAttribute("aria-pressed", String(!!n.doneAt));
		if (n.doneAt) done.title = `Mark as not ${doneWords(n).done.toLowerCase()} yet`;
		btns.push(done);
	}
	cta.replaceChildren(...btns);
	cta.hidden = !btns.length;
	fillSpace();

	lyrics.hidden = !(isSongLink(n) || isLocalAudio(n) || (a && a.type === "album"));
	$("#reader-lyrics-text").textContent = n.lyrics || "";
	$("#reader-lyrics-text").hidden = !n.lyrics;
	$("#reader-lyrics-edit").textContent = n.lyrics ? "Edit" : "Add lyrics";
}
