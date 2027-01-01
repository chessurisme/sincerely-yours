// Same Space on the home thread: a "space:…" search shows the cards nearest a
// card, closest first, read from the cache (models/space-cache.js), or the
// cards that fit some words ("space: rainy window", asked of the AI). Saved
// candidates show immediately, then each lens checks the full local index.
// Controls are hidden on the thread and shown inside the connections map.
import { noted } from "../../models/problems.js";
import { SPACE_MATCH_MIN, SPACE_SHOWN, SPACE_WEIGHTS } from "../../config/constants.js";
import { searchNotes } from "../../models/search.js";
import { resort } from "../../models/space-score.js";
import { feelingsVersion } from "../../models/feelings.js";
import { noteByShort, rowFor } from "../../models/space-cache.js";
import { surpriseWords, whyWords } from "../../models/space-why.js";
import { isPrivate } from "../../models/private-cards.js";
import { isPictureCard, parseSpace, withoutSpace } from "../../models/space.js";
import { shortName } from "../../models/on-this-day.js";
import { TYPE_LABEL } from "../../models/card-types.js";
import { searchType } from "./search.js";
// The controller does the searching (controllers/same-space.js); the view only asks.
let requestVibe = () => {};
let hasModel = () => false;
let requestLens = () => Promise.resolve(null);
export function onVibeSearch(request, ready) { requestVibe = request; hasModel = ready; }
export function onLensSearch(request) { requestLens = request; }
export function setVibeResult(words, result) {
	const old = vibes.get(words);
	vibes.set(words, { got: result === "failed" && Array.isArray(old?.got) ? old.got : result, run: old ? old.run : lensRun });
}

// The vibe dial: which threads count most. "mix" is SPACE_WEIGHTS as they are.
export const LEANS = {
	mix: SPACE_WEIGHTS,
	meaning: { meaning: 0.75, mood: 0.15, look: 0.02, color: 0.01, tags: 0.03, box: 0.02, links: 0.015, time: 0.005 },
	look: { meaning: 0.12, look: 0.6, color: 0.1, mood: 0.12, tags: 0.02, box: 0.02, links: 0.01, time: 0.01 },
	color: { meaning: 0.1, look: 0.1, color: 0.65, mood: 0.1, tags: 0.02, box: 0.02, links: 0.005, time: 0.005 },
	feeling: { meaning: 0.25, look: 0.15, color: 0.1, mood: 0.45, tags: 0.02, box: 0.02, links: 0.005, time: 0.005 },
};
export const LEAN_LABEL = { mix: "Mix", meaning: "Meaning", look: "Look", color: "Color", feeling: "Feeling" };

// What the screen is set to, for this visit: the dial, and the cards hopped through.
export const spaceView = { lean: "mix" };

// Answers are kept with the run they were asked in. When cards change, the run
// moves on and each is asked for again, but the old answer shows until the new one
// comes: going back to the saved shortlist in between shuffled the cards twice.
const vibes = new Map(); // words -> { got: entries | "pending" | "failed", run }
const lenses = new Map(); // card/lens -> { got: { near, surprises } | null, run }; the cached shortlist shows while the worker first searches
const LENSES_KEPT = 30;
// Surprises come after this many of the closest cards, so the first ones are always the closest.
const SURPRISES_AFTER = [3, 8, 13];
let lensRun = 0;
let moodVersion = -1;

/**
 * What a "space:…" search shows: { sp, notes (the card it's near first,
 * then its nearest), start (the card it's near), status } with status "ok", "empty" (nothing
 * near yet), "pending" (the AI is looking), "unplaced" (the card isn't placed
 * yet) or "nomodel" (words need the model). Null when the search isn't one.
 * `redraw` is called when an answer that was pending comes in.
 */
