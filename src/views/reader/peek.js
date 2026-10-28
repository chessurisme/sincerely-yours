// The details peek: on a PDF or an article, which run long, a small tab at the
// foot of the screen says the card's details (summary, tags, metadata) are
// further down. A click takes you there; × puts it away for this card. It
// goes by itself once the details are in sight.
import { isArticle, isDocument } from "../../models/note.js";
import { $ } from "../dom.js";
import { readerDoc } from "./elements.js";

const peek = $("#reader-peek");
let wanted = false; // this card has one
let dismissed = false; // × was pressed for this card

/** Where the details start: the first panel showing after the card's content. */
function detailsStart() {
	for (let el = peek.nextElementSibling; el; el = el.nextElementSibling) if (!el.hidden && el.offsetHeight) return el;
	return null;
}

function update() {
	const target = wanted && !dismissed ? detailsStart() : null;
	const below = target && target.getBoundingClientRect().top > readerDoc.getBoundingClientRect().bottom - 40;
	peek.hidden = !below;
}

let frame = 0;
function schedule() {
	cancelAnimationFrame(frame);
	frame = requestAnimationFrame(update);
}

/** A card opened in the reader: it gets the peek if it's a PDF or an article. */
export function resetPeek(n) {
	wanted = isDocument(n) || isArticle(n);
	dismissed = false;
	peek.hidden = true;
	// After the content has had a moment to lay out (a PDF's pages arrive later).
	setTimeout(schedule, 300);
}

export function initReaderPeek() {
	readerDoc.addEventListener("scroll", schedule, { passive: true });
	window.addEventListener("resize", schedule);
	$("#reader-peek-go").addEventListener("click", () => {
		const target = detailsStart();
		if (target) target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
	});
	$("#reader-peek-x").addEventListener("click", () => {
		dismissed = true;
		peek.hidden = true;
	});
}
