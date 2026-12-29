// The Canvas's core, shared by its controllers: the board's elements and how
// they're drawn (only what changed, once a frame), undo and redo, picking,
// where the board is on screen, and saving (to the card, or to this device).
import { noted, report } from "../../models/problems.js";
import { boundsOf, fitLine, linesTo } from "../../models/canvas-boxes.js";
import { foldInfo } from "../../models/canvas-folding.js";
import { GRID, isLinear, docText, newDoc } from "../../models/canvas.js";
import { normalizeCanvas } from "../../models/canvas-check.js";
import { cv, currentPage } from "../../models/canvas-session.js";
import { db } from "../../models/db.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { state } from "../../models/state.js";
import { createBoard, canvasDefs } from "../../views/canvas/render.js";
import { fillReal, realHolder } from "../../views/canvas/real.js";
import { $ } from "../../views/dom.js";
import { markDirty } from "../sync.js";

export const dom = {};
let board = null;
let byId = new Map();
const dirty = new Map();
let full = true;
let frame = 0;
// What the other parts paint after the board: the picking marks, the selection's bar.
export const hooks = { overlay: () => {}, bar: () => {}, pages: () => {}, code: () => {}, rename: () => {}, component: () => {}, appearance: () => {}, drawn: () => {} };

export function initCore() {
 document.addEventListener("sy-flush-editors", saveNow);
	dom.root = $("#canvas");
	dom.svg = $("#cv-svg");
	dom.world = $("#cv-world");
	dom.layer = $("#cv-layer");
	dom.overlay = $("#cv-overlay");
	dom.grid = $("#cv-grid");
	dom.saved = $("#cv-saved");
	dom.title = $("#cv-title");
	$("#cv-defs").innerHTML = `<pattern id="cv-dots" patternUnits="userSpaceOnUse" width="${GRID}" height="${GRID}"><circle id="cv-dot" cx="${GRID / 2}" cy="${GRID / 2}" r="1.1" /></pattern>${canvasDefs()}`;
	dom.grid.setAttribute("fill", "url(#cv-dots)");
	board = createBoard(dom.layer);
}

export const theme = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

// ---- Elements -----------------------------------------------------------------------

export const els = () => currentPage().elements;
/** An element by id (the index catches up with elements just added). */
export function getEl(id) {
	if (!byId.has(id) && els().some((e) => e.id === id)) reindex();
	return byId.get(id);
}
export function elsById() {
	if (byId.size !== els().length) reindex();
	return byId;
}
export function reindex() {
	byId = new Map(els().map((e) => [e.id, e]));
}

let notesCache = { notes: null, map: null };
/** The cards by id, for card elements. */
export function notesMap() {
	if (notesCache.notes !== state.notes) notesCache = { notes: state.notes, map: new Map(state.notes.map((n) => [n.id, n])) };
	return notesCache.map;
}

let boxesCache = { boxes: null, map: null };
/** The boxes by id, for the box elements on old canvases. */
export function boxesMap() {
	if (boxesCache.boxes !== state.boxes) boxesCache = { boxes: state.boxes, map: new Map(state.boxes.map((b) => [b.id, b])) };
	return boxesCache.map;
}

/** A comment's number on its page: 1, 2, 3… in the order they were put down. */
export function pinNum(id) {
	let n = 0;
	for (const el of els()) {
		if (el.type !== "comment") continue;
		n++;
		if (el.id === id) return n;
	}
	return "";
}

// ---- Folding ------------------------------------------------------------------------

