// Same Space: the rainbow button under a card's calls to action in the
// reader, "Same Space" in a card's menu (long press, right-click), and what
// they open: a search ("space:3f2a9c1d") whose rainbow chip says Same Space,
// showing the cards nearest that card. Also its floating connections control,
// the map's lenses, keeping the trail, the 50-card rule and
// the lost star's ×.
import { report } from "../models/problems.js";
import { SPACE_MIN_CARDS } from "../config/constants.js";
import { db } from "../models/db.js";
import { shortId } from "../models/note-links.js";
import { shortName } from "../models/on-this-day.js";
import { currentReaderNote } from "../models/reader-session.js";
import { createIndex, freeIndexName } from "../models/indexes.js";
import { listsFor, onCacheChange, rowFor } from "../models/space-cache.js";
import { cardsToGo, isPictureCard, parseSpace, spaceReady } from "../models/space.js";
import { state } from "../models/state.js";
import { models, relatedAndSurprises, vibeSearch } from "../services/space/index.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { home } from "../views/elements.js";
import { hideLostStar } from "../views/thread/lost-star.js";
import { searchSpace } from "../views/thread/search.js";
import { forgetVibes, spaceView, onLensSearch, onVibeSearch, setVibeResult } from "../views/thread/space.js";
import { refreshLostStar, renderThread } from "../views/thread/thread.js";
import { go, parseHash } from "./route.js";
import { openSpaceSearch, showSearch } from "./search.js";
import { placeNow } from "./space-indexer.js";
import { markDirty } from "./sync.js";

/** Whether Same Space is open (50 cards or more), for the button and menu item to look faded or not. */
export const spaceOpen = () => spaceReady(state.notes.length);

function showLocked() {
	const have = state.notes.length;
	const togo = cardsToGo(have);
	const content = document.createElement("div");
	content.className = "space-locked";
	const text = document.createElement("p");
	text.className = "sheet__text";
	text.textContent = `You have ${have}. Save ${togo} more and your cards start finding each other.`;
	const bar = document.createElement("div");
	bar.className = "space-locked__bar";
	bar.setAttribute("role", "progressbar");
	bar.setAttribute("aria-valuemin", "0");
	bar.setAttribute("aria-valuemax", String(SPACE_MIN_CARDS));
	bar.setAttribute("aria-valuenow", String(have));
	bar.innerHTML = `<span class="space-locked__fill space-fill"></span>`;
	bar.firstElementChild.style.width = `${Math.round((have / SPACE_MIN_CARDS) * 100)}%`;
	const count = document.createElement("p");
	count.className = "space-locked__count";
	count.textContent = `${have} of ${SPACE_MIN_CARDS}`;
	content.append(text, bar, count);
	showSheet({ title: `Same Space opens at ${SPACE_MIN_CARDS} cards`, content, actions: [{ label: "OK", style: "dark" }] });
}

function showNeedsModel() {
	showSheet({
		title: "Same Space needs its AI",
		text: "A one-time download of about 80 MB. It runs on your device, and your notes never leave it.",
		actions: [
			{ label: "Go to AI settings", style: "dark", onClick: () => go("ai") },
			{ label: "Not now", style: "white" },
		],
	});
}

/**
 * Opens Same Space for a card. From the reader, the search takes the
 * reader's place in the history; from a Same Space search it's a hop, and
 * the chip's trail grows by the card it came from.
 */
export async function openSameSpace(note, { fromReader = false, images } = {}) {
	if (!note) return;
	if (!spaceOpen()) return showLocked();
	const id = shortId(note);
	let row = rowFor(id) || (await listsFor(id));
	if (!row) {
		if (!models.text) return showNeedsModel();
		toast("Placing this card…", 4000);
		if (!(await placeNow(note))) return toast("This card couldn't be placed yet. Try again in a moment");
		row = rowFor(id);
	}
	const here = searchSpace();
	if (!here) spaceView.lean = isPictureCard(note) ? "look" : "mix";
	const trail = here && here.id && here.id !== id ? [...(here.trail || []), here.id].slice(-12) : [];
	// Photos start with photos; Connect to can broaden the results to other kinds.
	const onlyImages = images ?? isPictureCard(note);
	openSpaceSearch(`space:${id}${onlyImages ? "+images" : ""}`, { trail, replace: fromReader && parseHash().path.startsWith("note/") });
}

