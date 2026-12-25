// Themes: groups found in what's saved (a tag many cards share, a kind of
// card, a feeling, a month, a site), offered in the middle of the cards: a
// row of them after every fifty cards scrolled past, new groups each time
// (models/door.js: findThemes; views/thread/thread.js puts them in). A tap searches for the
// group; over what it finds, a bar offers to make it an Index.
//
// The groups are picked at random once a visit, so the same ones stay while
// the app is open and new ones turn up next time.
import { findThemes, THEMES_EVERY, THEMES_SHOWN } from "../../models/door.js";
import { cardEmotions } from "../../models/feelings.js";
import { cardType } from "../../models/note.js";
import { state } from "../../models/state.js";
import { imageEl } from "../cards/media.js";
import { reduceMotion } from "../media-queries.js";
import { typePlural } from "./search-suggest.js";

const SEED_KEY = "sy-themes-seed";

/** A small, steady random number maker: the same seed, the same numbers. */
function seeded(seed) {
	let s = seed >>> 0 || 1;
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0;
		return s / 2 ** 32;
	};
}

function seed({ fresh = false } = {}) {
	let n = NaN;
	try {
		n = fresh ? NaN : Number(sessionStorage.getItem(SEED_KEY) || NaN);
	} catch (_) {
		/* no session storage */
	}
	if (!Number.isFinite(n)) {
		n = Math.floor(Math.random() * 2 ** 31);
		try {
			sessionStorage.setItem(SEED_KEY, String(n));
		} catch (_) {
			/* a new mix each time is fine */
		}
	}
	return n;
}

// A picture a theme's tile can show: a link's cover that is a real address.
const coverOf = (n) => (n.article && typeof n.article.image === "string" && /^(https?:|data:image\/|blob:)/.test(n.article.image) ? n.article.image : "");

// The themes found, kept while the notes and the Indexes stay the same.
let kept = null;

/** The themes for now (none below THEME_MIN_CARDS cards). */
export function themes() {
	if (kept && kept.notes === state.notes && kept.indexes === state.indexes) return kept.list;
	const list = findThemes(state.notes, {
		rand: seeded(seed()),
		typeOf: cardType,
		typeLabel: typePlural,
		emotionsOf: cardEmotions,
		coverOf,
		taken: new Set(state.indexes.map((x) => x.name.toLowerCase())),
		// A row for every THEMES_EVERY cards there are to scroll past.
		rows: Math.max(1, Math.floor(state.notes.length / THEMES_EVERY)),
	});
	kept = { notes: state.notes, indexes: state.indexes, list };
	return list;
}

/** Picks the groups again (Developer settings). */
export function reshuffleThemes() {
	seed({ fresh: true });
	kept = null;
}

// A tint for a tile with no picture, steady for its name.
const TINTS = ["#8a6f5a", "#5a7f8a", "#7a6a94", "#5f8a6a", "#94705f", "#6a7594"];
const tintFor = (key) => TINTS[[...key].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % TINTS.length];

// The row's look comes with the first row (the opening style is near its size
// limit). Till then a row stays hidden: bare, its pictures would be full size.
let styled = null;
let ready = false;
function showStyled(box) {
	if (ready) return;
	box.hidden = true;
	styled ||= import("../../styles/home/themes.css").then(() => (ready = true)).catch(() => (styled = null));
	styled.then((ok) => (box.hidden = !ok));
}

// The moving glass behind the tiles: four colored lights, then five shapes.
function glassEl() {
	const glass = document.createElement("div");
	glass.className = "themes__glass";
	glass.setAttribute("aria-hidden", "true");
	for (const kind of ["light", "light", "light", "light", "shape", "shape", "shape", "shape", "shape"]) {
		const el = document.createElement("i");
		el.className = `themes__${kind}`;
		glass.append(el);
	}
	return glass;
}

