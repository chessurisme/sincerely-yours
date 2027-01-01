// The sheets to pick from: cards for an Index, an Index to put inside one, and
// Indexes for a card.
// Beside the sheets that need it: a file that opened them without it got a sheet taller than the window.
import "../styles/components/index-pick.css";
import { placesOf, rootIndexes, SOFT_DEPTH, sortIndexes, tooDeep, wouldLoop } from "../models/index-rules.js";
import { addToIndex, findIndex, removeFromIndex } from "../models/indexes.js";
import { pickMatches } from "../models/card-pick.js";
import { shortId } from "../models/note-links.js";
import { typeIcon } from "../models/card-types.js";
import { cardType } from "../models/note.js";
import { withoutPrivate } from "../models/private-cards.js";
import { state } from "../models/state.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { renderPins } from "../views/pins.js";
import { entryName, openBranch } from "./index-tree.js";
import { markDirty } from "./sync.js";
import { openCreate } from "./index-create.js";
import { changed, countWords, el, FIND_FROM, indexById, plural, redraw, sprite, warnEl } from "./index-parts.js";

/** How many cards the picker lists at once; a search reaches the rest. */
const PICK_SHOWN = 40;

/** Every Index under `index` (its sections, and theirs), without itself. */
function sectionsUnder(index) {
	const byId = indexById();
	const out = new Map();
	const walk = (x) => {
		for (const e of x.entries) {
			const sub = e.kind === "index" && byId.get(e.id);
			if (!sub || out.has(sub.id) || sub.id === index.id) continue;
			out.set(sub.id, sub);
			walk(sub);
		}
	};
	walk(index);
	return [...out.values()];
}

/** A row to tap in a picking list, ticked while `on` ("mixed" when only some of the cards are in). */
function pickRow({ id, icon, label, sub = "", code = "", on }) {
	const li = el("li");
	const b = el("button", "row pick__row index-pick__row");
	b.type = "button";
	b.dataset.pick = id;
	b.setAttribute("aria-pressed", String(on));
	b.innerHTML = `${icon}<span class="row__label"></span>${sprite("check", "icon icon--16 pick__check")}`;
	b.querySelector(".row__label").textContent = label;
	if (code) b.querySelector(".row__label").after(el("span", "index-pick__id", code));
	if (sub) b.querySelector(".row__label").after(el("span", "index-pick__sub", sub));
	li.append(b);
	return li;
}

