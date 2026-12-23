// The reader's Cards tab: the cards that sit on this card as its notes
// (models/child-cards.js). At the top a small Quick Note box writes a new one
// (Save, or Focus for the Notepad); an old note from the Note tab, if the card
// has one, waits under it to become a card; then the notes in their order,
// each with a grip to drag it to a new place, its number, name and ID (a tap
// copies it) and a "···"; then Add a card. A card that is itself a note shows
// instead which card it is on and the cards that mention it, with a quiet way
// at the foot to make it a main card (one level only). Moving this card into
// another, copying or taking it out are in the card's "…" menu.
// controllers/reader/child-cards.js listens for the taps.
import { richBox } from "../editor/rich-box.js";
import { allNotesText } from "../../models/annotation-pages.js";
import { childrenOf, isChild, parentOf } from "../../models/child-cards.js";
import { typeIcon } from "../../models/card-types.js";
import { cardType } from "../../models/note.js";
import { backlinks, shortId } from "../../models/note-links.js";
import { articleInFlight } from "../../models/link-fetches.js";
import { isPrivate } from "../../models/private-cards.js";
import { childDrafts, currentReaderNote } from "../../models/reader-session.js";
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

/** A card as a chip: its kind's icon and name; a tap opens it in a new tab. */
function chipEl(n) {
	const hidden = isPrivate(n) && !isPrivate(currentReaderNote());
	const b = button("child-cards__parent", `${typeIcon(cardType(n) || "note", "icon icon--16")}<span></span>`, hidden ? {} : { openNote: n.id });
	b.querySelector("span").textContent = hidden ? "Private card" : shortName(n);
	b.disabled = hidden;
	return b;
}

/** One note's row: grip, "#1", its kind and name, its ID, then "···". */
function rowEl(child, i, count) {
	const li = el("li", "child-cards__row");
	li.dataset.childId = child.id;
	// A link still being read (controllers/link-cards.js) wears a turning ring and can't be opened yet.
	if (articleInFlight.has(child.id)) li.dataset.fetching = articleInFlight.get(child.id);
	const name = shortName(child);
	const grip = button("child-cards__grip", sprite("grip-vertical"), { childGrip: child.id });
	grip.setAttribute("aria-label", `Move ${name}, card ${i + 1} of ${count}. Use the up and down arrows.`);
	grip.title = "Drag to move";
	const open = button("child-cards__open", `<span class="child-cards__num"></span>${typeIcon(cardType(child) || "note", "icon icon--16 child-cards__kind")}<span class="child-cards__name"></span>`, { openNote: child.id });
	open.querySelector(".child-cards__num").textContent = `#${i + 1}`;
	open.querySelector(".child-cards__name").textContent = name;
	open.setAttribute("aria-label", `Card #${i + 1}: ${name}`);
	const id = button("child-cards__id", "", { copyId: shortId(child) });
	id.textContent = shortId(child);
	id.title = "Copy ID";
	id.setAttribute("aria-label", `Copy ID ${shortId(child)}`);
	const more = button("child-cards__more", sprite("ellipsis"), { childMore: child.id });
	more.setAttribute("aria-label", `More for ${name}`);
	more.setAttribute("aria-haspopup", "menu");
	li.append(grip, open, id, more);
	return li;
}

// The Quick Note box is kept between drawings, so words typed stay while the
// list redraws (a note moved, another device's change). It belongs to one card, and
// one with words waits for its card to be opened again (another tab, the pane beside).
let compose = null;
const waiting = new Map(); // card id -> its box, with words not saved yet
function composeEl(cardId) {
	if (compose && compose.dataset.card === cardId) return compose;
	if (compose && childComposeText().trim()) waiting.set(compose.dataset.card, compose);
	compose = waiting.get(cardId) || null;
	waiting.delete(cardId);
	if (compose) return compose;
	compose = el("div", "child-compose");
	compose.dataset.card = cardId;
	const text = el("textarea", "child-compose__text");
	Object.assign(text, { rows: 3, placeholder: "Write a card on this card…" });
	text.id = "child-compose-text";
	text.setAttribute("aria-label", "New card on this card");
	// Focus mode fills this pane with the box and the Notepad's toolbar, the card still beside it;
	// from there the box goes full screen (the Notepad), still saved on this card.
	const focus = button("child-compose__icon", sprite("focus", "icon"), { childFocus: "" });
	focus.setAttribute("aria-label", "Focus mode");
	focus.setAttribute("aria-pressed", "false");
	focus.title = "Focus mode";
	const notepad = button("child-compose__icon child-compose__notepad", sprite("move-diagonal", "icon"), { childNotepad: "" });
	notepad.setAttribute("aria-label", "Full screen, saved on this card");
	notepad.title = "Full screen";
	const save = button("child-compose__icon child-compose__save", sprite("square-plus", "icon"), { childSave: "" });
	save.setAttribute("aria-label", "Save as a card on this card");
	save.title = "Save";
	save.disabled = true;
	const tools = el("div", "child-compose__tools");
	tools.append(notepad, focus, save);
	compose.append(text, tools);
	// The same rich text as Quick Note on Home: it turns into the body editor on first use.
	compose.box = richBox(text, {
		className: "child-compose__rich",
		label: "New card on this card",
		placeholder: "Write a card on this card…",
		onChange: (md) => {
			save.disabled = !md.trim();
			childDrafts[md.trim() ? "add" : "delete"](cardId);
		},
		// The Notepad's toolbar row, shown in focus mode (and while "/" picks a block).
		editor: { dock: true, dockClass: "child-compose__dock" },
	});
	return compose;
}

