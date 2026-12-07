// The reader's Cards tab: the cards that sit on this card as its notes
// (models/child-cards.js), in their order, each with a grip to drag it to a
// new place, its number, name and ID, and a "···". Under them New card and
// Add a card, then this card's own Move to… and Copy into…. A card that is
// itself a note says which card it is on instead of listing notes (one level
// only). controllers/reader/child-cards.js listens for the taps.
import { childrenOf, isChild, parentOf } from "../../models/child-cards.js";
import { typeIcon } from "../../models/card-types.js";
import { cardType } from "../../models/note.js";
import { shortId } from "../../models/note-links.js";
import { shortName } from "../../models/on-this-day.js";
import { state } from "../../models/state.js";
import { $ } from "../dom.js";
import "../../styles/reader/child-cards.css";

const sprite = (name, cls = "icon icon--16") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}" /></svg>`;
const el = (tag, cls, text) => {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
};
const button = (cls, html, data) => {
	const b = el("button", cls);
	b.type = "button";
	b.innerHTML = html;
	Object.assign(b.dataset, data);
	return b;
};

/** One note's row: grip, "#1", its kind, name and ID, then "···". */
function rowEl(child, i, count) {
	const li = el("li", "child-cards__row");
	li.dataset.childId = child.id;
	const name = shortName(child);
	const grip = button("child-cards__grip", sprite("grip-vertical"), { childGrip: child.id });
	grip.setAttribute("aria-label", `Move ${name}, card ${i + 1} of ${count}. Use the up and down arrows.`);
	grip.title = "Drag to move";
	const open = button("child-cards__open", `<span class="child-cards__num"></span>${typeIcon(cardType(child) || "note", "icon icon--16 child-cards__kind")}<span class="child-cards__name"></span><span class="child-cards__id"></span>`, { openNote: child.id });
	open.querySelector(".child-cards__num").textContent = `#${i + 1}`;
	open.querySelector(".child-cards__name").textContent = name;
	open.querySelector(".child-cards__id").textContent = shortId(child);
	open.setAttribute("aria-label", `Card #${i + 1}: ${name}`);
	const more = button("child-cards__more", sprite("ellipsis"), { childMore: child.id });
	more.setAttribute("aria-label", `More for ${name}`);
	more.setAttribute("aria-haspopup", "menu");
	li.append(grip, open, more);
	return li;
}

/** The Cards tab for card `n`. */
export function fillChildCards(n) {
	const pane = $("#reader-child-cards");
	if (!pane || !n) return;
	const parts = [];
	const parent = parentOf(state.notes, n);
	const kids = isChild(n) && parent ? [] : childrenOf(state.notes, n.id);
	if (parent) {
		const on = el("p", "child-cards__on");
		on.append("A note on ");
		const link = button("child-cards__parent", `${typeIcon(cardType(parent) || "note", "icon icon--16")}<span></span>`, { openNote: parent.id });
		link.querySelector("span").textContent = shortName(parent);
		on.append(link);
		const siblings = childrenOf(state.notes, parent.id);
		const at = siblings.findIndex((c) => c.id === n.id);
		if (at >= 0) on.append(el("span", "child-cards__place", ` · Card #${at + 1} of ${siblings.length}`));
		parts.push(on, el("p", "child-cards__hint", "A note can't hold notes of its own. Open its card to see the others."));
	} else {
		parts.push(el("h2", "reader__meta-label", "Cards on this card"));
		if (kids.length) {
			const ol = el("ol", "child-cards__list");
			ol.setAttribute("aria-label", "Cards on this card");
			kids.forEach((c, i) => ol.append(rowEl(c, i, kids.length)));
			parts.push(ol);
		} else parts.push(el("p", "child-cards__empty", "No cards here yet. A card here stays out of your cards and shows only on this one."));
		const add = el("div", "child-cards__actions");
		add.append(button("child-cards__btn", `${sprite("plus")}<span>New card</span>`, { childNew: "" }), button("child-cards__btn", `${sprite("arrow-down-to-line")}<span>Add a card</span>`, { childAdd: "" }));
		parts.push(add);
	}
	parts.push(el("h2", "reader__meta-label", "This card"));
	const own = el("div", "child-cards__actions");
	own.append(button("child-cards__btn", `${sprite("corner-down-right")}<span>Move to…</span>`, { childMoveTo: "" }), button("child-cards__btn", `${sprite("copy")}<span>Copy into…</span>`, { childCopyInto: "" }));
	if (parent) own.append(button("child-cards__btn", `${sprite("arrow-up-from-line")}<span>Take out</span>`, { childTakeOut: "" }));
	parts.push(own);
	pane.replaceChildren(...parts);
	const count = $("#tab-cards-count");
	if (count) count.textContent = kids.length ? String(kids.length) : "";
}