let fold = foldInfo([]);
let foldDrawn = new Set(); // ids put out of view on the board
/** What folding does to this page now (models/canvas-folding.js: foldInfo). */
export const folded = () => fold;
/** Ids in the middle of folding or opening (controllers/canvas/fold.js): left in view until it ends. */
export const foldBusy = new Set();
/** The elements in view: all of them but what is folded away. */
export const visibleEls = () => (fold.hidden.size ? els().filter((e) => !fold.hidden.has(e.id)) : els());
/** The <g> an element is drawn in. */
export const nodeOf = (id) => board.node(id);
/** A line's label <g>, which sits over everything, and drawing it again. */
export const markOf = (id) => board.mark(id);
export const paintMark = (el, c) => board.paintMark(el, c);
/** Shows or hides an element's <g> and its label's. */
const shown = (id, on) => {
	for (const n of [board.node(id), board.mark(id)]) if (n) n.style.display = on ? "" : "none";
};

/** Works out what is folded away, and takes it out of view (or brings it back). */
function refold() {
	fold = foldInfo(els());
	for (const id of foldDrawn) {
		if (fold.hidden.has(id) && !foldBusy.has(id)) continue;
		shown(id, true);
		foldDrawn.delete(id);
	}
	for (const id of fold.hidden) {
		// What is out of view can't stay picked.
		cv.selected.delete(id);
		if (foldDrawn.has(id) || foldBusy.has(id)) continue;
		if (!board.node(id)) continue;
		shown(id, false);
		foldDrawn.add(id);
	}
}

export const ctx = (extra = {}) => ({ theme: theme(), byId, notes: notesMap(), boxes: boxesMap(), pinNum, live: true, realHolder, fillReal, ...extra });

// ---- Drawing, once a frame ----------------------------------------------------------

/**
 * Marks an element to draw again: "move" when only its place changed, "line"
 * for a line drawn again because an end of it moved. Neither changes what
 * is folded away, so only "full" has that worked out again.
 */
export function touch(id, kind = "full") {
	if (dirty.get(id) === "full") return;
	dirty.set(id, kind);
	schedule();
}
export function touchAll() {
	full = true;
	schedule();
}
/** Draws the picking marks and bar again, without the board. */
export function schedule() {
	if (!frame) frame = requestAnimationFrame(flush);
}

function flush() {
	frame = 0;
	if (full) {
		reindex();
		// Lines follow what they hold to, wherever it went while away.
		for (const el of els()) if (isLinear(el) && (el.from || el.to)) fitLine(el, byId);
		board.draw(els(), null, ctx());
		full = false;
		dirty.clear();
		foldDrawn = new Set();
		refold();
	} else if (dirty.size) {
		reindex();
		const changed = new Set(dirty.keys());
		// While things are only dragged about, folding stays as it was: not worked out each frame.
		let made = false;
		for (const kind of dirty.values()) if (kind === "full") made = true;
		for (const l of linesTo(els(), changed)) {
			fitLine(l, byId);
			if (dirty.get(l.id) !== "full") dirty.set(l.id, "line");
		}
		board.draw(els(), dirty, ctx());
		dirty.clear();
		if (made) refold();
	}
	hooks.drawn();
	paintView();
	hooks.overlay();
	hooks.bar();
}

/** The board's place and zoom on screen, and the dots under it. */
function paintView() {
	const { x, y, z } = cv.view;
	dom.world.setAttribute("transform", `translate(${x} ${y}) scale(${z})`);
	// Fewer dots when zoomed far out, so the board stays calm (and quick).
	let step = GRID;
	while (step * z < 10) step *= 2;
	const pat = dom.root.querySelector("#cv-dots");
	const dot = dom.root.querySelector("#cv-dot");
	if (pat.getAttribute("width") !== String(step)) {
		pat.setAttribute("width", step);
		pat.setAttribute("height", step);
		dot.setAttribute("cx", step / 2);
		dot.setAttribute("cy", step / 2);
	}
	pat.setAttribute("patternTransform", `translate(${x - (step / 2) * z} ${y - (step / 2) * z}) scale(${z})`);
	dot.setAttribute("r", String(Math.round((1.15 / z) * 100) / 100));
	const zoomLabel = dom.root.querySelector("[data-cv-zoom-label]");
	if (zoomLabel) zoomLabel.textContent = `${Math.round(z * 100)}%`;
}

