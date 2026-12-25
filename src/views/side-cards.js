// The cards in the side panel, under the pinned ones: every card, the latest
// first, in groups by when it was last written in (Today, Yesterday, the
// last 7 days, the last 30, then by month), like a list of chats. Each row is
// a link to the card, led by a small gray icon of its kind (models/card-types.js),
// and a "…" for its menu (controllers/card-menu.js).
//
// Only the first rows are drawn; more come as the list scrolls near its end.
// It's drawn only while the panel shows (a phone's drawer open, a computer's
// panel not folded away), and again only when the cards have changed.
import { shortName } from "../models/on-this-day.js";
import { typeIcon } from "../models/card-types.js";
import { activityAt, byActivity, cardType } from "../models/note.js";
import { shownCards } from "../models/private-cards.js";
import { state } from "../models/state.js";
import { $ } from "./dom.js";
import { computer } from "./media-queries.js";
import { drawerOpen } from "./side.js";

const STEP = 60;
const group = $("#side-cards-group");
const list = $("#side-cards");
const root = document.documentElement;

let drawnFor = null; // the state.notes array last drawn
let shown = STEP;
let sorted = [];

/** One row: the card's kind and name (a link), and its "…". The pinned list uses it too. */
export function cardRow(n) {
	const li = document.createElement("li");
	li.className = "side__row";
	li.dataset.cardRow = n.id;
	const name = shortName(n);
	const b = document.createElement("button");
	b.type = "button";
	b.className = "side__link";
	b.dataset.nav = `note/${n.id}`;
	b.dataset.sidePath = `note/${n.id}`;
	// The kind's icon stays quiet (gray, small) so the names still lead.
	b.innerHTML = typeIcon(cardType(n) || "note", "side__kind");
	const label = document.createElement("span");
	label.className = "side__title";
	label.textContent = name;
	b.append(label);
	const more = document.createElement("button");
	more.type = "button";
	more.className = "side__more";
	more.dataset.cardMore = "";
	more.setAttribute("aria-label", `More for ${name}`);
	more.setAttribute("aria-haspopup", "menu");
	more.setAttribute("aria-expanded", "false");
	more.title = "More";
	more.innerHTML = '<svg class="icon icon--16" aria-hidden="true"><use href="#i-ellipsis" /></svg>';
	li.append(b, more);
	return li;
}

const DAY = 864e5;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Which group a card goes in, by when it was last written in. */
export function groupOf(at, now = new Date()) {
	const t = new Date(at).getTime();
	const today = startOfDay(now);
	if (t >= today) return "Today";
	if (t >= today - DAY) return "Yesterday";
	if (t >= today - 7 * DAY) return "Previous 7 days";
	if (t >= today - 30 * DAY) return "Previous 30 days";
	const d = new Date(at);
	return d.toLocaleDateString(undefined, { month: "long", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

function heading(text) {
	const li = document.createElement("li");
	li.className = "side__when";
	li.textContent = text;
	return li;
}

function rowsFrom(from, to, lastGroup) {
	const out = [];
	const now = new Date();
	let current = lastGroup;
	for (const n of sorted.slice(from, to)) {
		const g = groupOf(activityAt(n), now);
		if (g !== current) {
			out.push(heading(g));
			current = g;
		}
		out.push(cardRow(n));
	}
	return { rows: out, last: current };
}

// More rows as the end of the list comes near.
let lastGroup = "";
const more = typeof IntersectionObserver === "function"
	? new IntersectionObserver((entries) => {
		if (!entries.some((e) => e.isIntersecting) || shown >= sorted.length) return;
		const { rows, last } = rowsFrom(shown, shown + STEP, lastGroup);
		lastGroup = last;
		shown += STEP;
		list.querySelector(".side__end")?.remove();
		list.append(...rows, endMark());
	}, { rootMargin: "300px" })
	: null;

function endMark() {
	const li = document.createElement("li");
	li.className = "side__end";
	li.setAttribute("aria-hidden", "true");
	if (shown < sorted.length) more?.observe(li);
	return li;
}

/** Whether the panel can be seen: a phone's drawer open, or a computer's panel not folded away. */
export const sideShown = () => (computer.matches ? !root.classList.contains("side-folded") : drawerOpen());

/** Draws the list, if the panel shows and the cards changed since it was last drawn. */
export function drawSideCards() {
	if (!sideShown() || drawnFor === state.notes) return;
	drawnFor = state.notes;
	// Private cards stay out of the list (models/private-cards.js), and notes stay on their card.
	sorted = shownCards(state.notes).slice().sort(byActivity);
	group.hidden = !sorted.length;
	shown = Math.max(shown, STEP);
	const { rows, last } = rowsFrom(0, shown, "");
	lastGroup = last;
	more?.disconnect();
	list.replaceChildren(...rows, endMark());
}

/** Types a new title in place of a row's name. `done(title)` gets the words, or null if left as it was. */
export function renameRow(row, current, done) {
	const link = row.querySelector(".side__link");
	const input = document.createElement("input");
	input.className = "side__rename";
	input.type = "text";
	input.value = current;
	input.maxLength = 300;
	input.setAttribute("aria-label", "New title");
	link.hidden = true;
	row.insertBefore(input, link);
	input.focus();
	input.select();
	let finished = false;
	const finish = (keep) => {
		if (finished) return;
		finished = true;
		const value = input.value;
		input.remove();
		link.hidden = false;
		if (keep && value.trim() !== current.trim()) {
			const label = link.querySelector(".side__title");
			label.textContent = value.trim() || label.textContent;
			done(value);
		} else done(null);
		link.focus({ preventScroll: true });
	};
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			finish(true);
		} else if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			finish(false);
		}
	});
	input.addEventListener("blur", () => finish(true));
}
