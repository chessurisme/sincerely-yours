// Same Space, in the background: places cards with the AI and keeps every card's list
// of nearest cards fresh (models/space-cache.js). It must never make the app feel
// slower: when it runs and when it waits is in docs/wiki/same-space.md.
import { noted, report } from "../models/problems.js";
import { SPACE_BATCH, SPACE_SAVE_WAIT_MS, SPACE_VERSION } from "../config/constants.js";
import { db } from "../models/db.js";
import { linkedNote, linkTargets, shortId } from "../models/note-links.js";
import { cachedIds, clearCache, flushCache, loadCache, markStale, removeFromCache, rowFor } from "../models/space-cache.js";
import { cardMoodCues, dayNumber, isPictureCard } from "../models/space.js";
import { state } from "../models/state.js";
import { feelingsVersion } from "../models/feelings.js";
import * as space from "../services/space/index.js";
import { syncSpace } from "../services/space/sync.js";
import { breather } from "../utils/breathe.js";
import { setKeptStar } from "../views/thread/lost-star.js";

const CHECK_EVERY_MS = 3000;
const START_AFTER_MS = 2500;
const QUIET_AFTER_SCROLL_MS = 800;

export const spaceSettings = { wifiOnly: true, lostStar: false, dataOk: false };

let started = false;
let seenNotes = null;
let seenIndexes = null;
let seenFeelings = -1;
let placed = null; // short ID -> { h, ph, v, lk }, read once
const inputs = new WeakMap(); // note -> its input, worked out once per version of a note
const changedAt = new Map(); // short ID -> when its card last changed
let lastLists = new Map(); // short ID -> its Indexes, as last sent
let queue = []; // notes to place, newest first
let busy = false;
let wake = 0;
let lastScroll = 0;
let batteryLow = false;
let progress = { placed: 0, total: 0 };

/** { placed, total }: how many cards are placed so far. */
export const spaceProgress = () => progress;

function tellProgress() {
	window.dispatchEvent(new Event("sy-space-progress"));
}

const inputOf = (n) => {
	let i = inputs.get(n);
	if (!i || i.fv !== feelingsVersion()) inputs.set(n, (i = { fv: feelingsVersion(), value: space.inputOf(n) }));
	return i.value;
};

function needsPlacing(n, id) {
	const p = placed.get(id);
	const i = inputOf(n);
	return !p || p.h !== i.h || p.ph !== i.ph || p.v !== SPACE_VERSION || (space.models.picture && !p.lk);
}

let factsKnown = { notes: null, indexes: null, feelings: -1, facts: [] };

/** What the math worker needs to know about each card besides its numbers. Asked for after every batch, so it is only worked out again when something changed. */
function factsFor() {
	const known = factsKnown;
	if (known.notes === state.notes && known.indexes === state.indexes && known.feelings === feelingsVersion()) return known.facts;
	factsKnown = { notes: state.notes, indexes: state.indexes, feelings: feelingsVersion(), facts: workOutFacts() };
	return factsKnown.facts;
}

function workOutFacts() {
	const listsOf = new Map();
	for (const x of state.indexes) for (const e of x.entries) if (e.kind === "note") (listsOf.get(e.id) || listsOf.set(e.id, []).get(e.id)).push(x.id);
	return state.notes.map((n) => {
		const id = shortId(n);
		const links = [];
		for (const t of linkTargets(n)) {
			const to = linkedNote(t);
			if (to) links.push(shortId(to));
		}
		return { id, tags: n.tags || [], boxes: listsOf.get(n.id) || [], links, day: dayNumber(n), isPicture: isPictureCard(n), mood: cardMoodCues(n) };
	});
}

// One look at a time: it gives the page turns, so another could start halfway through it.
let looking = null;

/** Compares the notes and Indexes with what's placed, and queues the work. */
async function reconcile() {
	while (looking) await looking.catch(() => {}); // whoever started that one hears of it
	looking = look().finally(() => (looking = null));
	return looking;
}

/**
 * Reads the cards not read yet, a few at a time. Each card's answers are kept with it,
 * so what comes after is quick; all at once, a thousand cards froze the page for a second.
 */
async function readCards() {
	const breathe = breather();
	for (const n of state.notes) {
		inputOf(n);
		linkTargets(n);
		isPictureCard(n);
		await breathe();
	}
}