// ---- Where things are -----------------------------------------------------------------

let rect = null;
export function svgRect() {
	if (!rect) rect = dom.svg.getBoundingClientRect();
	return rect;
}
export function forgetRect() {
	rect = null;
}
/** A point on screen (client) as a point on the board. */
export function toBoard(clientX, clientY) {
	const b = svgRect();
	return [(clientX - b.left - cv.view.x) / cv.view.z, (clientY - b.top - cv.view.y) / cv.view.z];
}
/** A point on the board as a point on screen (client). */
export function toScreen(x, y) {
	const b = svgRect();
	return [x * cv.view.z + cv.view.x + b.left, y * cv.view.z + cv.view.y + b.top];
}

/** The part of the board in view beside the tools and the open cards drawer, in board units. */
export function openRoom() {
	const b = svgRect();
	let left = b.left, right = b.right;
	if (b.width > 640) {
		left += 72; // the tools
		const drawer = $("#cv-cards");
		if (!drawer.hidden) right = Math.min(right, drawer.getBoundingClientRect().left - 8);
	}
	// Hardly any room beside the drawer: cards go in the middle, under it.
	if (right - left < 260) [left, right] = [b.left, b.right];
	const [x, y] = toBoard(left, b.top), [x2, y2] = toBoard(right, b.bottom);
	return { x, y, w: x2 - x, h: y2 - y };
}

export const MIN_Z = 0.1;
export const MAX_Z = 6;

/** Zooms to z around a point on screen (client), or the middle. */
export function zoomTo(z, cx, cy) {
	const b = svgRect();
	const px = cx === undefined ? b.width / 2 : cx - b.left;
	const py = cy === undefined ? b.height / 2 : cy - b.top;
	const nz = Math.min(MAX_Z, Math.max(MIN_Z, z));
	const wx = (px - cv.view.x) / cv.view.z;
	const wy = (py - cv.view.y) / cv.view.z;
	cv.view = { x: px - wx * nz, y: py - wy * nz, z: nz };
	schedule();
	saveViewSoon();
}

export function panBy(dx, dy) {
	cv.view = { ...cv.view, x: cv.view.x + dx, y: cv.view.y + dy };
	schedule();
	saveViewSoon();
}

let flight = 0;

/** Glides the view to `to` ({ x, y, z }), or jumps there. A new glide replaces one under way. */
function flyView(to, animate = true) {
	cancelAnimationFrame(flight);
	const from = { ...cv.view };
	const t0 = performance.now();
	const still = !animate || Math.abs(to.x - from.x) > 0.5 || matchMedia("(prefers-reduced-motion: reduce)").matches;
	const step = (t) => {
		const k = still ? 1 : Math.min(1, (t - t0) / 420);
		const e = 1 - Math.pow(1 - k, 3);
		cv.view = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, z: from.z + (to.z - from.z) * e };
		schedule();
		if (k < 1) flight = requestAnimationFrame(step);
		else saveViewSoon();
	};
	step(t0);
}

/** Stops a glide under way (the person grabbed the board). */
export const stopFlight = () => cancelAnimationFrame(flight);

/**
 * Glides the board so `box` fills the room on screen, zoomed in as far as `max`.
 * Opening a folded thing uses it, so a crowded board follows you instead of
 * leaving you to hunt for what just appeared.
 */
export function showBox(box, { max = 1.6, pad = 72, animate = true } = {}) {
	const b = svgRect();
	const z = Math.min(max, Math.max(MIN_Z, Math.min((b.width - pad * 2) / Math.max(box.w, 1), (b.height - pad * 2 - 120) / Math.max(box.h, 1))));
	flyView({ x: b.width / 2 - (box.x + box.w / 2) * z, y: b.height / 2 + 20 - (box.y + box.h / 2) * z, z }, animate);
}

