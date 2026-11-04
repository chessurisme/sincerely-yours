// The "Notes" switch over a note's footnotes (views/footnotes-fold.js does
// what it does). No database or app state here: utils/markdown.js, which the
// tests run too, builds it.

/** The "Notes" switch over a note's footnotes; `count` of them, said while they're hidden. */
export function footnotesToggleEl(count, doc = document) {
	const b = doc.createElement("button");
	b.type = "button";
	b.className = "footnotes-toggle";
	b.contentEditable = "false";
	b.dataset.count = String(count);
	b.title = "Show or hide the footnotes";
	b.setAttribute("aria-label", `Footnotes (${count}): show or hide`);
	// No words in the page: "Notes" and the count are drawn by the stylesheet,
	// so the text that highlights and comments are found in doesn't change.
	b.innerHTML = '<svg class="icon icon--12" aria-hidden="true"><use href="#i-chevron-down" /></svg>';
	return b;
}
