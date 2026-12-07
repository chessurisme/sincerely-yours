// Links between notes ([[Title]] or [[ID]]) as capsules in a card.
import { linkView } from "../models/note-links.js";
import { cardType } from "../models/note.js";
import { wikiIcon } from "./editor/wiki-provider.js";

/** Fill in the capsules utils/markdown.js left as `a.wikilink[data-wikilink]`. */
export function resolveWikilinks(root) {
	root.querySelectorAll("a.wikilink[data-wikilink]").forEach((a) => {
		const target = a.dataset.wikilink;
		const view = linkView(target);
		const n = view.state === "card" ? view.note : null;
		a.classList.toggle("wikilink--missing", view.state === "missing");
		// A deleted card: faded and struck, never its old title. A private one: no name, no way in.
		a.classList.toggle("wikilink--deleted", view.state === "deleted");
		a.classList.toggle("wikilink--private", view.state === "private");
		// A card marked done crosses out every link to it, so a list of [[links]] reads as a checklist.
		a.classList.toggle("wikilink--done", !!n?.doneAt);
		a.innerHTML = wikiIcon(n && cardType(n));
		const label = document.createElement("span");
		label.className = "wikilink__label";
		label.textContent = view.label;
		a.append(label);
		a.href = n ? `#/note/${n.id}` : "#";
		a.removeAttribute("target");
		a.setAttribute(
			"aria-label",
			n ? `Linked note: ${label.textContent}` : view.state === "deleted" ? "Deleted card" : view.state === "private" ? "Private card" : `${target} (no such note yet)`,
		);
		if (view.state !== "missing") a.dataset.linkState = view.state;
		else delete a.dataset.linkState;
		if (n) a.dataset.noteId = n.id;
		else delete a.dataset.noteId;
	});
}
