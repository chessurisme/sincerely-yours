// Footnotes folded away, or shown: one choice for the whole app (kept on
// this device), put on <html> as data-footnotes="hidden" | "shown". The
// notes sit at the very bottom of what's written, under a short line, in
// small type (styles/content/footnotes.css); "Notes" over them folds them.
// Their marks still open each note when tapped in the reader.
//
// The switch (views/footnotes-toggle.js) is the same in the writing editor
// (views/editor/footnote.js), the reader and cards (utils/markdown.js). Its
// words come from the stylesheet, by the choice on <html>, so every switch
// on the screen is right at once without being drawn again.
import { db } from "../models/db.js";
import { state } from "../models/state.js";

/** Puts the choice on <html>. */
export function applyFootnotesHidden() {
	document.documentElement.dataset.footnotes = state.footnotesHidden ? "hidden" : "shown";
}

export function setFootnotesHidden(hidden) {
	state.footnotesHidden = hidden;
	applyFootnotesHidden();
	db.setSetting("footnotesHidden", hidden);
}

export function initFootnotesFold() {
	applyFootnotesHidden();
	// Pressing it keeps the caret where it is in an editor.
	document.addEventListener("mousedown", (e) => {
		if (e.target.closest && e.target.closest(".footnotes-toggle")) e.preventDefault();
	});
	document.addEventListener(
		"click",
		(e) => {
			const b = e.target.closest && e.target.closest(".footnotes-toggle");
			if (!b) return;
			e.preventDefault();
			e.stopPropagation();
			setFootnotesHidden(!state.footnotesHidden);
		},
		true,
	);
}