/** Focus mode on or off: the Quick Note box fills the Cards tab, in this pane only. */
export function setChildFocus(on) {
	if (!compose) return;
	compose.classList.toggle("child-compose--focus", on);
	compose.closest(".notes-pane")?.classList.toggle("notes-pane--focus", on);
	const b = compose.querySelector("[data-child-focus]");
	b.setAttribute("aria-pressed", String(on));
	b.title = on ? "Leave focus mode" : "Focus mode";
	b.setAttribute("aria-label", b.title);
	if (on) compose.box.start().then(() => compose?.box.focus());
}

/** Whether the Quick Note box is in focus mode. */
export const childFocused = () => !!compose?.classList.contains("child-compose--focus");

/** The Quick Note box's words, as Markdown. */
export const childComposeText = () => compose?.box.markdown() || "";

/** Empties the Quick Note box (after a save). */
export function clearChildCompose() {
	if (!compose) return;
	compose.box.clear();
	childDrafts.delete(compose.dataset.card);
	compose.querySelector("[data-child-save]").disabled = true;
}

/** An old note from the Note tab, shown short, with a way to make it a card on this one. */
function oldNoteEl(n) {
	const text = allNotesText(n).trim();
	if (!text) return null;
	const box = el("section", "child-old");
	box.setAttribute("aria-labelledby", "child-old-title");
	const title = el("h2", "reader__meta-label", "Your old note");
	title.id = "child-old-title";
	const plain = text
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
		.replace(/^[#>*\-\s]+|\[[ xX]\]\s*/gm, "")
		.replace(/\n{2,}/g, "\n")
		.trim();
	const body = el("p", "child-old__text", plain.length > 220 ? `${plain.slice(0, 219)}…` : plain);
	const turn = button("child-cards__btn", `${sprite("file-output")}<span>Turn into a card</span>`, { childOldTurn: "" });
	box.append(title, body, turn);
	return box;
}

/** The Cards tab for card `n`. */
export function fillChildCards(n) {
	const pane = $("#reader-child-cards");
	if (!pane || !n) return;
	const parts = [];
	const parent = parentOf(state.notes, n);
	const kids = isChild(n) && parent ? [] : childrenOf(state.notes, n.id);
	if (parent) {
		// Like Details: a small label over each group, the cards as chips a tap opens.
		const ofHead = el("h2", "reader__meta-label", "Card of");
		const on = el("p", "child-cards__on");
		on.append(chipEl(parent));
		const siblings = childrenOf(state.notes, parent.id);
		const at = siblings.findIndex((c) => c.id === n.id);
		if (at >= 0) on.append(el("span", "child-cards__place", `Card #${at + 1} of ${siblings.length}`));
		parts.push(ofHead, on);
		const linked = backlinks(n);
		parts.push(el("h2", "reader__meta-label", "Mentioned in"));
		if (linked.length) {
			const list = el("p", "child-cards__on");
			linked.forEach((x) => list.append(chipEl(x)));
			parts.push(list);
		} else parts.push(el("p", "child-cards__empty", "No card links here yet."));
		const old = oldNoteEl(n);
		if (old) parts.push(old);
		// Quiet, at the very foot: why there is no list here, and the way out.
		const foot = el("p", "child-cards__foot", "A nested card cannot contain another card. If you want this card to stand on its own, ");
		const main = button("child-cards__link", "", { childMakeMain: "" });
		main.textContent = "make it a main card";
		foot.append(main, ".");
		parts.push(foot);
	} else {
		parts.push(composeEl(n.id));
		const old = oldNoteEl(n);
		if (old) parts.push(old);
		const head = el("h2", "reader__meta-label", "Cards on this card");
		head.id = "child-cards-title";
		parts.push(head);
		if (kids.length) {
			const ol = el("ol", "child-cards__list");
			ol.setAttribute("aria-labelledby", "child-cards-title");
			kids.forEach((c, i) => ol.append(rowEl(c, i, kids.length)));
			parts.push(ol);
		} else parts.push(el("p", "child-cards__empty", "No cards here yet. A card here stays out of your cards and shows only on this one."));
		const add = el("div", "child-cards__actions");
		add.append(button("child-cards__btn", `${sprite("arrow-down-to-line")}<span>Add a card</span>`, { childAdd: "" }));
		parts.push(add);
	}
	pane.classList.toggle("child-cards--nested", !!parent);
	pane.replaceChildren(...parts);
	// Focus mode belongs to the box: another card's tab (a new box) starts without it.
	$("#pane-cards")?.classList.toggle("notes-pane--focus", !parent && childFocused());
	const count = $("#tab-cards-count");
	if (count) count.textContent = kids.length ? String(kids.length) : "";
}
