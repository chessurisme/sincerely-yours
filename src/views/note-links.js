// Links between notes ([[Title]]) as capsules in a card.
import { linkedNote, linkName } from "../models/note-links.js";
import { cardType } from "../models/note.js";
import { wikiIcon } from "./editor/wiki-provider.js";

/** Fill in the capsules utils/markdown.js left as `a.wikilink[data-wikilink]`. */
export function resolveWikilinks(root) {
	root.querySelectorAll("a.wikilink[data-wikilink]").forEach((a) => {
		const target = a.dataset.wikilink;
		const n = linkedNote(target);
		a.classList.toggle("wikilink--missing", !n);
		// A card marked done crosses out every link to it, so a list of [[links]] reads as a checklist.
		a.classList.toggle("wikilink--done", !!n?.doneAt);
		a.innerHTML = wikiIcon(n && cardType(n));
		const label = document.createElement("span");
		label.className = "wikilink__label";
		label.textContent = n ? linkName(n) : target;
		a.append(label);
		a.href = n ? `#/note/${n.id}` : "#";
		a.removeAttribute("target");
		a.setAttribute("aria-label", n ? `Linked note: ${label.textContent}` : `${target} (no such note yet)`);
		if (n) a.dataset.noteId = n.id;
		else delete a.dataset.noteId;
	});
}
