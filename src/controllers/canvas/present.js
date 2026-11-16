// Presenting the Canvas: Alt+P hides the editing tools and leaves a slim rail on
// the left; Alt+E goes back to editing. While presenting, a tap on a thing zooms
// to it; tapping it again widens to its group, then the frame around it, then
// everything. The rail: See all, Previous / Next (the frames in reading order,
// else the groups), Zoom to what you tap, Spotlight, Hide arrows, Auto layout
// when folding, Collapse / Expand all, Fullscreen. Nothing here edits: the board
// is only looked at, and what folding moved is put back on leaving.
//
// A journey (J, on at first): a tap on a thing that lines touch shows it with
// every card its lines reach, centered, and only those lines; tap one of those
// cards to go on from there, Backspace to step back. A tap on an arrow shows it
// and the two cards it joins. Shift+tap keeps a card in view through the steps
// (K lets them all go). Fold buttons work here too. Loaded on
// first use (controllers/canvas/canvas.js), with its own small stylesheet.
import { bounds, boundsOf, contains, hitTest, isLinear, moveBy } from "../../models/canvas.js";
import { held } from "../../models/canvas-layout.js";
import { roomFor } from "../../models/canvas-room.js";
import { cv, currentPage } from "../../models/canvas-session.js";
import { ICONS } from "../../views/canvas/icons.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { deselect, dom, els, elsById, forgetRect, MIN_Z, saveNow, schedule, svgRect, toBoard, touch, touchAll, visibleEls } from "./core.js";
import { pointerHooks } from "./pointer.js";

const svg = (inner) => `<svg class="cv-icon" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const I = {
	edit: svg('<path d="M12 20h9"/><path d="M16.4 3.6a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
	all: svg('<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>'),
	prev: svg('<path d="m15 18-6-6 6-6"/>'),
	next: svg('<path d="m9 18 6-6-6-6"/>'),
	zoom: svg('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/><path d="M11 8v6M8 11h6"/>'),
	spot: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
	arrows: svg('<path d="M4 18C13 18 11 6 20 6"/><path d="m3 3 18 18"/>'),
	journey: svg('<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>'),
};

const KEY = "sy-present";
const DEFAULTS = { zoom: true, spot: false, arrows: true, layout: true, journey: true };
const LEFT = 84; // room for the rail on the left, in px
const MAX_FOCUS = 2.5; // how far a tap zooms in on a small thing

let on = false;
let starting = false;
let prefs = { ...DEFAULTS };
let before = ""; // the elements as they were; put back on leaving
let saved = null; // what to bring back: the view, the tool and the fullscreen state
let focus = null; // the box last zoomed to: { key }
let lastBox = null; // the same box, for Spotlight to dim around
let lastLines = null; // the lines shown with it on a journey (null: every line)
let trail = []; // the journey's earlier steps, for Backspace: [{ box, lines }]
const kept = new Set(); // ids kept in view through every step (Shift+tap)
let pathStyle = null; // the <style> that hides the lines off the journey
let stepAt = -1;
let flight = 0;
let panel = null;
let spot = null;
let down = null;
let ranFull = false;
let home = new Map(); // id -> { x, y }: where a card was before it moved out of the way
let glideAt = 0;
let drag = null; // a card or frame pulled by hand: { id, x, y, ids, on }

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function loadPrefs() {
	try {
		prefs = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
	} catch (_) {
		prefs = { ...DEFAULTS };
	}
}
function savePrefs() {
	try {
		localStorage.setItem(KEY, JSON.stringify(prefs));
	} catch (_) {
		/* a private window: it just isn't kept */
	}
}

// ---- Looking: where the board is shown ---------------------------------------------

const keyOf = (b) => `${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.w)},${Math.round(b.h)}`;
/** A box with its key; a frame's name sits above it, so the box reaches up to it. */
const boxOf = (list) => {
	const b = boundsOf(list.map((e) => (e.type === "frame" ? { ...e, y: e.y - 24, h: e.h + 24 } : e)));
	return b && { ...b, key: keyOf(b) };
};

/** Flies the board to show `box` in the room beside the rail. */
function flyTo(box, max = MAX_FOCUS) {
	cancelAnimationFrame(flight);
	const b = svgRect();
	const pad = 72;
	const z = Math.min(max, Math.max(MIN_Z, Math.min(Math.max(120, b.width - LEFT - pad) / Math.max(box.w, 1), Math.max(120, b.height - pad) / Math.max(box.h, 1))));
	const to = { x: LEFT + (b.width - LEFT) / 2 - (box.x + box.w / 2) * z, y: b.height / 2 - (box.y + box.h / 2) * z, z };
	if (reduced()) {
		cv.view = to;
		schedule();
		return;
	}
	const from = { ...cv.view };
	const t0 = performance.now();
	const step = (t) => {
		const k = Math.min(1, (t - t0) / 460);
		const e = 1 - Math.pow(1 - k, 3);
		cv.view = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, z: from.z + (to.z - from.z) * e };
		schedule();
		if (k < 1) flight = requestAnimationFrame(step);
	};
	flight = requestAnimationFrame(step);
}

/** Dims everything but `box` (Spotlight), or nothing when there is no box. */
function setSpot(box) {
	if (!spot) {
		spot = document.createElementNS("http://www.w3.org/2000/svg", "g");
		spot.setAttribute("class", "cv-spot");
		spot.innerHTML = '<path fill-rule="evenodd"/><g class="cv-kept"></g>';
		dom.layer.parentNode.insertBefore(spot, dom.overlay);
	}
	const path = spot.firstChild;
	if (!prefs.spot || !box) {
		path.removeAttribute("d");
		return;
	}
	const p = 14;
	const big = 1e6;
	path.setAttribute("d", `M${-big} ${-big}H${big}V${big}H${-big}ZM${box.x - p} ${box.y - p}h${box.w + p * 2}v${box.h + p * 2}h${-(box.w + p * 2)}Z`);
}

/** `box` with what is kept in view: the view is always the two together, centered. */
function withKept(box) {
	const extra = visibleEls().filter((e) => kept.has(e.id));
	return extra.length ? boxOf([...extra, { type: "shape", x: box.x, y: box.y, w: box.w, h: box.h }]) : box;
}

/** Only these lines show (a journey), or every line again (null). */
function setPath(ids) {
	pathStyle ||= document.head.appendChild(document.createElement("style"));
	if (!ids) {
		pathStyle.textContent = "";
		return;
	}
	const keep = ids.map((id) => `[data-el="${id}"]`).join(",") || "#none";
	const marks = ids.map((id) => `[data-mark="${id}"]`).join(",") || "#none";
	pathStyle.textContent = `.cv--present #cv-layer > [data-type="arrow"]:not(${keep}), .cv--present #cv-layer > [data-type="line"]:not(${keep}), .cv--present [data-mark]:not(${marks}) { display: none !important; } .cv--present.cv--no-arrows :is(${keep}, ${marks}) { display: inline !important; }`;
}