/** Slides the board up or down, no more than it takes, until `box` is clear of the bars at its top and foot. */
export function slideTo(box) {
	const b = svgRect();
	const { x, y, z } = cv.view;
	const top = box.y * z + y, foot = (box.y + box.h) * z + y;
	const over = Math.max(0, foot - (b.height - (b.width > 640 ? 100 : 130))); // two bars at a phone's foot
	// A box taller than the room shows its top.
	const by = top - over < 72 ? 72 - top : -over;
	if (by) flyView({ x, y: y + by, z });
}

/** Brings everything on the page into view (or the start, when it's empty). */
export function recenter({ animate = true } = {}) {
	const box = boundsOf(visibleEls());
	if (box) showBox(box, { max: 1.5, pad: 64, animate });
	else flyView({ x: svgRect().width / 2, y: svgRect().height / 2, z: 1 }, animate);
}

// ---- Picking ---------------------------------------------------------------------------

/** Picks elements (a member of a group brings the whole group). */
export function select(ids, { add = false } = {}) {
	if (!add) cv.selected.clear();
	const groups = new Set();
	for (const id of ids) {
		cv.selected.add(id);
		const el = byId.get(id);
		if (el && el.group) groups.add(el.group);
	}
	if (groups.size) for (const el of els()) if (el.group && groups.has(el.group)) cv.selected.add(el.id);
	schedule();
}
export function deselect() {
	if (!cv.selected.size) return;
	cv.selected.clear();
	schedule();
}
export const selectedEls = () => els().filter((e) => cv.selected.has(e.id));

// ---- Undo and redo ---------------------------------------------------------------------

const history = new Map(); // page id -> { undo: [], redo: [] }
const MAX_UNDO = 120;
let before = null;

const pageHistory = () => {
	const id = currentPage().id;
	if (!history.has(id)) history.set(id, { undo: [], redo: [] });
	return history.get(id);
};
const snapshot = () => JSON.stringify(els());

/** Starts a change (a drag, say): what's here now is what undo brings back. */
export function begin() {
	if (before === null) before = snapshot();
}
/** Ends a change: kept for undo if anything changed, and saved. */
export function end() {
	if (before === null) return false;
	const was = before;
	before = null;
	if (snapshot() === was) return false;
	const h = pageHistory();
	h.undo.push(was);
	if (h.undo.length > MAX_UNDO) h.undo.shift();
	h.redo = [];
	changed();
	return true;
}
/** One whole change: fn changes the elements. */
export function change(fn) {
	begin();
	fn();
	touchAll();
	return end();
}
export const inChange = () => before !== null;

function restore(json) {
	currentPage().elements = JSON.parse(json);
	reindex();
	for (const id of [...cv.selected]) if (!byId.has(id)) cv.selected.delete(id);
	touchAll();
	changed();
}
export function undo() {
	const h = pageHistory();
	if (!h.undo.length) return;
	h.redo.push(snapshot());
	restore(h.undo.pop());
}
export function redo() {
	const h = pageHistory();
	if (!h.redo.length) return;
	h.undo.push(snapshot());
	restore(h.redo.pop());
}
export const canUndo = () => pageHistory().undo.length > 0;
export const canRedo = () => pageHistory().redo.length > 0;
export function forgetHistory() {
	history.clear();
	before = null;
}

// ---- Saving ------------------------------------------------------------------------------
//
// Every change saves itself a moment later: to its card when the canvas is
// one (synced with the notes), else to this device. Leaving the tab or the
// app saves at once.

const SCRATCH = "canvasScratch";
const LAST = "canvasLast";
let saveTimer = 0;
let viewTimer = 0;
export let threadStale = false;
export const clearThreadStale = () => {
	threadStale = false;
};

/** Something on the canvas changed: save soon. */
export function changed() {
	cv.unsaved = true;
	cv.doc.updatedAt = new Date().toISOString();
	setSaved("Saving…");
	clearTimeout(saveTimer);
	saveTimer = setTimeout(saveNow, 700);
	hooks.code();
}

