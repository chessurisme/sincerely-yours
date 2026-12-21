// Child cards (models/child-cards.js): moving a card into another as one of
// its notes, copying it there, taking it out, putting a card's notes in a new
// order, and the sheets that pick where. The reader's Cards tab
// (views/reader/child-cards.js) and the card menus call these.
import { HAS_NOTES, canCopyInto, canMoveInto, childrenOf, copyIntoCard, hasChildren, intoCard, isChild, outOfCard, parentOf, reorderChildren } from "../models/child-cards.js";
import { FIRST_PAGE, allNotesText, notePages, withPageBody, withoutPage } from "../models/annotation-pages.js";
import { typeIcon } from "../models/card-types.js";
import { db, uid } from "../models/db.js";
import { cardType } from "../models/note.js";
import { shortId } from "../models/note-links.js";
import { titleFromHeading } from "../models/note-title.js";
import { shortName } from "../models/on-this-day.js";
import { dayKey } from "../utils/dates.js";
import { shownCards } from "../models/private-cards.js";
import { state } from "../models/state.js";
import { haptic } from "../utils/haptics.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";

const el = (tag, cls, text) => {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
};
const current = (id) => state.notes.find((n) => n.id === id) || null;

/** Saves changed cards in one commit, then tells the app. */
async function saveCards(list) {
	if (!list.length) return [];
	const put = list.map((note) => ({ note, base: current(note.id) }));
	const saved = await db.commit({ put }, { source: "save" });
	const ids = new Set(saved.map((n) => n.id));
	state.notes = [...saved, ...state.notes.filter((n) => !ids.has(n.id))].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
	renderThread({ keepScroll: true });
	markDirty({ now: true });
	document.dispatchEvent(new CustomEvent("sy-child-cards"));
	return saved;
}

/** Moves a card in as a note on `parentId`. Says why not, when it can't. */
export async function moveCardInto(card, parentId) {
	const check = canMoveInto(state.notes, card.id, parentId);
	if (!check.ok) {
		toast(check.why, 5000);
		return false;
	}
	const now = new Date().toISOString();
	await saveCards([intoCard(state.notes, current(card.id) || card, parentId, now)]);
	haptic("tap");
	toast(`Moved into “${shortName(current(parentId))}”`);
	return true;
}

/** A copy of the card goes in as a note on `parentId`; the card stays where it is. */
export async function copyCardInto(card, parentId) {
	const check = canCopyInto(state.notes, parentId);
	if (!check.ok) {
		toast(check.why, 5000);
		return null;
	}
	const now = new Date().toISOString();
	const [copy] = await saveCards([copyIntoCard(state.notes, current(card.id) || card, parentId, uid(), now)]);
	toast(`Copied into “${shortName(current(parentId))}”`);
	return copy;
}

/** The note becomes a card of its own again. */
export async function takeCardOut(card) {
	if (!isChild(card)) return;
	await saveCards([outOfCard(current(card.id) || card, new Date().toISOString())]);
	toast("Now a card of its own");
}

/** Puts note `id` at place `to` (0 is first) among its card's notes. */
export async function moveNoteTo(parentId, id, to) {
	const changed = reorderChildren(state.notes, parentId, id, to, new Date().toISOString());
	await saveCards(changed);
}

/** Every note on a card becomes a card of its own (deleting a card, keeping its notes). */
export async function releaseNotes(parentId) {
	await releaseCards(childrenOf(state.notes, parentId));
}

/** These notes become cards of their own (deleting many cards, keeping the notes left behind). */
export async function releaseCards(list) {
	const now = new Date().toISOString();
	await saveCards(list.map((c) => outOfCard(current(c.id) || c, now)));
}

/** Notes taken off a card that came back (Undo after a delete) go onto it again, in the order they had. */
export async function putBack(kids) {
	const now = new Date().toISOString();
	let notes = state.notes;
	const back = [];
	for (const kid of kids) {
		const cur = current(kid.id);
		// Gone meanwhile, or put on another card: left as it is.
		if (!cur || isChild(cur) || !canMoveInto(notes, kid.id, kid.parentId).ok) continue;
		const card = intoCard(notes, cur, kid.parentId, now);
		notes = notes.map((n) => (n.id === card.id ? card : n));
		back.push(card);
	}
	await saveCards(back);
}

/** A new card with `body`, written straight onto card `parentId` (the Cards tab's Quick Note box). */
export async function writeCardOn(parentId, body) {
	const parent = current(parentId);
	if (!parent || !body.trim() || !canCopyInto(state.notes, parentId).ok) return null;
	const at = new Date();
	const now = at.toISOString();
	const { title, body: words } = titleFromHeading({ title: "", body: body.trim() });
	const card = intoCard(state.notes, { id: uid(), title, body: words, createdAt: now, updatedAt: now, dayKey: dayKey(at) }, parentId, now);
	const [saved] = await saveCards([card]);
	haptic("success");
	toast(`Saved on “${shortName(parent)}”`);
	return saved;
}

/**
 * An old note from the Note tab becomes a card on this one: its words move
 * into the new card, and the old note is emptied (marked, so a sync doesn't
 * bring it back), in one commit.
 */