// A mouse has no easy way to scroll sideways: two arrows move the row along by
// what shows. The first and last tiles being in view say when an end is reached.
function arrowsEl(row) {
	const box = document.createElement("div");
	box.className = "themes__arrows";
	const arrow = (dir, name, icon) => {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "themes__arrow";
		b.setAttribute("aria-label", name);
		b.innerHTML = `<svg class="icon icon--20" aria-hidden="true"><use href="#i-${icon}" /></svg>`;
		b.addEventListener("click", () => row.scrollBy({ left: dir * row.clientWidth * 0.8, behavior: reduceMotion.matches ? "instant" : "smooth" }));
		box.append(b);
		return b;
	};
	const back = arrow(-1, "Scroll groups left", "chevron-left");
	const on = arrow(1, "Scroll groups right", "chevron-right");
	const ends = new Map([[row.firstElementChild, back], [row.lastElementChild, on]]);
	// aria-disabled, not disabled: the arrow just pressed keeps the keyboard's place.
	const seen = new IntersectionObserver((entries) => {
		for (const e of entries) ends.get(e.target).setAttribute("aria-disabled", String(e.intersectionRatio > 0.95));
		box.hidden = [back, on].every((b) => b.getAttribute("aria-disabled") === "true");
	}, { root: row, threshold: 0.95 });
	for (const tile of ends.keys()) seen.observe(tile);
	return box;
}

/**
 * A row of themes for the thread: the `round`th (0 first), each with groups
 * of its own while there are enough, or null when there are too few to show.
 */
export function themesEl(round = 0) {
	// When every group has had its row, they come round again (a long scroll
	// keeps meeting them), starting from where the last row stopped.
	const all = themes();
	if (all.length < 3) return null;
	const from = (round * THEMES_SHOWN) % all.length;
	const list = [...all.slice(from), ...all.slice(0, from)].slice(0, THEMES_SHOWN);
	const box = document.createElement("section");
	box.className = "themes";
	box.setAttribute("aria-label", "Found in your cards");
	const head = document.createElement("h2");
	head.className = "themes__title";
	head.textContent = "Found in your cards";
	const row = document.createElement("div");
	row.className = "themes__list";
	for (const t of list) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "theme";
		b.dataset.theme = t.key;
		b.style.setProperty("--theme-tint", tintFor(t.key));
		const face = document.createElement("span");
		face.className = "theme__face";
		if (t.cover) face.append(imageEl({ src: t.cover, alt: "" }, "theme__cover"));
		b.append(face);
		const label = document.createElement("span");
		label.className = "theme__label";
		label.textContent = t.label;
		const count = document.createElement("span");
		count.className = "theme__count";
		count.textContent = `${t.count} cards`;
		label.append(count);
		b.append(label);
		row.append(b);
	}
	const body = document.createElement("div");
	body.className = "themes__body";
	const top = document.createElement("div");
	top.className = "themes__top";
	top.append(head, arrowsEl(row));
	body.append(top, row);
	box.append(glassEl(), body);
	showStyled(box);
	return box;
}

// The theme whose cards are on show (its search is the one in the box), or null.
let opened = null;
export const openedTheme = () => opened;
export function setOpenedTheme(key) {
	opened = key ? themes().find((t) => t.key === key) || null : null;
	return opened;
}

/**
 * The bar over a theme's cards: its name, how many, and "Make it an Index".
 * Null unless the search on show is that theme's own.
 */
export function themeBarEl(query, count) {
	if (!opened || opened.query.toLowerCase() !== query.trim().toLowerCase()) {
		opened = null;
		return null;
	}
	const bar = document.createElement("div");
	bar.className = "theme-bar";
	const text = document.createElement("p");
	text.className = "theme-bar__text";
	const name = document.createElement("strong");
	name.textContent = opened.label;
	text.append(name, ` · ${count} card${count === 1 ? "" : "s"}`);
	const btn = document.createElement("button");
	btn.type = "button";
	btn.className = "theme-bar__btn";
	btn.dataset.themeIndex = opened.key;
	btn.textContent = "Make it an Index";
	bar.append(text, btn);
	return bar;
}
