// Same Space on the home thread: a "space:…" search shows the cards nearest a
// card, closest first, read from the cache (models/space-cache.js), or the
// cards that fit some words ("space: rainy window", asked of the AI). Each
// card says why it's close in small chips at its foot, and a bar over the
// cards holds Only images, the vibe dial, the map and the trail.
import { SPACE_SHOWN, SPACE_WEIGHTS } from "../../config/constants.js";
import { searchNotes } from "../../models/search.js";
import { entryWhy, resort } from "../../models/space-score.js";
import { noteByShort, rowFor } from "../../models/space-cache.js";
import { isPictureCard, parseSpace, withoutSpace } from "../../models/space.js";
import { shortName } from "../../models/on-this-day.js";
import { models, vibeSearch } from "../../services/space/index.js";

// The vibe dial: which threads count most. "mix" is SPACE_WEIGHTS as they are.
export const LEANS = {
	mix: SPACE_WEIGHTS,
	meaning: { meaning: 0.8, look: 0.05, color: 0.02, tags: 0.06, box: 0.04, links: 0.02, time: 0.01 },
	look: { meaning: 0.15, look: 0.65, color: 0.12, tags: 0.03, box: 0.03, links: 0.01, time: 0.01 },
	color: { meaning: 0.1, look: 0.15, color: 0.7, tags: 0.02, box: 0.02, links: 0.005, time: 0.005 },
};
export const LEAN_LABEL = { mix: "Mix", meaning: "Meaning", look: "Look", color: "Color" };

// What the screen is set to, for this visit: the dial, and the cards hopped through.
export const spaceView = { lean: "mix" };

export const WHY_LABEL = { meaning: "Same idea", look: "Looks alike", color: "Same colors", tags: "Same tags", box: "Same box", links: "Linked", time: "Same week" };

const vibes = new Map(); // words -> entries | "pending" | "failed"

function sharedTag(a, b) {
	return (a.tags || []).find((t) => (b.tags || []).includes(t)) || "";
}

/** The label for a reason: "Same tags" says which tag ("#rainy-days"). */
export function whyLabel(k, from, to) {
	if (k === "tags" && from && to) {
		const t = sharedTag(from, to);
		if (t) return `#${t.replace(/\s+/g, "-")}`;
	}
	if (k === "time" && from && to && Math.abs(Date.parse(from.createdAt) - Date.parse(to.createdAt)) > 300 * 86400000) return "This day, another year";
	return WHY_LABEL[k];
}

/**
 * What a "space:…" search shows: { sp, notes, why: Map(note -> labels),
 * start (the card it's near), status } with status "ok", "empty" (nothing
 * near yet), "pending" (the AI is looking), "unplaced" (the card isn't placed
 * yet) or "nomodel" (words need the model). Null when the search isn't one.
 * `redraw` is called when an answer that was pending comes in.
 */
export function spaceResults(q, redraw) {
	const sp = parseSpace(q);
	if (!sp) return null;
	const rest = withoutSpace(q);
	const why = new Map();
	const keep = (notes) => (rest ? searchNotes(notes, rest) : notes);
	if (sp.words) {
		if (!models.text) return { sp, notes: [], why, start: null, status: "nomodel" };
		const got = vibes.get(sp.words);
		if (!got) {
			vibes.set(sp.words, "pending");
			vibeSearch(sp.words, { picturesOnly: false })
				.then((entries) => vibes.set(sp.words, entries))
				.catch(() => vibes.set(sp.words, "failed"))
				.finally(redraw);
		}
		if (!Array.isArray(got)) return { sp, notes: [], why, start: null, status: got === "failed" ? "empty" : "pending" };
		const notes = keep(got.map((e) => noteByShort(e.to)).filter(Boolean)).slice(0, SPACE_SHOWN);
		return { sp, notes, why, start: null, status: notes.length ? "ok" : "empty" };
	}
	const start = noteByShort(sp.id);
	const row = rowFor(sp.id);
	if (!row) return { sp, notes: [], why, start, status: start ? "unplaced" : "empty" };
	const images = sp.images && start && isPictureCard(start);
	const weights = LEANS[spaceView.lean] || SPACE_WEIGHTS;
	let list = (images ? row.images : row.all) || [];
	if (spaceView.lean !== "mix") list = resort(list, weights);
	const byNote = new Map();
	const notes = [];
	for (const e of list) {
		const n = noteByShort(e.to);
		if (!n || n === start) continue;
		byNote.set(n, e);
		notes.push(n);
	}
	const shown = keep(notes).slice(0, SPACE_SHOWN);
	for (const n of shown) why.set(n, entryWhy(byNote.get(n), weights).map((k) => whyLabel(k, start, n)));
	return { sp, notes: shown, why, start, status: shown.length ? "ok" : "empty", images };
}

