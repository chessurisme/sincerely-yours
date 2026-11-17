// Presenting the Canvas: Alt+P hides the editing tools and leaves a slim rail on
// the left; Alt+E goes back to editing. While presenting, a tap on a thing zooms
// to it; tapping it again widens to its group, then the frame around it, then
// everything. Build (B, on at first): the board starts with one card and each Next
// (or tap) shows one more, in the way the arrows read, with its arrows and frame. The rail: See all, Previous / Next (the frames in reading order,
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
import { crosses } from "../../models/canvas-room.js";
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
	build: svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1" stroke-dasharray="2 2"/><rect x="3" y="14" width="7" height="7" rx="1" stroke-dasharray="2 2"/><path d="M17.5 14v7M14 17.5h7"/>'),
	journey: svg('<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>'),
};

const KEY = "sy-present";
const DEFAULTS = { zoom: true, spot: false, arrows: true, layout: true, journey: true, build: true };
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
let plan = null; // build: the order the cards are shown in (see buildPlan)
let built = 0; // build: how many of them are shown now
let buildStyle = null; // the <style> that fades away what is not shown yet
const unseen = new Set(); // the ids it fades, which taps and pulls then skip
let hideStyle = null; // the <style> that fades away what lies across a single arrow
const hidden = new Set(); // the ids it fades, which taps and pulls then skip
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

const KEEP = 140; // the space left between two things that are drawn close together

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
 * Runs fn with what was moved for room back at its first place, then puts it as
 * it was. Boxes and keys are always worked out from where things began, so a step
 * never builds on the one before, and nothing flickers on screen.
 */
function atHome(fn) {
	const byId = elsById();
	const now = [];
	for (const [id, p] of home) {
		const e = byId.get(id);
		if (!e) continue;
		now.push([e, e.x, e.y]);
		e.x = p.x;
		e.y = p.y;
	}
	try {
		return fn();
	} finally {
		for (const [e, x, y] of now) {
			e.x = x;
			e.y = y;
		}
	}
}

/** Whether a thing is not on the board now: faded across an arrow's way, or not built yet. */
const gone = (id) => hidden.has(id) || unseen.has(id);

/** What lies across an arrow's way is faded away (and cannot be tapped or pulled), or all is shown again. */
function setHidden(ids) {
	hidden.clear();
	for (const id of ids) hidden.add(id);
	hideStyle ||= document.head.appendChild(document.createElement("style"));
	hideStyle.textContent = hidden.size ? `${[...hidden].map((id) => `.cv--present [data-el="${id}"]`).join(",")} { opacity: 0 !important; pointer-events: none !important; }` : "";
}

/** A thing as what moves with it: a frame with all it holds, else its card. */
function unitOf(e, vis) {
	if (e.type !== "frame") return cardOf(e, vis);
	const byId = elsById();
	return [e, ...held(els(), e).map((id) => byId.get(id)).filter((x) => x && !isLinear(x))];
}

/** The point on one side of a thing, where an arrow meets it (the middle when it has no side). */
function anchor(e, side) {
	if (side === "l") return [e.x, e.y + e.h / 2];
	if (side === "r") return [e.x + e.w, e.y + e.h / 2];
	if (side === "t") return [e.x + e.w / 2, e.y];
	if (side === "b") return [e.x + e.w / 2, e.y + e.h];
	return [e.x + e.w / 2, e.y + e.h / 2];
}

/** The straight way a line takes between the two things it joins, or null. */
function wayOf(l) {
	const byId = elsById();
	const a = byId.get(l.from.id);
	const b = byId.get(l.to.id);
	if (!a || !b) return null;
	const [x1, y1] = anchor(a, l.from.side);
	const [x2, y2] = anchor(b, l.to.side);
	return { x1, y1, x2, y2 };
}

/**
 * Whatever lies across the ways of the lines shown is put away: a frame goes with
 * everything it holds (never one an end of a line sits in), and a card goes whole,
 * an icon with its name. The ends themselves are never touched.
 */
