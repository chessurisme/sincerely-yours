// The reader's calls to action and the lyrics. Under a card's text: "Already
// read" (watched, listened to, bought) that ticks the card off, "Buy on
// Shopee" for a product, and "Listen on Spotify" (YouTube, the site) for a
// song. A song's or a recording's lyrics are in the Lyrics tab beside the
// card (./lyrics.js).
import { cardType, doneLabel, doneWords, isDocument, isLocalAudio } from "../../models/note.js";
import { orbitName, orbitOn } from "../../models/orbit-on.js";
import { mayAsk } from "../../models/orbit-words.js";
import { cardsToGo, spaceReady } from "../../models/space.js";
import { state } from "../../models/state.js";
import { $ } from "../dom.js";
import { fillLyrics } from "./lyrics.js";
import { fillTranscript } from "./transcript.js";
import { hasMusicPlayer } from "./music.js";
import { mapUrl } from "../../services/link-cards/structured-kinds.js";
import { parseCodeNote, parseContactNote } from "../../utils/note-kinds.js";

const cta = $("#reader-cta");
const spaceBox = $("#reader-space");
const smallSpace = $("#reader-space-small");

/**
 * The rainbow Same Space button, on every card. Faded (no shimmer) until there are 50 cards.
 * With Orbit on, "Ask Orbit" takes its place and it goes small, beside Send to AI; a card Orbit may not read keeps it where it was.
 */
export function fillSpace(n) {
	const b = document.createElement("button");
	b.type = "button";
	const open = spaceReady(state.notes.length);
	const ask = orbitOn() && mayAsk(n);
	b.className = `reader__space-btn${open ? "" : " reader__space-btn--locked"}${ask ? " reader__space-btn--small" : ""}`;
	b.dataset.spaceOpen = "";
	b.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-galaxy" /></svg>${ask ? "" : "<span>Same Space</span>"}`;
	b.setAttribute("aria-label", open ? "Same Space: cards that feel close to this one" : `Same Space opens at 50 cards, ${cardsToGo(state.notes.length)} to go`);
	smallSpace.replaceChildren(...(ask ? [b] : []));
	smallSpace.hidden = !ask;
	if (ask) b.title = "Same Space";
	spaceBox.replaceChildren(ask ? askButton() : b);
}

/** Opens a chat with this card in it already (controllers/reader/extras.js hears the tap). */
function askButton() {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "reader__ask-btn";
	b.dataset.orbitAsk = "";
	b.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-circle" /></svg><span></span>`;
	b.querySelector("span").textContent = `Ask ${orbitName()}`;
	return b;
}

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
	// An event goes in the calendar and on the map; a place on the map; a paper has its PDF; a home its listing.
	if (a && a.type === "event" && a.event && a.event.start) btns.push(button("calendar", "Add to calendar", "calendar", true));
	if (a && (a.type === "event" || a.type === "place") && mapUrl(a)) btns.push(button("map", a.type === "place" ? "Open in Maps" : "Open map", "locate", a.type === "place"));
	if (a && a.type === "paper" && a.paper && /^https:\/\//.test(a.paper.pdf || "")) btns.push(button("pdf", "Read the PDF", "book-open", true));
	if (a && a.type === "listing" && /^https?:\/\//.test(a.url || "")) btns.push(button("buy", "Open listing", "external-link", true));
	if (a && a.type === "job" && /^https?:\/\//.test(a.url || "")) btns.push(button("buy", "Open the post", "external-link", true));
	// A note that is code can be copied; one that is a contact can be called, written to, and saved to the phone.
	if (!a && parseCodeNote(n.body)) btns.push(button("copy-code", "Copy", "copy", true));
	const contact = a ? null : parseContactNote(n.body);
	if (contact) {
		if (contact.phones.length) btns.push(button("call", "Call", "bell", true));
		if (contact.emails.length) btns.push(button("mail", "Email", "pencil", !contact.phones.length));
		btns.push(button("vcard", "Save to phone", "download"));
	}
	if (canBeDone(n)) {
		const done = button("done", n.doneAt ? doneLabel(n) : doneWords(n).ask, "check");
		done.setAttribute("aria-pressed", String(!!n.doneAt));
		if (n.doneAt) done.title = `Mark as not ${doneWords(n).done.toLowerCase()} yet`;
		btns.push(done);
	}
	cta.replaceChildren(...btns);
	cta.hidden = !btns.length;
	fillSpace(n);

	fillLyrics(n);
	fillTranscript(n);
}
