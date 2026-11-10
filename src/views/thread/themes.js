// Themes: groups found in what's saved (a tag many cards share, a kind of
// card, a feeling, a month, a site), offered between the cards once there
// are enough of them (models/door.js: findThemes). A tap searches for the
// group; over what it finds, a bar offers to make it a box on the shelf.
//
// The groups are picked at random once a visit, so the same ones stay while
// the app is open and new ones turn up next time.
import { findThemes } from "../../models/door.js";
import { cardEmotions } from "../../models/feelings.js";
import { cardType } from "../../models/note.js";
import { state } from "../../models/state.js";
import { imageEl } from "../cards/media.js";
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

// The themes found, kept while the notes and the boxes stay the same.
let kept = null;

/** The themes for now (none below THEME_MIN_CARDS cards). */
export function themes() {
	if (kept && kept.notes === state.notes && kept.boxes === state.boxes) return kept.list;
	const list = findThemes(state.notes, {
		rand: seeded(seed()),
		typeOf: cardType,
		typeLabel: typePlural,
		emotionsOf: cardEmotions,
		coverOf,
		taken: new Set(state.boxes.map((b) => b.name.toLowerCase())),
	});
	kept = { notes: state.notes, boxes: state.boxes, list };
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

/** The row of themes for the thread, or null when there are none. */
export function themesEl() {
	const list = themes();
	if (list.length < 3) return null;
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
		if (t.cover) b.append(imageEl({ src: t.cover, alt: "" }, "theme__cover"));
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
	box.append(head, row);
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
 * The bar over a theme's cards: its name, how many, and "Make it a box".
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
	btn.dataset.themeBox = opened.key;
	btn.textContent = "Make it a box";
	bar.append(text, btn);
	return bar;
}