function hideAcross(lines, vis, out) {
	const byId = elsById();
	const all = els();
	const ways = [];
	const pinned = new Set();
	for (const l of lines) {
		const w = wayOf(l);
		if (!w) continue;
		ways.push(w);
		for (const end of [l.from, l.to]) for (const e of unitOf(byId.get(end.id), vis)) pinned.add(e.id);
	}
	const ends = vis.filter((e) => pinned.has(e.id)).map(bounds);
	const across = (b, pad) => ways.some((w) => crosses(w, b, pad));
	for (const fr of vis) {
		if (fr.type !== "frame" || pinned.has(fr.id) || ends.some((b) => contains(bounds(fr), b)) || !across(bounds(fr), 16)) continue;
		out.hide.add(fr.id);
		for (const id of held(all, fr)) if (!pinned.has(id)) out.hide.add(id);
	}
	const cards = new Map();
	for (const e of vis) {
		if (isLinear(e) || e.type === "frame" || e.type === "comment" || pinned.has(e.id) || out.hide.has(e.id)) continue;
		const k = e.sub ? "s" + e.sub : e.group ? "g" + e.group : e.id;
		cards.set(k, [...(cards.get(k) || []), e]);
	}
	for (const list of cards.values()) if (across(boundsOf(list), 12)) for (const e of list) out.hide.add(e.id);
	return pinned;
}

/**
 * One arrow shown on its own: what lies across it is put away, and the far end is
 * brought up close to the near one, so the two read as joined. Measured where
 * things began (call it inside atHome).
 */
function planArrow(l, vis, out) {
	const byId = elsById();
	const a = byId.get(l.from.id);
	const b = byId.get(l.to.id);
	const w = wayOf(l);
	if (!a || !b || !w) return;
	const pinned = hideAcross([l], vis, out);
	const A = unitOf(a, vis);
	const B = unitOf(b, vis);
	const ba = boundsOf(A);
	const bb = boundsOf(B);
	// The far end moves up along the way it lies in, unless it is a card inside a frame that stays.
	const flat = Math.abs(w.x2 - w.x1) >= Math.abs(w.y2 - w.y1);
	const sign = Math.sign(flat ? w.x2 - w.x1 : w.y2 - w.y1) || 1;
	const gap = flat ? (sign > 0 ? bb.x - (ba.x + ba.w) : ba.x - (bb.x + bb.w)) : sign > 0 ? bb.y - (ba.y + ba.h) : ba.y - (bb.y + bb.h);
	const framed = b.type !== "frame" && vis.some((fr) => fr.type === "frame" && !out.hide.has(fr.id) && contains(bounds(fr), bb));
	let move = 0;
	if (gap > KEEP && !framed) {
		// Stop short of anything else in view, so two things never end up on top of each other.
		const others = vis.filter((e) => !isLinear(e) && e.type !== "comment" && !pinned.has(e.id) && !out.hide.has(e.id)).map(bounds);
		const meets = (p, q) => p.x < q.x + q.w + 12 && p.x + p.w + 12 > q.x && p.y < q.y + q.h + 12 && p.y + p.h + 12 > q.y;
		let part = 10;
		for (; part > 0; part--) {
			const m = (-sign * (gap - KEEP) * part) / 10;
			if (!others.some((o) => meets(flat ? { ...bb, x: bb.x + m } : { ...bb, y: bb.y + m }, o))) break;
		}
		move = (-sign * (gap - KEEP) * part) / 10;
		for (const e of part ? B : []) {
			out.from.set(e.id, { x: e.x, y: e.y });
			out.moves.set(e.id, { x: e.x + (flat ? move : 0), y: e.y + (flat ? 0 : move) });
		}
	}
	out.box = boxOf([...A, ...B.map((e) => ({ ...e, x: e.x + (flat ? move : 0), y: e.y + (flat ? 0 : move) }))]);
}

/**
 * Sets the board for the lines about to be shown (ids, or null for all of it):
 * what was moved goes back, and what is in the way is put away.
 * Returns where the shown things end up as a box, when it is not where they were.
 */