/** Dashed outlines round what is kept in view. */
function paintKept() {
	const g = spot?.querySelector(".cv-kept");
	if (!g) return;
	const vis = visibleEls().filter((e) => kept.has(e.id));
	const cards = new Map();
	for (const e of vis) cards.set(e.sub || e.group || e.id, [...(cards.get(e.sub || e.group || e.id) || []), e]);
	g.innerHTML = [...cards.values()].map((list) => boxOf(list)).map((b) => `<rect x="${b.x - 8}" y="${b.y - 8}" width="${b.w + 16}" height="${b.h + 16}" rx="12" vector-effect="non-scaling-stroke"/>`).join("");
}

// ---- Making room: what sits between shown cards steps aside -------------------------

/** Slides things to new places (id -> { x, y }) in a moment, then calls done. */
function glide(to, done) {
	cancelAnimationFrame(glideAt);
	const byId = elsById();
	const from = new Map();
	for (const id of to.keys()) {
		const e = byId.get(id);
		if (e) from.set(id, { x: e.x, y: e.y });
	}
	const put = (k) => {
		for (const [id, p] of to) {
			const e = byId.get(id);
			const a = from.get(id);
			if (!e || !a) continue;
			e.x = a.x + (p.x - a.x) * k;
			e.y = a.y + (p.y - a.y) * k;
			touch(id, "move");
		}
	};
	if (reduced() || !to.size) {
		put(1);
		done();
		return;
	}
	const t0 = performance.now();
	const step = (t) => {
		const k = Math.min(1, (t - t0) / 360);
		put(1 - Math.pow(1 - k, 3));
		if (k < 1) glideAt = requestAnimationFrame(step);
		else done();
	};
	glideAt = requestAnimationFrame(step);
}

/**
 * The cards that lie across the lines of what is shown are moved clear of them,
 * and everything moved before goes back. `lineIds` null: all back.
 * Works from where each card was before, so one step never builds on the last.
 */