/** Opens the search for `q` with the chip's trail as it is (a change on the bar, not a hop). */
function reopen(q) {
	const trail = (searchSpace() && searchSpace().trail) || [];
	history.replaceState({ ...(history.state || {}), search: q, trail }, "");
	showSearch(q, { trail });
}

async function keepTrail() {
	const s = searchSpace();
	if (!s || !s.id) return;
	const ids = [...(s.trail || []), s.id];
	const byShort = new Map(state.notes.map((n) => [shortId(n), n]));
	const notes = ids.map((i) => byShort.get(i)).filter(Boolean);
	if (notes.length < 2) return;
	const index = await createIndex({ name: freeIndexName(`Trail from ${shortName(notes[0])}`), noteIds: notes.map((n) => n.id) });
	markDirty({ now: true });
	toast(`Trail kept in the ${index.name} Index`);
}

let opened = false; // Same Space has been open on this device (the one-time note)
let lastCount = -1;

/** Whether something is being read: an open dialog (Surprise Me, a sheet, a card), or another toast. */
const busy = () => !document.getElementById("toast").hidden || !!document.querySelector('[role="dialog"][aria-modal="true"]:not([hidden], [aria-hidden="true"], [hidden] *)');

/**
 * Says Same Space is open, in a toast and once nothing else is being read. It
 * was a sheet: it came up a moment after card 50 was saved, over whatever was
 * just opened, and took the next tap.
 */
function sayOpened() {
	if (busy() || document.hidden) return void setTimeout(sayOpened, 1000);
	document.documentElement.classList.add("space-just-opened");
	setTimeout(() => document.documentElement.classList.remove("space-just-opened"), 4000);
	toast("Same Space is open. Tap the rainbow button on a card", 8000);
}

/** At card 50, once: the button gets its rainbow back, and a small note says so. */
function watchOpening() {
	const n = state.notes.length;
	if (lastCount >= 0 && n !== lastCount) {
		const was = spaceReady(lastCount);
		const now = spaceReady(n);
		if (!was && now && !opened && !state.loadingNotes) {
			opened = true;
			db.setSetting("spaceOpened", true);
			sayOpened();
		}
	}
	lastCount = n;
}

let redrawTimer = 0;
let graph = null;
let mapLoading = false;
let peek = null;
let peekKey = "";
let peekDismissed = false;
let currentSpace = null;

const loadMap = () => import("../views/same-space/constellation.js");
let mapReady = false;

function syncPeek() {
	if (!peek) return;
	peek.hidden = !currentSpace?.start || !parseSpace(state.query)?.id || peekDismissed || parseHash().path !== "cards";
	// The map comes down in a quiet moment once its button shows, so the tap only has to open it.
	if (peek.hidden || mapReady) return;
	mapReady = true;
	const load = () => loadMap().catch((e) => { mapReady = false; report("The connections map did not come down early", e, { level: "warn", part: "Same Space" }); });
	if (window.requestIdleCallback) requestIdleCallback(load, { timeout: 3000 });
	else setTimeout(load, 500);
}

async function seeConnections() {
	const sp = parseSpace(state.query);
	if (!sp?.id || mapLoading) return;
	const query = state.query;
	const button = peek.querySelector("[data-space-map]");
	mapLoading = true;
	button.setAttribute("aria-busy", "true");
	try {
		graph = await loadMap();
		if (state.query !== query || peekDismissed || parseHash().path !== "cards") return;
		await graph.openConstellation(sp.id, { images: sp.images, onHop: (n) => openSameSpace(n), onOpen: (n) => go(`note/${n.id}`) });
	} catch (e) {
		report("The connections could not open", e, { level: "warn", part: "Same Space" });
		toast("Connections couldn't open. Please try again");
	} finally {
		mapLoading = false;
		button.removeAttribute("aria-busy");
	}
}