export function spaceResults(q, redraw) {
	if (moodVersion !== feelingsVersion()) { lensRun++; moodVersion = feelingsVersion(); }
	const sp = parseSpace(q);
	if (!sp) return null;
	const rest = withoutSpace(q);
	// Private cards stay out, as in any search, unless it asks for them or starts from one.
	const open = sp.id && isPrivate(noteByShort(sp.id));
	const keep = (notes) => (rest ? searchNotes(notes, rest) : open ? notes : notes.filter((n) => !isPrivate(n)));
	if (sp.words) {
		if (!hasModel()) return { sp, notes: [], start: null, status: "nomodel" };
		const known = vibes.get(sp.words);
		if (!known || known.run !== lensRun) {
			vibes.set(sp.words, { got: Array.isArray(known?.got) ? known.got : "pending", run: lensRun });
			requestVibe(sp.words, redraw);
		}
		const { got } = vibes.get(sp.words);
		if (!Array.isArray(got)) return { sp, notes: [], start: null, status: got === "failed" ? "empty" : "pending" };
		const notes = keep(got.map((e) => noteByShort(e.to)).filter(Boolean)).slice(0, SPACE_SHOWN);
		return { sp, notes, start: null, status: notes.length ? "ok" : "empty" };
	}
	const start = noteByShort(sp.id);
	const row = rowFor(sp.id);
	if (!row) return { sp, notes: [], start, status: start ? "unplaced" : "empty" };
	const images = !!sp.images;
	const weights = LEANS[spaceView.lean] || SPACE_WEIGHTS;
	let surprises = [];
	let list = (images ? row.images : row.all) || [];
	{
		list = resort(list, weights);
		const type = searchType();
		const key = `${sp.id}:${images}:${spaceView.lean}:${type}`;
		if (lenses.get(key)?.run !== lensRun) {
			const run = lensRun;
			const old = lenses.get(key)?.got || null;
			lenses.delete(key); // put back last: the first ones are the oldest
			lenses.set(key, { got: old, run });
			if (lenses.size > LENSES_KEPT) lenses.delete(lenses.keys().next().value);
			requestLens(sp.id, { mix: weights, picturesOnly: images, types: type ? [type] : null })
				.then((found) => { if (run === lensRun) lenses.set(key, { got: found || old, run }); })
				.catch(noted("The closest cards could not be looked up", { part: "Same Space" }))
				.finally(() => { if (run === lensRun) redraw(); });
		}
		const full = lenses.get(key).got;
		if (full) list = full.near;
		if (full && !rest) surprises = full.surprises;
	}
	const why = new Map(); // note -> { words, surprise? }, what shows under its card
	const notes = [];
	for (const e of list) {
		const n = noteByShort(e.to);
		if (!n || n === start || e.s < SPACE_MATCH_MIN || (images && !isPictureCard(n))) continue;
		notes.push(n);
		if (start) why.set(n, { words: whyWords(e, start, n, weights) });
	}
	const near = keep(notes).slice(0, SPACE_SHOWN);
	if (start) {
		const finds = keep(surprises.map((e) => noteByShort(e.to)).filter((n) => n && n !== start && !near.includes(n)));
		finds.forEach((n, i) => {
			if (near.length < SURPRISES_AFTER[i] + i) return;
			near.splice(SURPRISES_AFTER[i] + i, 0, n);
			why.set(n, { words: surpriseWords(start, n), surprise: true });
		});
	}
	// The card Same Space was opened from heads its cards, so what they're
	// near is always in sight. With nothing near it yet, the empty note shows instead.
	const shown = near.length && start && (!images || isPictureCard(start)) ? [start, ...near] : near;
	return { sp, notes: shown, start, status: near.length ? "ok" : "empty", images, why };
}

/** Asks for every answer again when it is next shown (the cards changed). */
export function forgetVibes() {
	lensRun++;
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
	bar.hidden = true;
	bar.setAttribute("role", "toolbar");
	bar.setAttribute("aria-label", "Same Space");
	const title = document.createElement("p");
	title.className = "space-bar__title";
	title.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-galaxy" /></svg><span></span>`;
	title.lastElementChild.textContent = res.sp.words ? `Cards that fit “${res.sp.words}”` : res.start ? `Near “${shortName(res.start)}”` : "Same Space";
	bar.append(title);
	const tools = document.createElement("div");
	tools.className = "space-bar__tools";
	if (!res.sp.words && res.start) {
		const label = document.createElement("label");
		label.className = "space-bar__connect";
		label.textContent = "Connect to";
		const select = document.createElement("select");
		select.dataset.spaceConnect = "";
		select.setAttribute("aria-label", "Connect to");
		const common = ["note", "article", "music", "album", "playlist", "audio", "video", "pdf", "book", "carousel", "canvas"];
		const labels = { note: "Notes", article: "Articles", music: "Music", album: "Albums", playlist: "Playlists", audio: "Recordings", video: "Videos", pdf: "PDFs", book: "Books", carousel: "Carousels", canvas: "Canvases" };
		const option = (value, text) => { const o = document.createElement("option"); o.value = value; o.textContent = text; return o; };
		select.append(option("all", "All cards"), option("photos", "Only photos"));
		for (const kind of common) select.append(option(kind, labels[kind]));
		const more = document.createElement("optgroup"); more.label = "Other card types";
		for (const [kind, text] of Object.entries(TYPE_LABEL)) if (!common.includes(kind) && !["image", "gallery"].includes(kind)) more.append(option(kind, text));
		select.append(more);
		select.value = res.sp.images ? "photos" : searchType() || "all";
		label.append(select); tools.append(label);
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
