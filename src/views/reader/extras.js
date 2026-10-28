// The reader's calls to action and the lyrics. Under a card's details: "Already
// read" (watched, listened to, bought) that ticks the card off, "Buy on
// Shopee" for a product, "Read the PDF" for a document. A song or a recording
// keeps its lyrics, written by the user.
import { cardType, doneLabel, doneWords, isDocument, isLocalAudio, isSongLink, pdfFile } from "../../models/note.js";
import { $ } from "../dom.js";

const cta = $("#reader-cta");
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
	if (isDocument(n) && (pdfFile(n) || (a && /^https?:\/\//.test(a.url || "")))) btns.push(button("read-pdf", "Read the PDF", "book-open", true));
	if (canBeDone(n)) {
		const done = button("done", n.doneAt ? doneLabel(n) : doneWords(n).ask, "check");
		done.setAttribute("aria-pressed", String(!!n.doneAt));
		if (n.doneAt) done.title = `Mark as not ${doneWords(n).done.toLowerCase()} yet`;
		btns.push(done);
	}
	cta.replaceChildren(...btns);
	cta.hidden = !btns.length;

	lyrics.hidden = !(isSongLink(n) || isLocalAudio(n) || (a && a.type === "album"));
	$("#reader-lyrics-text").textContent = n.lyrics || "";
	$("#reader-lyrics-text").hidden = !n.lyrics;
	$("#reader-lyrics-edit").textContent = n.lyrics ? "Edit" : "Add lyrics";
}
