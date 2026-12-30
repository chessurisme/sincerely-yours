// Small pieces every Index page, sheet and menu uses: the page's own boxes, words
// and icons, a warning, and saving with the page drawn again.
import { cardsUnder, liveEntries } from "../models/index-rules.js";
import { state } from "../models/state.js";
import { renderPins } from "../views/pins.js";
import { $ } from "../views/dom.js";
import { markDirty } from "./sync.js";

export const listEl = $("#index-list");
export const detailEl = $("#index-detail");

/** With more Indexes than this, the list gets a box to find one by name. */
export const FIND_FROM = 8;

export const sprite = (name, cls = "icon icon--16") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}" /></svg>`;
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const shortDay = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
export const el = (tag, cls, text) => {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
};
export const noteById = () => new Map(state.notes.map((n) => [n.id, n]));
export const indexById = () => new Map(state.indexes.map((x) => [x.id, x]));

/** Buttons to choose a view, the one in use pressed: `views` is [[id, icon, name]]. */
export function viewButtons(views, now, onPick, label) {
	const group = el("div", "index-view");
	group.setAttribute("role", "group");
	group.setAttribute("aria-label", label);
	for (const [view, icon, name] of views) {
		const b = el("button", "index-view__btn");
		b.type = "button";
		b.innerHTML = sprite(icon);
		b.title = name;
		b.setAttribute("aria-label", name);
		b.setAttribute("aria-pressed", String(view === now));
		b.addEventListener("click", () => view !== now && onPick(view));
		group.append(b);
	}
	return group;
}

/** What an Index holds, in words: "12 cards · 2 sections". */
export function countWords(index) {
	const live = liveEntries(index, noteById(), indexById());
	// Every card it reaches, in its sections too, each once.
	const cards = cardsUnder(state.indexes, index.id, new Set(state.notes.map((n) => n.id))).size;
	const subs = live.filter((e) => e.kind === "index").length;
	return [plural(cards, "card"), ...(subs ? [plural(subs, "section")] : [])].join(" · ");
}

/** Saved, sent up on the next sync, and the open page drawn again. */
export function changed() {
	markDirty({ now: true });
	redraw();
	// Pinned Indexes show in the side panel.
	renderPins();
}

// The page's own file draws it (controllers/indexes.js), so the sheets and menus can ask without importing it back.
let drawPage = () => {};
export function onRedraw(fn) {
	drawPage = fn;
}
/** Draws the open Index page again, if one is open. */
export function redraw() {
	drawPage();
}

/** A warning with an X: closing it is the person saying they know. `onClose` takes it away (it is only taken off the page by default). */
export function warnEl(cls, text, onClose) {
	const box = el("div", `index-warn ${cls}`);
	box.setAttribute("role", "note");
	box.append(el("p", "index-warn__text", text));
	const x = el("button", "index-warn__close");
	x.type = "button";
	x.innerHTML = sprite("x");
	x.setAttribute("aria-label", "Close this warning");
	x.addEventListener("click", () => (onClose ? onClose(box) : box.remove()));
	box.append(x);
	return box;
}