export function initSameSpace() {
	onVibeSearch((words, redraw) => { vibeSearch(words, { picturesOnly: false }).then((entries) => setVibeResult(words, entries)).catch((e) => { report("The feeling search did not work", e, { level: "warn", part: "Same Space" }); setVibeResult(words, "failed"); }).finally(redraw); }, () => !!models.text);
	onLensSearch((id, options) => relatedAndSurprises(id, options));
	peek = document.createElement("aside");
	peek.className = "space-peek";
	peek.hidden = true;
	peek.setAttribute("aria-label", "Same Space connections");
	peek.innerHTML = `<button type="button" class="space-peek__go" data-space-map><svg class="icon icon--16" aria-hidden="true"><use href="#i-orbit" /></svg><span>See Connections</span></button><button type="button" class="space-peek__x" data-space-dismiss aria-label="Dismiss See Connections"><svg class="icon icon--16" aria-hidden="true"><use href="#i-x" /></svg></button>`;
	home.append(peek);
	window.addEventListener("sy-space-view", ({ detail }) => {
		const key = detail?.sp.id || detail?.sp.words || "";
		if (key !== peekKey) peekDismissed = false;
		peekKey = key;
		currentSpace = detail;
		if (!detail?.start) graph?.closeConstellation();
		syncPeek();
	});
	window.addEventListener("hashchange", () => {
		syncPeek();
		if (parseHash().path !== "cards") graph?.closeConstellation();
	});
	document.addEventListener("change", e => {
		const select = e.target.closest("[data-space-connect]");
		const sp = parseSpace(state.query);
		if (!select || !sp?.id) return;
		const kind = select.value;
		let query = state.query.replace(/(?:^|\s)type:[^\s]+/gi, " ").replace(/space:([a-z0-9]+)(\+images)?/i, (_, id) => `space:${id}${kind === "photos" ? "+images" : ""}`).replace(/\s+/g, " ").trim();
		if (kind !== "all" && kind !== "photos") query += ` type:${kind}`;
		reopen(query);
		if (graph?.constellationOpen()) seeConnections();
	});
	// The rainbow button with a card's quick actions, in either of its places.
	for (const box of ["#reader-space", "#reader-space-small"])
		$(box).addEventListener("click", (e) => {
			if (e.target.closest("[data-space-open]")) openSameSpace(currentReaderNote(), { fromReader: true });
		});
	// The floating control, the map's lenses, and the lost star's ×.
	document.addEventListener("click", (e) => {
		const q = state.query;
		const sp = parseSpace(q);
		if (e.target.closest("[data-lost-star-hide]")) {
			hideLostStar();
			e.target.closest(".lost-star")?.remove();
			return;
		}
		if (!sp) return;
		if (e.target.closest("[data-space-dismiss]")) {
			peekDismissed = true;
			syncPeek();
			graph?.closeConstellation();
			return;
		}
		if (e.target.closest("[data-space-images]")) {
			reopen(q.replace(/space:([a-z0-9]+)(\+images)?/i, (_, id, img) => `space:${id}${img ? "" : "+images"}`));
			if (graph?.constellationOpen()) seeConnections();
		} else if (e.target.closest("[data-space-lean]")) {
			spaceView.lean = e.target.closest("[data-space-lean]").dataset.spaceLean;
			renderThread({ searching: true, keepScroll: true });
			if (graph?.constellationOpen()) seeConnections();
		} else if (e.target.closest("[data-space-map]")) {
			seeConnections();
		} else if (e.target.closest("[data-space-keep]")) keepTrail();
	});
	// Lists changed (a card placed, a sync): a Same Space search on screen shows them.
	onCacheChange(() => {
		forgetVibes();
		if (!parseSpace(state.query) && !/\bis:(?:lost|lonely)\b/.test(state.query)) return;
		clearTimeout(redrawTimer);
		redrawTimer = setTimeout(() => renderThread({ searching: true, keepScroll: true }), 600);
	});
	// Only the lost star changes: swap it, not every card (a full redraw here
	// came a second after each start and froze slow phones).
	window.addEventListener("sy-space-ready", refreshLostStar);
	window.addEventListener("sy-space-lost-star", refreshLostStar);
	// Watching for card 50 starts once the notes are in (the indexer starts after boot).
	window.addEventListener(
		"sy-space-ready",
		async () => {
			opened = !!(await db.getSetting("spaceOpened", false));
			// Already past 50 when this device first saw Same Space: no note needed.
			if (!opened && spaceReady(state.notes.length)) {
				opened = true;
				db.setSetting("spaceOpened", true);
			}
			lastCount = state.notes.length;
			watchOpening();
			setInterval(watchOpening, 2000);
		},
		{ once: true },
	);
}