function makeRoom(lineIds) {
	setHidden([]);
	const byId = elsById();
	const to = new Map(home); // everything goes home unless it is moved again below
	let box = null;
	const lines = (lineIds || []).slice(0, 24).map((id) => byId.get(id)).filter((l) => l && isLinear(l) && l.from && l.to);
	if (lines.length) {
		const out = { moves: new Map(), from: new Map(), hide: new Set(), box: null };
		atHome(() => (lines.length === 1 ? planArrow(lines[0], visibleEls(), out) : hideAcross(lines, visibleEls(), out)));
		for (const [id, p] of out.moves) {
			if (!home.has(id)) home.set(id, out.from.get(id));
			to.set(id, p);
		}
		setHidden(out.hide);
		box = out.box;
	}
	if (to.size) {
		glide(to, () => {
			// What is back where it began is no longer kept.
			for (const [id, p] of [...home]) {
				const e = byId.get(id);
				if (e && Math.abs(e.x - p.x) < 0.5 && Math.abs(e.y - p.y) < 0.5) home.delete(id);
			}
		});
	}
	return box;
}

/** Spotlight turned on or off: dim round what is shown, and zoom in on it. */
function spotNow() {
	const shown = lastBox && withKept(lastBox);
	setSpot(shown);
	if (shown && prefs.spot && prefs.zoom) flyTo(shown);
}

function focusBox(box, lines = null, max = MAX_FOCUS) {
	// Where the shown things end up can differ from where they were (a far end brought close).
	const placed = makeRoom(lines);
	const at = placed ? { ...placed, key: box.key } : box;
	focus = { key: box.key };
	lastBox = at;
	lastLines = lines;
	setPath(lines);
	const shown = withKept(at);
	if (prefs.zoom) flyTo(shown, max);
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
	if (plan && built < plan.order.length) {
		built = plan.order.length;
		applyBuild();
	}
	focus = null;
	lastBox = null;
	lastLines = null;
	setPath(null);
	makeRoom(null);
	stepAt = -1;
	setSpot(null);
	paintKept();
	const box = atHome(() => boxOf(visibleEls().filter((e) => e.type !== "comment" && (prefs.arrows || !isLinear(e)))));
	if (box) flyTo(box, 1.5);
}

// ---- Tapping: what a tap picks, and the next wider thing ---------------------------

