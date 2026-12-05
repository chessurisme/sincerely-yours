// The open card's "…" in its quick buttons: the same card menu as the side
// panel's (controllers/card-actions.js: cardMenuItems), less what the bar
// already has. It took the place of the row of five buttons under the
// metadata, so Details reads as facts, and the bar holds every action.
import { canChangeCover } from "../../models/note.js";
import { state } from "../../models/state.js";
import { openPopMenu } from "../../views/components/pop-menu.js";
import { $ } from "../../views/dom.js";
import { session } from "../../models/reader-session.js";
import { cardMenuItems, plainItems, runCardAction } from "../card-actions.js";
import { readerAction } from "../downloads.js";

// What the reader does its own way: a PDF copies as its Markdown, a product's
// cover can change too, and a delete closes the card.
const OWN = new Set(["copy", "cover", "download", "share", "share-link", "delete"]);

function itemsFor(n) {
	const items = plainItems(cardMenuItems(n, { reader: true })).filter((i) => i === "-" || i.id !== "cover");
	if (canChangeCover(n)) items.unshift({ id: "cover", label: "Choose cover", key: "O" }, ...(items[0] === "-" ? [] : ["-"]));
	// No two lines in a row, and none at the top.
	return items.filter((i, k, all) => i !== "-" || (k > 0 && all[k - 1] !== "-"));
}

export function initReaderMore() {
	const btn = $("#reader-more");
	btn.addEventListener("click", () => {
		const n = session.note && (state.notes.find((x) => x.id === session.note.id) || session.note);
		if (!n) return;
		btn.setAttribute("aria-expanded", "true");
		openPopMenu({
			items: itemsFor(n),
			anchor: btn,
			label: "Card",
			onClose: () => btn.setAttribute("aria-expanded", "false"),
			onPick: (action) => (OWN.has(action) ? readerAction(action) : runCardAction(action, n)),
		});
	});
}