export function setSaved(text) {
	if (dom.saved) dom.saved.textContent = text;
}

/** The board kept on this device: { doc, title } (the canvas before it's a card). */
export async function loadScratch() {
	const row = await db.getSetting(SCRATCH, null);
	const doc = row && normalizeCanvas(row.doc);
	return { doc: doc || newDoc(), title: (row && typeof row.title === "string" && row.title) || "" };
}

export function saveScratch(doc, title) {
	return db.setSetting(SCRATCH, { doc, title });
}

export async function lastOpen() {
	return db.getSetting(LAST, null);
}

function saveViewSoon() {
	clearTimeout(viewTimer);
	viewTimer = setTimeout(saveLast, 800);
}
export function saveLast() {
	clearTimeout(viewTimer);
	return db.setSetting(LAST, { noteId: cv.noteId, page: cv.page, view: cv.view }).catch(noted("The place you were in on the canvas was not kept", { part: "Canvas" }));
}

// ---- Versions: the board as it was, kept now and then (models/canvas-versions.js) ----------

const VERSION_EVERY = 10 * 60 * 1000;
let base = null; // the board as last saved: { pages (JSON), at }
let lastVersion = 0;

/** Versions start from the board as it is now (a canvas opened, or one put back). `taken`: one was just made. */
export function markVersionBase(taken = false) {
	base = { pages: JSON.stringify(cv.doc.pages), at: cv.doc.updatedAt || new Date().toISOString() };
	lastVersion = taken ? Date.now() : 0;
}

/** Before a save: the board as it was before this session's changes (then every ten minutes) is kept as a version. */
async function takeVersion() {
	if (!base) return;
	const pages = JSON.stringify(cv.doc.pages);
	if (pages === base.pages) return;
	if (Date.now() - lastVersion >= VERSION_EVERY) {
		const { addVersion } = await import("../../models/canvas-versions.js");
		cv.doc.versions = addVersion(cv.doc.versions || [], JSON.parse(base.pages), base.at);
		lastVersion = Date.now();
	}
	base = { pages, at: cv.doc.updatedAt };
}

let savingRun = null;
export function saveNow() {
	if (!savingRun) savingRun = saveSnapshot().finally(() => { savingRun = null; });
	return savingRun.then((saved) => saved && cv.unsaved ? saveNow() : saved);
}

async function saveSnapshot() {
	clearTimeout(saveTimer);
	saveTimer = 0;
	if (!cv.unsaved) return true;
	await takeVersion().catch(noted("An earlier version of the canvas was not kept", { part: "Canvas" }));
	cv.unsaved = false;
	try {
		if (cv.noteId) await saveCard();
		else await saveScratch(cv.doc, cv.title);
		setSaved(cv.unsaved ? "Saving…" : "Saved");
		return true;
	} catch (e) {
		cv.unsaved = true;
		setSaved("Not saved");
		report("The canvas could not be saved", e, { part: "Saving", next: "Keep the canvas open. It tries again on your next change." });
		return false;
	}
}

/** The canvas as its card: the board, its name, and its words (for the search). */
async function saveCard() {
	const prev = state.notes.find((n) => n.id === cv.noteId);
	if (!prev) {
		// Its card was deleted (here or on another device): the board stays, on this device.
		cv.noteId = "";
		await saveScratch(cv.doc, cv.title);
		return;
	}
	const now = new Date().toISOString();
	const doc = JSON.parse(JSON.stringify(cv.doc));
	const note = { ...prev, title: cv.title, body: docText(doc), canvas: doc, updatedAt: now, editedAt: now };
	const saved = await saveNoteChange(note, { base: prev, source: "canvas" });
	if (cv.noteId === note.id) cv.docAt = saved.updatedAt;
	threadStale = true;
	markDirty();
}

/** Saves now if anything waits (leaving the tab or the app). */
export function flushSave() {
	if (cv.unsaved || savingRun) return saveNow();
	return Promise.resolve();
}