function makeRoom(lineIds) {
	const byId = elsById();
	const vis = visibleEls();
	const orig = (e) => ({ ...e, ...(home.get(e.id) || {}) });
	const to = new Map(home); // everything goes home unless it is moved again below
	const moved = new Map();
	const lines = (lineIds || []).slice(0, 24).map((id) => byId.get(id)).filter((l) => l && isLinear(l) && l.from && l.to);
	if (lines.length) {
		const pinned = new Set();
		const segs = [];
		for (const l of lines) {
			const ends = [l.from, l.to].map((x) => byId.get(x.id));
			if (ends.some((x) => !x)) continue;
			for (const e of ends) for (const c of cardOf(e, vis)) pinned.add(c.id);
			const [a, b] = ends.map((e) => {
				const o = orig(e);
				return [o.x + o.w / 2, o.y + o.h / 2];
			});
			segs.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
		}
		const groups = new Map();
		for (const e of vis) {
			if (isLinear(e) || e.type === "frame" || e.type === "comment" || pinned.has(e.id)) continue;
			const k = e.sub ? "s" + e.sub : e.group ? "g" + e.group : e.id;
			groups.set(k, [...(groups.get(k) || []), e]);
		}
		const units = [];
		for (const [key, list] of groups) {
			if (list.some((e) => e.locked)) continue;
			const b = boundsOf(list.map(orig));
			if (b) units.push({ key, list, x: b.x, y: b.y, w: b.w, h: b.h });
		}
		for (const [key, [dx, dy]] of roomFor(units, segs, 28)) {
			for (const e of units.find((u) => u.key === key).list) {
				const o = orig(e);
				if (!home.has(e.id)) moved.set(e.id, { x: e.x, y: e.y });
				to.set(e.id, { x: o.x + dx, y: o.y + dy });
			}
		}
	}
	for (const [id, p] of moved) home.set(id, p);
	if (!to.size) return;
	glide(to, () => {
		// What is back where it began is no longer kept.
		for (const [id, p] of [...home]) {
			const e = byId.get(id);
			if (e && Math.abs(e.x - p.x) < 0.5 && Math.abs(e.y - p.y) < 0.5) home.delete(id);
		}
	});
}

/** Spotlight turned on or off: dim round what is shown, and zoom in on it. */
function spotNow() {
	const shown = lastBox && withKept(lastBox);
	setSpot(shown);
	if (shown && prefs.spot && prefs.zoom) flyTo(shown);
}

function focusBox(box, lines = null) {
	makeRoom(lines);
	focus = { key: box.key };
	lastBox = box;
	lastLines = lines;
	setPath(lines);
	const shown = withKept(box);
	if (prefs.zoom) flyTo(shown);
	setSpot(shown);
	paintKept();
}

/** A new step: the one shown now goes on the trail, for Backspace. */
function go(box, lines = null) {
	if (lastBox) trail.push({ box: lastBox, lines: lastLines });
	if (trail.length > 50) trail.shift();
	focusBox(box, lines);
}

function back() {
	const prev = trail.pop();
	if (prev) focusBox(prev.box, prev.lines);
	else seeAll();
}

function seeAll() {
	focus = null;
	lastBox = null;
	lastLines = null;
	setPath(null);
	makeRoom(null);
	stepAt = -1;
	setSpot(null);
	paintKept();
	const box = boxOf(visibleEls().filter((e) => e.type !== "comment" && (prefs.arrows || !isLinear(e))));
	if (box) flyTo(box, 1.5);
}

// ---- Tapping: what a tap picks, and the next wider thing ---------------------------

/** The smallest frame whose room holds the point: a tap inside a frame picks the frame. */
function frameAt(p) {
	let best = null;
	for (const f of visibleEls()) {
		if (f.type !== "frame" || p[0] < f.x || p[0] > f.x + f.w || p[1] < f.y - 24 || p[1] > f.y + f.h) continue;
		if (!best || f.w * f.h < best.w * best.h) best = f;
	}
	return best;
}

/** From the thing tapped to wider and wider: its small group, the group around, each frame it is in. */
function ladderOf(el) {
	const vis = visibleEls().filter((e) => !isLinear(e));
	const small = el.sub ? (e) => e.sub === el.sub : el.group ? (e) => e.group === el.group && !e.sub : (e) => e.id === el.id;
	const levels = [isLinear(el) ? [el] : vis.filter(small)];
	if (el.sub) levels.push(vis.filter((e) => e.group === el.group));
	const frames = vis.filter((f) => f.type === "frame" && f.id !== el.id).sort((a, b) => a.w * a.h - b.w * b.h);
	let box = boxOf(levels[levels.length - 1]);
	for (const f of frames) {
		if (box && contains(bounds(f), box)) {
			levels.push([f]);
			box = boxOf([f]);
		}
	}
	const seen = new Set();
	return levels.map(boxOf).filter((b) => b && !seen.has(b.key) && seen.add(b.key));
}