/** Draws the list again, keeping its scroll and the focus on the row just tapped. */
function redrawPick(ul, draw, id) {
	const top = ul.scrollTop;
	draw();
	ul.scrollTop = top;
	ul.querySelector(`[data-pick="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}

/**
 * Add cards: your cards and nothing else, newest first, ticked where they are in
 * this Index already. A card in one of its sections says which one.
 */
export function openPicker(index, path = "") {
	const wrap = el("div", "index-pick");
	const input = el("input", "name-input index-pick__search");
	Object.assign(input, { type: "search", placeholder: "Search by name, tag or ID", autocomplete: "off" });
	input.setAttribute("aria-label", "Search your cards");
	const ul = el("ul", "rows index-pick__list");
	const more = el("p", "index-pick__more");
	wrap.append(input, ul, more);
	// Newest first, once: a card tapped stays where it is in the list.
	const notes = [...withoutPrivate(state.notes)].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
	const draw = () => {
		const cur = findIndex(index.id);
		if (!cur) return;
		const has = new Set(cur.entries.filter((e) => e.kind === "note").map((e) => e.id));
		const inside = new Map();
		for (const s of sectionsUnder(cur)) for (const e of s.entries) if (e.kind === "note" && !inside.has(e.id)) inside.set(e.id, s.name);
		const found = notes.filter((n) => pickMatches(n, input.value));
		ul.replaceChildren(...found.slice(0, PICK_SHOWN).map((n) => {
			const shown = entryName(n);
			return pickRow({ id: n.id, icon: typeIcon(cardType(n) || "note", "icon icon--16"), label: `${shown.child ? "⤷ " : ""}${shown.name}`, sub: !has.has(n.id) && inside.has(n.id) ? `in ${inside.get(n.id)}` : "", code: shortId(n), on: has.has(n.id) });
		}));
		if (!found.length) ul.append(el("li", "index-page__empty", input.value.trim() ? "No card found." : "You have no cards yet."));
		more.textContent = found.length > PICK_SHOWN ? "Search to find older cards." : "";
	};
	input.addEventListener("input", draw);
	ul.addEventListener("click", async (e) => {
		const b = e.target.closest("[data-pick]");
		if (!b) return;
		const id = b.dataset.pick;
		await (b.getAttribute("aria-pressed") === "true" ? removeFromIndex(index.id, "note", id) : addToIndex(index.id, "note", id));
		markDirty({ now: true });
		redrawPick(ul, draw, id);
	});
	draw();
	if (path) openBranch(path);
	showSheet({ title: `Add cards to ${index.name}`, text: "Tap a card to add it or take it off.", content: wrap, className: "sheet--pick", actions: [{ label: "Done", style: "dark" }] });
	document.addEventListener("sheet:closed", () => redraw(), { once: true });
	setTimeout(() => input.focus(), 350);
}

/** The Indexes that can go inside this one: only ones that sit in no other Index, and never one that would make a loop. */
export const insideChoices = (index) => rootIndexes(state.indexes).filter((x) => x.id !== index.id && !wouldLoop(state.indexes, index.id, x.id));

/** Put an Index inside: the free ones, ticked once they are in, so a slip is one tap to undo. */
export function openInside(index, path = "") {
	const wrap = el("div", "index-pick");
	const ul = el("ul", "rows index-pick__list");
	// The X only hides it: the next deep add shows it again.
	const warn = warnEl("index-pick__warn", "", (box) => (box.hidden = true));
	warn.hidden = true;
	wrap.append(warn, ul);
	const choices = insideChoices(index);
	const draw = () => {
		const cur = findIndex(index.id);
		if (!cur) return;
		const has = new Set(cur.entries.filter((e) => e.kind === "index").map((e) => e.id));
		ul.replaceChildren(...choices.filter((x) => findIndex(x.id)).map((x) => pickRow({ id: x.id, icon: sprite("list-tree"), label: x.name, sub: countWords(x), on: has.has(x.id) })));
	};
	ul.addEventListener("click", async (e) => {
		const b = e.target.closest("[data-pick]");
		if (!b) return;
		const id = b.dataset.pick;
		if (b.getAttribute("aria-pressed") === "true") await removeFromIndex(index.id, "index", id);
		else {
			if (tooDeep(state.indexes, index.id, id)) {
				warn.hidden = false;
				warn.firstChild.textContent = `Added. That makes more than ${SOFT_DEPTH} levels of Indexes, which can be hard to read.`;
			}
			await addToIndex(index.id, "index", id);
		}
		markDirty({ now: true });
		redrawPick(ul, draw, id);
	});
	draw();
	if (path) openBranch(path);
	showSheet({ title: `Put an Index inside ${index.name}`, text: "It becomes a section here, with all its cards. Indexes already inside another one aren't listed.", content: wrap, className: "sheet--pick", actions: [{ label: "Done", style: "dark" }] });
	document.addEventListener("sheet:closed", () => { redraw(); renderPins(); }, { once: true });
}

/**
 * "Add to Index" for one card or many: every Index, ticked where they all are,
 * and where each one sits, so two of the same name can be told apart.
 */
export function chooseIndexes(notes, { onDone = null } = {}) {
	const ids = notes.map((n) => n.id);
	const wrap = el("div", "index-pick");
	const input = el("input", "name-input index-pick__search");
	Object.assign(input, { type: "search", placeholder: "Find an Index", autocomplete: "off" });
	input.setAttribute("aria-label", "Find an Index");
	input.hidden = state.indexes.length < FIND_FROM;
	const ul = el("ul", "rows index-pick__list");
	wrap.append(input, ul);
	const listed = (x) => ids.filter((id) => x.entries.some((e) => e.kind === "note" && e.id === id));
	const draw = () => {
		const q = input.value.trim().toLowerCase();
		ul.replaceChildren(...sortIndexes(state.indexes).filter((x) => !q || x.name.toLowerCase().includes(q)).map((x) => {
			const n = listed(x).length;
			const place = placesOf(state.indexes, x.id)[0];
			return pickRow({ id: x.id, icon: sprite("list-tree"), label: x.name, sub: place ? `in ${place}` : "", on: n === ids.length ? true : n ? "mixed" : false });
		}));
	};
	input.addEventListener("input", draw);
	ul.addEventListener("click", async (e) => {
		const b = e.target.closest("[data-pick]");
		const x = b && findIndex(b.dataset.pick);
		if (!x) return;
		const on = b.getAttribute("aria-pressed") === "true";
		const have = new Set(listed(x));
		// Last first, so the cards keep the order they were given in.
		for (const id of on ? ids : ids.filter((i) => !have.has(i)).reverse()) await (on ? removeFromIndex(x.id, "note", id) : addToIndex(x.id, "note", id));
		changed();
		redrawPick(ul, draw, x.id);
		const what = ids.length > 1 ? `${plural(ids.length, "card")} ` : "";
		toast(on ? `${what ? `${what}taken` : "Taken"} off ${x.name}` : `${what ? `${what}added` : "Added"} to ${x.name}`);
	});
	draw();
	let making = false;
	showSheet({
		title: ids.length > 1 ? `Add ${ids.length} cards to an Index` : "Add to Index",
		text: state.indexes.length ? "A card can be in many Indexes." : "You have no Indexes yet. Make one to start.",
		content: wrap,
		className: "sheet--pick",
		actions: [
			{ label: "New Index", style: "outline", onClick: () => { making = true; openCreate({ withNotes: notes, onDone }); } },
			{ label: "Done", style: "dark", onClick: () => { if (!making) onDone?.(); } },
		],
	});
}
