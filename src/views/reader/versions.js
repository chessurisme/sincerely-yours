// Versions.
//
// The date at the top opens the card's history: the current text, then each
// earlier version (saved when an editing session changed it), newest first.
import { activityAt } from "../../models/note.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { clockTime, shortDate } from "../../utils/format.js";
import { readerEyebrow, readerVersions } from "./elements.js";
import { stagger } from "../../utils/motion.js";

export function openVersions() {
	const n = currentReaderNote();
	if (!n) return;
	const rows = [{ savedAt: activityAt(n), current: true }, ...(n.versions || [])];
	readerVersions.replaceChildren(
		...rows.map((v, i) => {
			const li = document.createElement("li");
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "versions__item";
			btn.setAttribute("role", "option");
			btn.setAttribute("aria-selected", String(i - 1 === session.preview));
			btn.dataset.index = String(i - 1);
			const date = document.createElement("span");
			date.textContent = shortDate(v.savedAt);
			const side = document.createElement("span");
			side.className = v.current ? "versions__side versions__side--current" : "versions__side";
			side.textContent = v.current ? "Current" : clockTime(v.savedAt);
			btn.append(date, side);
			li.append(btn);
			return li;
		}),
	);
	readerVersions.hidden = false;
	stagger(readerVersions); // the versions arrive one after the next
	readerEyebrow.setAttribute("aria-expanded", "true");
	readerVersions.querySelector('[aria-selected="true"]').focus({ preventScroll: true });
}

export function closeVersions({ refocus = false } = {}) {
	if (readerVersions.hidden) return;
	readerVersions.hidden = true;
	readerEyebrow.setAttribute("aria-expanded", "false");
	if (refocus) readerEyebrow.focus({ preventScroll: true });
}