export async function oldNoteToCard(n) {
	const base = current(n.id) || n;
	const body = allNotesText(base).trim();
	if (!body) return null;
	const at = new Date();
	const now = at.toISOString();
	// A note's own old note goes onto its card: one level only.
	const parentId = isChild(base) ? base.parentId : base.id;
	const { title, body: words } = titleFromHeading({ title: "", body });
	const card = intoCard(state.notes, { id: uid(), title, body: words, createdAt: now, updatedAt: now, dayKey: dayKey(at) }, parentId, now);
	let cleared = base;
	for (const page of notePages(base).slice(1)) cleared = withoutPage(cleared, page.id, now);
	cleared = { ...withPageBody(cleared, FIRST_PAGE, "", now), updatedAt: now };
	const saved = await saveCards([cleared, card]);
	haptic("success");
	toast("Your old note is now a card on this one");
	return saved.find((x) => x.id === base.id) || null;
}

/** The note `n`'s card, as the reader's Cards tab and the search name it. */
export const cardOf = (n) => parentOf(state.notes, n);

/**
 * A sheet that lists cards to pick from. `filter(n)` says which can be
 * picked; `onPick(n)` runs on a tap and the sheet closes.
 */
function pickCard({ title, text, filter, onPick, empty = "Nothing found." }) {
	const wrap = el("div", "index-pick child-pick");
	const input = el("input", "name-input index-pick__search");
	Object.assign(input, { type: "search", placeholder: "Search cards", autocomplete: "off" });
	input.setAttribute("aria-label", "Search cards");
	const ul = el("ul", "rows index-pick__list");
	wrap.append(input, ul);
	const draw = () => {
		const q = input.value.trim().toLowerCase();
		const rows = [];
		for (const n of shownCards(state.notes)) {
			if (rows.length >= 40) break;
			if (!filter(n)) continue;
			const name = shortName(n);
			if (q && !name.toLowerCase().includes(q) && !shortId(n).startsWith(q.replace(/^#/, "")) && !(n.tags || []).some((t) => t.includes(q.replace(/^#/, "")))) continue;
			const li = el("li");
			const b = el("button", "row box-pick__row");
			b.type = "button";
			b.dataset.pick = n.id;
			b.innerHTML = `${typeIcon(cardType(n) || "note", "icon icon--16")}<span class="row__label"></span><span class="child-pick__id"></span>`;
			b.querySelector(".row__label").textContent = name;
			b.querySelector(".child-pick__id").textContent = shortId(n);
			li.append(b);
			rows.push(li);
		}
		ul.replaceChildren(...rows);
		if (!rows.length) ul.append(el("li", "index-page__empty", empty));
	};
	input.addEventListener("input", draw);
	ul.addEventListener("click", (e) => {
		const b = e.target.closest("[data-pick]");
		const n = b && current(b.dataset.pick);
		if (!n) return;
		hideSheet();
		onPick(n);
	});
	draw();
	showSheet({ title, text, content: wrap, actions: [{ label: "Cancel", style: "white" }] });
	setTimeout(() => input.focus(), 350);
}

/** "Move to…": pick the card this one goes inside. */
export function chooseMoveTo(card) {
	if (hasChildren(state.notes, card.id)) {
		toast(HAS_NOTES, 5000);
		return;
	}
	pickCard({
		title: "Move to…",
		text: "Pick the card this one goes inside. It shows in that card's Cards tab, not among your cards.",
		filter: (n) => n.id !== card.id && n.id !== card.parentId,
		onPick: (n) => moveCardInto(card, n.id),
	});
}

/** "Copy into…": pick the card a copy goes inside. */
export function chooseCopyInto(card) {
	pickCard({
		title: "Copy into…",
		text: "A copy goes inside the card you pick. This card stays where it is.",
		filter: (n) => n.id !== card.id,
		onPick: (n) => copyCardInto(card, n.id),
	});
}

/** "Add a card": pick a card to move inside `parent`. */
export function chooseCardFor(parent) {
	pickCard({
		title: `Add to “${shortName(parent)}”`,
		text: "Pick a card to move inside this one. A card that has notes of its own can't go in.",
		filter: (n) => n.id !== parent.id && !hasChildren(state.notes, n.id),
		onPick: (n) => moveCardInto(n, parent.id),
	});
}

/**
 * Deleting a card that has notes asks what happens to them. Keeping them
 * (the first choice) makes each a card of its own; the other choice sends
 * them to the Trash with it. `trash(cards, { released })` does the deleting;
 * `released` are the notes kept, as they were, so Undo can put them back.
 */
export function askAboutNotes(card, trash) {
	const kids = childrenOf(state.notes, card.id);
	const count = `${kids.length} note${kids.length === 1 ? "" : "s"}`;
	showSheet({
		tone: "danger",
		title: "Move to Trash",
		text: `This card has ${count}. Keep them as cards of their own, or send them to the Trash with it? You can bring back anything in the Trash for 30 days.`,
		actions: [
			{
				label: `Keep ${count} as cards`,
				style: "dark",
				onClick: async () => {
					await releaseNotes(card.id);
					await trash([current(card.id) || card], { released: kids });
				},
			},
			{ label: `Delete ${count} too`, style: "ghost", onClick: () => trash([current(card.id) || card, ...childrenOf(state.notes, card.id)]) },
			{ label: "Cancel", style: "white" },
		],
	});
}