async function look() {
	if (!space.models.text) return;
	if (!placed) placed = await space.placedInputs();
	await readCards();
	const prev = seenNotes;
	seenNotes = state.notes;
	seenIndexes = state.indexes;
	seenFeelings = feelingsVersion();
	const now = Date.now();
	const here = new Set();
	const prevIds = new Set((prev || []).map((n) => n.id));
	const prevByObj = new Set(prev || []);
	for (const n of state.notes) {
		const id = shortId(n);
		here.add(id);
		// A card that's new or changed since the last look waits a little: more saves may follow.
		if (prev && (!prevIds.has(n.id) || !prevByObj.has(n))) changedAt.set(id, now);
	}
	// Gone: off every list, and its numbers deleted.
	const gone = [...new Set([...placed.keys(), ...cachedIds()])].filter((id) => !here.has(id));
	if (gone.length) {
		for (const id of gone) {
			removeFromCache(id);
			placed.delete(id);
		}
		await space.forgetCards(gone);
	}
	// Indexes changed: the lists of the cards whose Indexes changed are worked out again.
	const facts = factsFor();
	const listsNow = new Map(facts.map((f) => [f.id, f.boxes.join(",")]));
	if (lastLists.size) {
		const moved = [...listsNow].filter(([id, b]) => (lastLists.get(id) || "") !== b).map(([id]) => id);
		if (moved.length) {
			// The cards in the same Indexes as a moved card feel it too.
			const touched = new Set(moved);
			const movedIds = new Set(moved);
			for (const x of state.indexes) {
				const cards = x.entries.filter((e) => e.kind === "note").map(shortId);
				if (cards.some((c) => movedIds.has(c))) cards.forEach((c) => touched.add(c));
			}
			markStale([...touched]);
		}
	}
	lastLists = listsNow;
	queue = state.notes.filter((n) => needsPlacing(n, shortId(n)));
	progress = { placed: state.notes.length - queue.length, total: state.notes.length };
	tellProgress();
	await space.sendFacts(facts).catch(noted("The facts about your cards did not reach Same Space", { part: "Same Space" }));
	pump();
}

function quiet() {
	if (document.hidden || batteryLow || space.models.download) return false;
	if (Date.now() - lastScroll < QUIET_AFTER_SCROLL_MS) return false;
	const el = document.activeElement;
	if (el && el.matches("input, textarea, [contenteditable='true'], .ProseMirror")) return false;
	if (document.querySelector(".editor--open")) return false;
	return true;
}

function later(ms = 1000) {
	clearTimeout(wake);
	wake = setTimeout(pump, ms);
}

const whenIdle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 50));

/** Places the next batch when the app is quiet, then the next, until the queue is done. */
function pump() {
	if (busy || !space.models.text) return;
	if (!queue.length && !rowsMissing().length && !staleIds().length) return;
	if (!quiet()) return later(1500);
	whenIdle(step);
}

/** Cards placed whose lists aren't in the cache (after Rebuild, or a new device). */
function rowsMissing() {
	if (!placed) return [];
	return [...placed.keys()].filter((id) => !rowFor(id));
}

const staleIds = () => cachedIds().filter((id) => rowFor(id).stale && placed && placed.has(id));

async function step() {
	if (busy) return;
	busy = true;
	try {
		const now = Date.now();
		// Cards still being written to wait their turn.
		const ready = queue.filter((n) => now - (changedAt.get(shortId(n)) || 0) >= SPACE_SAVE_WAIT_MS);
		const batch = ready.slice(0, SPACE_BATCH);
		if (batch.length) {
			const rows = await space.placeCards(batch);
			for (const r of rows) placed.set(r.id, { h: r.h, ph: r.ph, v: r.v, lk: r.lk });
			queue = queue.filter((n) => !batch.includes(n));
			await space.refreshLists(
				rows.map((r) => r.id),
				{ offers: true, facts: factsFor() },
			);
			progress = { placed: state.notes.length - queue.length, total: state.notes.length };
			tellProgress();
		} else {
			// Lists to work out again: no AI, just the math.
			const redo = [...new Set([...rowsMissing(), ...staleIds()])].slice(0, 32);
			if (redo.length) await space.refreshLists(redo, { offers: false });
			else if (queue.length) {
				busy = false;
				return later(SPACE_SAVE_WAIT_MS);
			}
		}
	} catch (e) {
		report("Same Space stopped while finding connections", e, { level: "warn", part: "Same Space" });
		// The AI stopped (closed, cancelled, out of memory): try again in a while.
		busy = false;
		return later(10000);
	}
	busy = false;
	later(50);
}

/**
 * Places one card now, ahead of the queue (a tap on Same Space for a card
 * not placed yet). Resolves to true once its lists are there.
 */