/** A thing's card: its small group, its group, or itself. */
function cardOf(el, vis) {
	if (el.sub) return vis.filter((e) => e.sub === el.sub);
	if (el.group) return vis.filter((e) => e.group === el.group && !e.sub);
	return [el];
}

/** The lines `lines` and the cards at their ends (with `start`, the card they leave or reach). */
function linked(start, lines, vis) {
	const ids = new Set(start.map((e) => e.id));
	const things = [...start];
	for (const l of lines) {
		for (const end of [l.from, l.to]) {
			const e = end && vis.find((x) => x.id === end.id);
			if (!e || ids.has(e.id)) continue;
			for (const c of cardOf(e, vis)) if (!ids.has(c.id) && ids.add(c.id)) things.push(c);
		}
	}
	const box = boxOf([...things, ...lines]);
	return box && { ...box, lines: lines.map((l) => l.id) };
}

/** A journey step from a thing: its card, every line touching it, and the cards those reach. Null when no line touches it. */
function journeyOf(el, vis) {
	const card = cardOf(el, vis);
	const ids = new Set(card.map((e) => e.id));
	const lines = vis.filter((l) => isLinear(l) && ((l.from && ids.has(l.from.id)) || (l.to && ids.has(l.to.id))));
	return lines.length ? linked(card, lines, vis) : null;
}

/** Shift+tap: a card is kept in view through the steps, or let go. */
function toggleKept(el) {
	const card = cardOf(el, visibleEls());
	const has = card.some((e) => kept.has(e.id));
	for (const e of card) has ? kept.delete(e.id) : kept.add(e.id);
	toast(has ? "Let go" : "Kept in view. Shift+tap it again to let go.", 1600);
	if (lastBox) focusBox(lastBox, lastLines);
	else paintKept();
}

function tap(cx, cy, shift = false) {
	const p = toBoard(cx, cy);
	const tol = 6 / cv.view.z;
	const list = visibleEls();
	let hit = null;
	for (let i = list.length - 1; i >= 0 && !hit; i--) {
		const e = list[i];
		if (e.type === "comment" || (isLinear(e) && !prefs.arrows)) continue;
		if (hitTest(e, p, tol, elsById())) hit = e;
	}
	hit ||= frameAt(p);
	if (!hit) return seeAll();
	if (shift && !isLinear(hit)) return toggleKept(hit);
	const vis = visibleEls();
	// An arrow: it, and the two cards it joins.
	if (isLinear(hit)) {
		const b = linked([], [hit], vis);
		return b && go(b, b.lines);
	}
	// A journey first (the thing with all its lines and what they reach), then its card, its group, each frame.
	const first = prefs.journey ? journeyOf(hit, vis) : null;
	const ladder = [...(first ? [first] : []), ...ladderOf(hit).filter((b) => !first || b.key !== first.key)];
	const at = focus ? ladder.findIndex((b) => b.key === focus.key) : -1;
	// Tapping what is already shown goes one wider; past the widest, everything.
	if (at + 1 >= ladder.length) return seeAll();
	go(ladder[at + 1], ladder[at + 1].lines || null);
}

// ---- Stepping: the frames in reading order, else the groups ------------------------

function steps() {
	const vis = visibleEls().filter((e) => !isLinear(e) && e.type !== "comment");
	const frames = vis.filter((f) => f.type === "frame" && !vis.some((o) => o.type === "frame" && o !== f && contains(bounds(o), bounds(f))));
	let boxes;
	if (frames.length) boxes = frames.map((f) => boxOf([f]));
	else {
		const units = new Map();
		for (const e of vis) {
			const k = e.sub || e.group || e.id;
			units.set(k, [...(units.get(k) || []), e]);
		}
		boxes = [...units.values()].slice(0, 300).map(boxOf);
	}
	// Rows from the top, left to right in each.
	return boxes.filter(Boolean).sort((a, b) => Math.round(a.y / 120) - Math.round(b.y / 120) || a.x - b.x);
}