/** Forgets the AI's answers for words (the cards changed). */
export function forgetVibes() {
	vibes.clear();
}

/** The small "why" chips at a card's foot. */
export function whyEl(labels) {
	const box = document.createElement("div");
	box.className = "space-why";
	for (const l of labels) {
		const c = document.createElement("span");
		c.className = "space-why__chip";
		c.textContent = l;
		box.append(c);
	}
	return box;
}

/** What to say when there's nothing to show. */
export function spaceEmptyText(res) {
	if (res.status === "pending") return "Looking through your space…";
	if (res.status === "nomodel") return "Describing a vibe needs the Same Space model. Download it in Settings > AI.";
	if (res.status === "unplaced") return "This card is still being placed. Try again in a moment.";
	return res.sp.words ? "Nothing in your space fits those words yet." : "Nothing near this card yet.";
}

/**
 * The bar over the cards: what they're near, Only images (a picture card),
 * the vibe dial, the map, and keeping the trail. Taps are handled by
 * controllers/same-space.js through the data- attributes.
 */
export function spaceBarEl(res, trailLength) {
	const bar = document.createElement("div");
	bar.className = "space-bar";
	bar.setAttribute("role", "toolbar");
	bar.setAttribute("aria-label", "Same Space");
	const title = document.createElement("p");
	title.className = "space-bar__title";
	title.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-galaxy" /></svg><span></span>`;
	title.lastElementChild.textContent = res.sp.words ? `Cards that fit “${res.sp.words}”` : res.start ? `Near “${shortName(res.start)}”` : "Same Space";
	bar.append(title);
	const tools = document.createElement("div");
	tools.className = "space-bar__tools";
	if (!res.sp.words && res.start && isPictureCard(res.start)) {
		const t = document.createElement("button");
		t.type = "button";
		t.className = "space-bar__toggle";
		t.dataset.spaceImages = "";
		t.setAttribute("role", "switch");
		t.setAttribute("aria-checked", String(!!res.sp.images));
		t.innerHTML = `<span class="space-bar__switch" aria-hidden="true"><span></span></span><span>Only images</span>`;
		tools.append(t);
	}
	if (!res.sp.words) {
		const dial = document.createElement("div");
		dial.className = "space-bar__dial";
		dial.setAttribute("role", "radiogroup");
		dial.setAttribute("aria-label", "What counts most");
		for (const k of Object.keys(LEANS)) {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "space-bar__lean";
			b.dataset.spaceLean = k;
			b.setAttribute("role", "radio");
			b.setAttribute("aria-checked", String(spaceView.lean === k));
			b.textContent = LEAN_LABEL[k];
			dial.append(b);
		}
		tools.append(dial);
		const map = document.createElement("button");
		map.type = "button";
		map.className = "space-bar__btn";
		map.dataset.spaceMap = "";
		map.setAttribute("aria-label", "Constellation view");
		map.title = "Constellation view";
		map.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-orbit" /></svg>`;
		tools.append(map);
	}
	if (trailLength >= 2) {
		const keep = document.createElement("button");
		keep.type = "button";
		keep.className = "space-bar__btn space-bar__btn--text";
		keep.dataset.spaceKeep = "";
		keep.textContent = "Keep this trail";
		tools.append(keep);
	}
	bar.append(tools);
	return bar;
}