export async function placeNow(note) {
	if (!space.models.text) return false;
	if (!placed) placed = await space.placedInputs();
	const id = shortId(note);
	if (!needsPlacing(note, id) && rowFor(id)) return true;
	while (busy) await new Promise((r) => setTimeout(r, 100));
	busy = true;
	try {
		await space.sendFacts(factsFor());
		if (needsPlacing(note, id)) {
			const [r] = await space.placeCards([note]);
			placed.set(r.id, { h: r.h, ph: r.ph, v: r.v, lk: r.lk });
			queue = queue.filter((n) => n.id !== note.id);
		}
		await space.refreshLists([id], { offers: true, facts: factsFor() });
		return !!rowFor(id);
	} catch (e) {
		report("A card could not be placed in Same Space", e, { level: "warn", part: "Same Space" });
		return false;
	} finally {
		busy = false;
		later(200);
	}
}

/** Places every card again from the start (Settings > AI > Rebuild). */
export async function rebuildSpace() {
	await clearCache();
	await db.clearRows("space-vectors");
	space.resetMath();
	placed = new Map();
	seenNotes = null;
	await reconcile();
}

/** Forgets everything Same Space made on this device (Delete the model). */
export async function forgetSpace() {
	queue = [];
	await space.deleteModels();
	await clearCache();
	await db.clearRows("space-vectors");
	space.resetMath();
	placed = new Map();
	progress = { placed: 0, total: state.notes.length };
	tellProgress();
}

/** Starts placing cards (right after the model is downloaded). */
export async function startSpace() {
	seenNotes = null;
	await reconcile();
	maybeGetPictureModel();
}

/** The picture model comes down by itself once there are picture cards, when the network allows. */
async function maybeGetPictureModel() {
	if (!space.models.text || space.models.picture || space.models.download || state.offline) return;
	if (!state.notes.some(isPictureCard)) return;
	const mobile = space.onMobileData();
	if (spaceSettings.wifiOnly && (mobile === true || (mobile === null && !spaceSettings.dataOk))) return;
	if (await space.downloadModels({ picture: true })) {
		await space.checkModels();
		await reconcile(); // every card gets its look now
	}
}

async function loadSettings() {
	spaceSettings.wifiOnly = await db.getSetting("spaceWifiOnly", true);
	spaceSettings.lostStar = await db.getSetting("spaceLostStar", false);
	spaceSettings.dataOk = await db.getSetting("spaceDataOk", false);
	state.spaceLostStar = spaceSettings.lostStar;
	setKeptStar(await db.getSetting("lostStarToday", null));
}

export async function setSpaceSetting(key, value) {
	spaceSettings[key] = value;
	if (key === "lostStar") state.spaceLostStar = value;
	const name = { wifiOnly: "spaceWifiOnly", lostStar: "spaceLostStar", dataOk: "spaceDataOk" }[key];
	if (name) await db.setSetting(name, value);
	window.dispatchEvent(new Event("sy-space-settings"));
}

async function start() {
	if (started) return;
	started = true;
	await loadSettings();
	await loadCache();
	await space.checkModels();
	window.dispatchEvent(new Event("sy-space-ready"));
	if (!space.models.text) return;
	seenNotes = null;
	await reconcile();
	maybeGetPictureModel();
}

export function initSpaceIndexer() {
	// After the thread is on screen and the browser has a quiet moment.
	setTimeout(() => whenIdle(start), START_AFTER_MS);
	setInterval(() => {
		if (!started || !space.models.text) return;
		if (looking) return;
		if (state.notes !== seenNotes || state.indexes !== seenIndexes || seenFeelings !== feelingsVersion()) reconcile();
		else pump();
	}, CHECK_EVERY_MS);
	window.addEventListener("scroll", () => (lastScroll = Date.now()), { capture: true, passive: true });
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) flushCache().then(() => syncSpace({ soon: true }));
		else pump();
	});
	// After a sync of the notes: the connections too (at most every 30 minutes).
	window.addEventListener("sy-backup-done", () => syncSpace());
	window.addEventListener("pagehide", () => flushCache());
	window.addEventListener("online", () => maybeGetPictureModel());
	if (navigator.getBattery)
		navigator
			.getBattery()
			.then((b) => {
				const read = () => (batteryLow = !b.charging && b.level < 0.2);
				read();
				b.addEventListener("levelchange", read);
				b.addEventListener("chargingchange", read);
			})
			.catch(() => {});
}