function step(d) {
	const list = steps();
	if (!list.length) return;
	stepAt = Math.min(list.length - 1, Math.max(0, stepAt + d));
	focusBox(list[stepAt]);
}

// ---- The rail ----------------------------------------------------------------------

const BUTTONS = [
	["edit", "Edit (Alt+E)", I.edit],
	"-",
	["all", "See all (Home)", I.all],
	["prev", "Previous (Left arrow)", I.prev],
	["next", "Next (Right arrow or Space)", I.next],
	"-",
	["zoom", "Zoom to what you tap (Z)", I.zoom],
	["journey", "Journey: a tap follows the thing's lines (J)", I.journey],
	["spot", "Spotlight (S)", I.spot],
	["arrows", "Hide arrows (A)", I.arrows],
	["layout", "Auto layout when folding (L)", ICONS.layoutColumn],
	"-",
	["shut", "Collapse all", ICONS.fold],
	["open", "Expand all", ICONS.unfold],
	"-",
	["full", "Fullscreen (F)", ICONS.fullscreen],
];
// The switches: what each one does when it is on.
const SWITCH = { zoom: (v) => v, spot: (v) => v, arrows: (v) => !v, layout: (v) => v, journey: (v) => v };

function paintRail() {
	if (!panel) return;
	for (const b of panel.querySelectorAll("[data-p]")) {
		const k = b.dataset.p;
		if (k in SWITCH) b.setAttribute("aria-pressed", String(SWITCH[k](prefs[k])));
	}
	dom.root.classList.toggle("cv--no-arrows", !prefs.arrows);
	cv.layoutOnFold = prefs.layout;
}

function build() {
	const rail = document.createElement("div");
	rail.className = "cv__tools cv-present";
	rail.setAttribute("role", "toolbar");
	rail.setAttribute("aria-label", "Presenting");
	rail.innerHTML = BUTTONS.map((b) => (b === "-" ? '<span class="cv-present__sep" aria-hidden="true"></span>' : `<button type="button" class="cv-tool" data-p="${b[0]}" title="${b[1]}" aria-label="${b[1].replace(/ \(.*/, "")}"${b[0] in SWITCH ? ' aria-pressed="false"' : ""}>${b[2]}</button>`)).join("");
	rail.addEventListener("click", async (e) => {
		const b = e.target.closest("[data-p]");
		if (!b) return;
		const k = b.dataset.p;
		if (k in SWITCH) {
			prefs[k] = !prefs[k];
			savePrefs();
			paintRail();
			if (k === "spot") spotNow();
			return;
		}
		if (k === "edit") exitPresent();
		else if (k === "all") seeAll();
		else if (k === "prev") step(-1);
		else if (k === "next") step(1);
		else if (k === "full") $('[data-view="full"]')?.click();
		else (await import("./fold.js")).foldAll(k === "shut");
	});
	dom.root.append(rail);
	return rail;
}

// ---- Keys, taps, and what is held back ---------------------------------------------

/** The keys while presenting (controllers/canvas/canvas.js passes them on). */
export function keys(e) {
	if (e.ctrlKey || e.metaKey || e.altKey) return;
	const k = e.key.toLowerCase();
	const toggle = (name) => {
		prefs[name] = !prefs[name];
		savePrefs();
		paintRail();
		if (name === "spot") spotNow();
	};
	if (["arrowright", "arrowdown", "pagedown", " "].includes(k)) step(1);
	else if (["arrowleft", "arrowup", "pageup"].includes(k)) step(-1);
	else if (k === "home" || k === "0" || k === "escape") seeAll();
	else if (k === "backspace") back();
	else if (k === "j") toggle("journey");
	else if (k === "k") {
		kept.clear();
		if (lastBox) focusBox(lastBox, lastLines);
		else paintKept();
	}
	else if (k === "a") toggle("arrows");
	else if (k === "s") toggle("spot");
	else if (k === "z") toggle("zoom");
	else if (k === "l") toggle("layout");
	else if (k === "f") $('[data-view="full"]')?.click();
	else return;
	e.preventDefault();
}

/**
 * What a hand on the board would pull: a card with its group, or a frame by its
 * name strip, with everything inside it, so what is inside is never left behind.
 */
function dragIds(p) {
	const list = visibleEls();
	const tol = 6 / cv.view.z;
	for (let i = list.length - 1; i >= 0; i--) {
		const e = list[i];
		if (e.type === "comment" || isLinear(e)) continue;
		if (e.type === "frame") {
			if (p[0] >= e.x && p[0] <= e.x + e.w && p[1] >= e.y - 24 && p[1] <= e.y + 18) return [e.id, ...held(els(), e)];
		} else if (hitTest(e, p, tol, elsById())) return cardOf(e, list).map((x) => x.id);
	}
	return null;
}