/** The smallest frame whose room holds the point: a tap inside a frame picks the frame. */
function frameAt(p) {
	let best = null;
	for (const f of visibleEls()) {
		if (f.type !== "frame" || gone(f.id) || p[0] < f.x || p[0] > f.x + f.w || p[1] < f.y - 24 || p[1] > f.y + f.h) continue;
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
	// The lines are not in the box: they run between the cards, and the cards may be moved from where a line was last drawn.
	const box = boxOf(things);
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
	// While the board is being built, a tap shows the next card, as Next does.
	if (building()) return reveal(1);
	const p = toBoard(cx, cy);
	const tol = 6 / cv.view.z;
	const list = visibleEls();
	let hit = null;
	for (let i = list.length - 1; i >= 0 && !hit; i--) {
		const e = list[i];
		if (e.type === "comment" || gone(e.id) || (isLinear(e) && !prefs.arrows)) continue;
		if (hitTest(e, p, tol, elsById())) hit = e;
	}
	hit ||= frameAt(p);
	if (!hit) return seeAll();
	if (shift && !isLinear(hit)) return toggleKept(hit);
	// Worked out where things began, so keys and boxes agree from one step to the next.
	const next = atHome(() => {
		const vis = visibleEls();
		// An arrow: it, and the two cards it joins.
		if (isLinear(hit)) {
			const b = linked([], [hit], vis);
			return b && { box: b, lines: b.lines };
		}
		// A journey first (the thing with all its lines and what they reach), then its card, its group, each frame.
		const first = prefs.journey ? journeyOf(hit, vis) : null;
		const ladder = [...(first ? [first] : []), ...ladderOf(hit).filter((b) => !first || b.key !== first.key)];
		const at = focus ? ladder.findIndex((b) => b.key === focus.key) : -1;
		// Tapping what is already shown goes one wider; past the widest, everything.
		if (at + 1 >= ladder.length) return "all";
		return { box: ladder[at + 1], lines: ladder[at + 1].lines || null };
	});
	if (next === "all") return seeAll();
	if (next) go(next.box, next.lines);
}

// ---- Building: one card at a time -------------------------------------------------

const building = () => !!plan && prefs.build && built < plan.order.length;

/**
 * The order to show the board in. A card is a step (an icon and its name together), and so
 * is a frame an arrow ends at; any other frame comes with its first card. From the cards
 * nothing points at, leftmost first, it follows the arrows, nearest first, each row top to
 * bottom; what no arrow reaches comes last, top to bottom. Measured where things began.
 */
function buildPlan() {
	const all = els().filter((e) => e.type !== "comment");
	const arrows = all.filter((l) => isLinear(l) && l.from && l.to);
	const endFrames = new Set(arrows.flatMap((l) => [l.from.id, l.to.id]).filter((id) => all.find((e) => e.id === id)?.type === "frame"));
	const keyOf = (e) => (e.type === "frame" ? "f" + e.id : e.sub ? "s" + e.sub : e.group ? "g" + e.group : e.id);
	const units = new Map();
	const unitOfId = new Map();
	for (const e of all) {
		if (isLinear(e) || (e.type === "frame" && !endFrames.has(e.id))) continue;
		const k = keyOf(e);
		if (!units.has(k)) units.set(k, { key: k, ids: [], els: [] });
		units.get(k).ids.push(e.id);
		units.get(k).els.push(e);
		unitOfId.set(e.id, k);
	}
	for (const u of units.values()) u.box = boundsOf(u.els);
	const lines = [];
	const out = new Map([...units.keys()].map((k) => [k, new Set()]));
	const into = new Map([...units.keys()].map((k) => [k, 0]));
	for (const l of arrows) {
		const a = unitOfId.get(l.from.id);
		const b = unitOfId.get(l.to.id);
		if (!a || !b) continue;
		lines.push({ id: l.id, a, b });
		if (a !== b && !out.get(a).has(b)) {
			out.get(a).add(b);
			into.set(b, into.get(b) + 1);
		}
	}
	const byRow = (p, q) => Math.round(p.box.y / 60) - Math.round(q.box.y / 60) || p.box.x - q.box.x;
	const byColumn = (p, q) => Math.round(p.box.x / 200) - Math.round(q.box.x / 200) || p.box.y - q.box.y;
	const list = [...units.values()];
	const sources = list.filter((u) => !into.get(u.key) && out.get(u.key).size).sort(byColumn);
	const order = [];
	const seen = new Set();
	const walk = (first) => {
		const queue = [first];
		seen.add(first.key);
		while (queue.length) {
			const u = queue.shift();
			order.push(u);
			for (const u2 of [...out.get(u.key)].map((k) => units.get(k)).filter((n) => !seen.has(n.key)).sort(byRow)) {
				seen.add(u2.key);
				queue.push(u2);
			}
		}
	};
	for (const u of sources) if (!seen.has(u.key)) walk(u);
	for (const u of list.sort(byRow)) if (!seen.has(u.key)) walk(u);
	// A frame shows with the first of the cards it holds, so it is never an empty box on its own.
	const frames = all.filter((e) => e.type === "frame").map((fr) => ({ id: fr.id, own: endFrames.has(fr.id) ? "f" + fr.id : null, kids: new Set(held(all, fr).map((id) => unitOfId.get(id)).filter(Boolean)) }));
	return { order, lines, frames, free: arrows.length === all.filter(isLinear).length ? [] : all.filter((e) => isLinear(e) && !(e.from && e.to)).map((e) => e.id), ids: all.map((e) => e.id) };
}

/** Shows the first `built` steps of the plan, and fades away the rest. */
function applyBuild() {
	const shownKeys = new Set(plan.order.slice(0, built).map((u) => u.key));
	const show = new Set();
	for (const u of plan.order.slice(0, built)) for (const id of u.ids) show.add(id);
	for (const fr of plan.frames) if ((fr.own && shownKeys.has(fr.own)) || [...fr.kids].some((k) => shownKeys.has(k))) show.add(fr.id);
	for (const l of plan.lines) if (shownKeys.has(l.a) && shownKeys.has(l.b)) show.add(l.id);
	if (built >= plan.order.length) for (const id of plan.free) show.add(id);
	unseen.clear();
	for (const id of plan.ids) if (!show.has(id)) unseen.add(id);
	buildStyle ||= document.head.appendChild(document.createElement("style"));
	// An arrow's label is a node of its own, over everything, so it goes with its arrow.
	buildStyle.textContent = unseen.size ? `${[...unseen].map((id) => `.cv--present [data-el="${id}"], .cv--present [data-mark="${id}"]`).join(",")} { opacity: 0 !important; pointer-events: none !important; }` : "";
}

/** Shows the newest card with the shown ones its arrows join it to, so it is never seen alone. */
function focusNewest() {
	const u = plan.order[built - 1];
	if (!u) return;
	const near = new Set([u.key]);
	for (const l of plan.lines) {
		if (l.a === u.key) near.add(l.b);
		if (l.b === u.key) near.add(l.a);
	}
	const shown = plan.order.slice(0, built).filter((n) => near.has(n.key));
	const box = atHome(() => boxOf(shown.flatMap((n) => n.els)));
	if (box) focusBox(box, null, 1.3);
}

/** One step further (or back). Stays on the first card at the start, and at the last at the end. */
function reveal(d) {
	if (!plan) return;
	const to = Math.min(plan.order.length, Math.max(1, built + d));
	if (to === built) {
		if (d > 0) toast("That is everything. Home shows it all.", 1600);
		return;
	}
	built = to;
	applyBuild();
	focusNewest();
}

/** Build turned on (from the first card) or off (everything shown). */
function startBuild() {
	plan = buildPlan();
	if (!plan.order.length) {
		plan = null;
		return seeAll();
	}
	setPath(null);
	built = 1;
	applyBuild();
	focusNewest();
}
function stopBuild() {
	if (plan) {
		built = plan.order.length;
		applyBuild();
	}
	plan = null;
	seeAll();
}
const buildPref = () => (prefs.build ? startBuild() : stopBuild());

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
	if (building()) return reveal(d);
	const list = atHome(steps);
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
	["build", "Build one card at a time (B)", I.build],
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
const SWITCH = { zoom: (v) => v, spot: (v) => v, arrows: (v) => !v, layout: (v) => v, journey: (v) => v, build: (v) => v };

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
			if (k === "build") buildPref();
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
		if (name === "build") buildPref();
	};
	if (["arrowright", "arrowdown", "pagedown", " "].includes(k)) step(1);
	else if (["arrowleft", "arrowup", "pageup"].includes(k)) step(-1);
	else if (k === "home" || k === "0" || k === "escape") seeAll();
	else if (k === "backspace") back();
	else if (k === "j") toggle("journey");
	else if (k === "b") toggle("build");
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
	const list = visibleEls().filter((e) => e.type !== "comment" && !isLinear(e) && !gone(e.id));
	// A frame's name strip first, so a card just under it does not take the grab. The strip is at
	// least 14 px tall on screen, however far out the board is.
	const up = Math.max(24, 14 / cv.view.z);
	for (let i = list.length - 1; i >= 0; i--) {
		const f = list[i];
		if (f.type === "frame" && p[0] >= f.x && p[0] <= f.x + f.w && p[1] >= f.y - up && p[1] <= f.y + 8) return [f.id, ...held(els(), f).filter((id) => !gone(id))];
	}
	for (let i = list.length - 1; i >= 0; i--) {
		const e = list[i];
		if (e.type !== "frame" && hitTest(e, p, 0, elsById())) return cardOf(e, list).map((x) => x.id);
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
		// A lock keeps a card from being edited, not from being shown; a locked frame goes with what it holds.
		if (!t || (isLinear(t) && (t.from || t.to))) continue;
		moveBy(t, dx, dy);
		touch(id, isLinear(t) ? "line" : "move");
	}
};
/** The hand is up, wherever it was let go (also outside the board). */
const endDrag = () => {
	drag = null;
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
	window.addEventListener("pointerup", endDrag);
	window.addEventListener("pointercancel", endDrag);
	dom.svg.addEventListener("pointerup", onUp);
	for (const t of REFUSED) dom.root.addEventListener(t, refuse, true);
	// The tabs step aside too, as in fullscreen.
	ranFull = !saved.full;
	if (ranFull) $('[data-view="full"]')?.click();
	forgetRect();
	schedule();
	if (prefs.build) startBuild();
	else seeAll();
	toast(plan ? "Presenting one card at a time. Tap or press Space for the next. B shows all." : "Presenting. Tap a thing to zoom to it. Alt+E to edit.", 2800);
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
	window.removeEventListener("pointerup", endDrag);
	window.removeEventListener("pointercancel", endDrag);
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
	hideStyle?.remove();
	hideStyle = null;
	hidden.clear();
	buildStyle?.remove();
	buildStyle = null;
	unseen.clear();
	plan = null;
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
