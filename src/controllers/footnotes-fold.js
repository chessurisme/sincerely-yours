// Footnote folding intent and persistence.
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import { applyFootnotesHidden } from "../views/footnotes-fold.js";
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