const onDown = (e) => {
	down = e.isPrimary && e.button === 0 && !e.target.closest("[data-fold]") ? { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId } : null;
	drag = null;
	const ids = down && dragIds(toBoard(e.clientX, e.clientY));
	// A card is pulled by hand, so the board does not pan under it. The tap still works.
	if (ids) {
		drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ids, on: false };
		e.stopImmediatePropagation();
	}
};
const onMove = (e) => {
	if (!drag || e.pointerId !== drag.id) return;
	if (!drag.on) {
		if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) <= 6) return;
		// What was moved for room now stays where it is put.
		drag.on = true;
		cancelAnimationFrame(glideAt);
		for (const id of drag.ids) home.delete(id);
	}
	const k = 1 / cv.view.z;
	const dx = (e.clientX - drag.x) * k;
	const dy = (e.clientY - drag.y) * k;
	drag.x = e.clientX;
	drag.y = e.clientY;
	const byId = elsById();
	for (const id of drag.ids) {
		const t = byId.get(id);
		if (!t || t.locked || (isLinear(t) && (t.from || t.to))) continue;
		moveBy(t, dx, dy);
		touch(id, isLinear(t) ? "line" : "move");
	}
};
const onUp = (e) => {
	drag = null;
	const d = down;
	down = null;
	if (!d || e.pointerId !== d.id || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 500) return;
	tap(e.clientX, e.clientY, e.shiftKey);
};
// Nothing edits while presenting: no menus, no text in place, no paste or drop.
const refuse = (e) => {
	e.preventDefault();
	e.stopPropagation();
};
const REFUSED = ["dblclick", "contextmenu", "paste", "cut", "drop"];

// ---- On and off --------------------------------------------------------------------

/** Starts presenting. */
export async function enterPresent() {
	if (on || starting) return;
	starting = true;
	try {
		await import("../../styles/pages/canvas-present.css");
	} finally {
		starting = false;
	}
	if (on) return;
	on = true;
	loadPrefs();
	cv.present = true;
	deselect();
	pointerHooks.closePops();
	before = JSON.stringify(els());
	const html = document.documentElement;
	saved = { view: { ...cv.view }, tool: cv.tool, full: html.classList.contains("cv-full") };
	pointerHooks.setTool("hand");
	dom.root.classList.add("cv--present");
	panel = build();
	paintRail();
	dom.svg.addEventListener("pointerdown", onDown, true);
	window.addEventListener("pointermove", onMove);
	dom.svg.addEventListener("pointerup", onUp);
	for (const t of REFUSED) dom.root.addEventListener(t, refuse, true);
	// The tabs step aside too, as in fullscreen.
	ranFull = !saved.full;
	if (ranFull) $('[data-view="full"]')?.click();
	forgetRect();
	schedule();
	seeAll();
	toast("Presenting. Tap a thing to zoom to it. Alt+E to edit.", 2400);
}

/** Back to editing: what folding moved while presenting is put back. */
export function exitPresent() {
	if (!on) return;
	on = false;
	cv.present = false;
	cv.layoutOnFold = true;
	cancelAnimationFrame(flight);
	cancelAnimationFrame(glideAt);
	home.clear();
	drag = null;
	dom.svg.removeEventListener("pointerdown", onDown, true);
	window.removeEventListener("pointermove", onMove);
	dom.svg.removeEventListener("pointerup", onUp);
	for (const t of REFUSED) dom.root.removeEventListener(t, refuse, true);
	dom.root.classList.remove("cv--present", "cv--no-arrows");
	panel?.remove();
	panel = null;
	spot?.remove();
	spot = null;
	focus = null;
	stepAt = -1;
	lastBox = null;
	lastLines = null;
	trail = [];
	kept.clear();
	pathStyle?.remove();
	pathStyle = null;
	let changed = false;
	if (JSON.stringify(els()) !== before) {
		currentPage().elements = JSON.parse(before);
		cv.selected.clear();
		changed = true;
	}
	cv.view = saved.view;
	pointerHooks.setTool(saved.tool);
	if (ranFull) $('[data-view="full"]')?.click();
	forgetRect();
	touchAll();
	if (changed) {
		saveNow();
		toast("Back to editing. What folding moved was put back.", 2400);
	}
}

export const presenting = () => on;
