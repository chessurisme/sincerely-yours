// Folding on the Canvas: a thing that lines leave can be folded shut, and
// what its lines lead to is put away until it is opened again (the rules are
// models/canvas-folding.js: foldInfo, and models/canvas-mind.js for mind maps). Here
// is the doing of it, setting a mind map's branches in order, and the motion: the
// things fold into the one that hides them, the furthest first, and their
// lines draw back with them; opening lets them out again, the nearest first.
import { bounds, boundsOf, moveBy } from "../../models/canvas-boxes.js";
import { foldInfo, lineFlow } from "../../models/canvas-folding.js";
import { isLinear } from "../../models/canvas.js";
import { BAR, held, joinFrames, kidsOf, layoutFrame } from "../../models/canvas-layout.js";
import { foldUnder, mindLayout, organize } from "../../models/canvas-mind.js";
import { cv } from "../../models/canvas-session.js";
import { elementMarkup } from "../../views/canvas/render.js";
import { begin, change, ctx, els, elsById, end, foldBusy, folded, getEl, markOf, nodeOf, paintMark, schedule, showBox, touch } from "./core.js";

const TIME = 420; // ms one thing takes to fold
const STEP = 50; // ms between one ring of things and the next
const RINGS = 6; // rings further out than this go with the sixth
// A very big fold is kept quick: only the nearest things are moved frame by
// frame, and the rest go (or come) at once. More than this many, and a slide
// isn't drawn frame by frame either.
const MOST = 120;

let run = null; // the fold under way: { ids, frame }

/**
 * In a mind map, the branches close up round a fold (models/canvas-mind.js:
 * mindLayout). Moves the things and returns where each one that moved was:
 * Map(id -> { x, y } before).
 */
function closeUp(id, mustSit = null) {
	const was = new Map();
	const plan = mindLayout(els(), id);
	const ruled = ruledIds();
	// Opening: what comes back into view must already sit where the map puts it, else this wasn't a mind map, and nothing moves.
	if (plan && mustSit) for (const [k, y] of plan.ys) if (mustSit.has(k) && !ruled.has(k) && Math.abs(getEl(k).y - y) > 2) return was;
	if (plan) for (const [k, y] of plan.ys) if (!ruled.has(k)) place(was, k, getEl(k).x, y);
	return was;
}

/**
 * Whether what hangs from a thing is laid out as a mind map now (each branch
 * where the close-up would put it). Only then is it closed up: a diagram that
 * was placed by hand is left where it is, so folding never leaves things moved.
 */
function mindOrdered(id) {
	const plan = mindLayout(els(), id);
	if (!plan) return true;
	const ruled = ruledIds();
	for (const [k, y] of plan.ys) if (!ruled.has(k) && !getEl(k).locked && Math.abs(getEl(k).y - y) > 2) return false;
	return true;
}

/** What frames with an auto layout hold: they set where it goes, so a mind map's close-up leaves it be. */
function ruledIds() {
	const all = els();
	const ruled = new Set();
	for (const f of all) if (f.type === "frame" && f.layout && !f.collapsed) for (const id of held(all, f)) ruled.add(id);
	return ruled;
}

/** Moves one thing by dx, dy (a locked one stays), keeping where it was in `was`. */
function shove(was, e, dx, dy) {
	if (!e || e.locked) return;
	if (!was.has(e.id)) was.set(e.id, { x: e.x, y: e.y });
	e.x += dx;
	e.y += dy;
	touch(e.id, "move");
}

/** Puts a thing at x, y (a locked one stays), and what is grouped with it goes the same way. */
function place(was, id, x, y) {
	const e = getEl(id);
	if (!e || e.locked) return;
	const dx = x - e.x;
	const dy = y - e.y;
	if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
	// The small group it is in, if any, else the group: an icon and its name box stay together.
	const mates = e.group ? els().filter((o) => !isLinear(o) && o.group === e.group && (e.sub ? o.sub === e.sub : !o.sub)) : [e];
	for (const m of mates) shove(was, m, dx, dy);
}

/**
 * Sets the branches under a thing in order, as a mind map (models/
 * canvas-mind.js: organize), sliding them into place. Returns whether it
 * could: what is under it must be a tree.
 */
export function organizeMind(id) {
	const el = getEl(id);
	const plan = el && organize(els(), id);
	if (!plan) return false;
	finish();
	const was = new Map();
	begin();
	for (const [k, side] of plan.sides) {
		const l = getEl(k);
		l.from.side = side.from;
		l.to.side = side.to;
		touch(k);
	}
	for (const [k, x] of plan.xs) place(was, k, x, getEl(k).y);
	for (const [k, y] of plan.ys) place(was, k, getEl(k).x, y);
	end();
	if (was.size && !matchMedia("(prefers-reduced-motion: reduce)").matches) animate(el, [], false, was);
	return true;
}

/** Ends the motion under way at once, everything where it belongs. */
function finish() {
	if (!run) return;
	cancelAnimationFrame(run.frame);
	for (const id of run.ids) {
		foldBusy.delete(id);
		for (const n of [nodeOf(id), markOf(id)]) if (n) n.style.opacity = "";
		touch(id);
	}
	run = null;
}

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Moves a thing by dx, dy, keeping where it was in `was` for the slide. */
function nudge(was, e, dx, dy) {
	if (!e || e.locked || (!dx && !dy)) return;
	if (isLinear(e)) {
		moveBy(e, dx, dy);
		touch(e.id, "line");
	} else shove(was, e, dx, dy);
}

/** What stands under a frame, in its column (not what it holds): it makes room for the frame, or fills in. */
function below(f, bottom, except) {
	return els().filter((e) => {
		if (e.id === f.id || except.has(e.id) || (isLinear(e) && (e.from || e.to))) return false;
		const b = bounds(e);
		return b.y >= bottom - 1 && b.x < f.x + f.w && b.x + b.w > f.x;
	});
}

/**
 * Sets each frame that has an auto layout in order again, the smallest first,
 * so a frame that grew is fitted by the one around it. What it holds is worked
 * out before anything moves. `was` keeps where things were, for the slide.
 */
function reflow(was) {
	const all = els();
	const frames = all.filter((e) => e.type === "frame" && e.layout && !e.collapsed).sort((a, b) => a.w * a.h - b.w * b.h);
	if (!frames.length) return;
	// A frame sets in order the things it was given, not whatever is passing over it.
	// What a collapsed frame has folded away stays with it.
	const away = new Set(all.flatMap((e) => (e.type === "frame" && e.collapsed ? e.holds || [] : [])));
	const holds = new Map(frames.map((f) => [f.id, kidsOf(all, f).filter((id) => !away.has(id))]));
	const hidden = foldInfo(all).hidden;
	for (const f of frames) {
		const r = layoutFrame(all, f, holds.get(f.id), hidden);
		if (!r) continue;
		for (const [id, [dx, dy]] of r.moves) nudge(was, getEl(id), dx, dy);
		if (Math.abs(f.w - r.w) > 0.5 || Math.abs(f.h - r.h) > 0.5) {
			f.w = r.w;
			f.h = r.h;
			touch(f.id);
		}
	}
}

/**
 * A frame with a layout saved before it kept its own list takes what lies inside it,
 * before anything moves (and not what a collapsed frame has folded away).
 */
function settleKids() {
	const all = els();
	const away = new Set(all.flatMap((e) => (e.type === "frame" && e.collapsed ? e.holds || [] : [])));
	for (const f of all) if (f.type === "frame" && f.layout && !Array.isArray(f.kids)) f.kids = held(all, f).filter((id) => !away.has(id));
}

/** Gives frames an auto layout (row, column, grid) or takes it off (""), and/or a gap, and sets what is inside in order. */
export function setFrameLayout(ids, mode, gap) {
	finish();
	const was = new Map();
	begin();
	let root = null;
	for (const id of ids) {
		const f = getEl(id);
		if (f?.type !== "frame") continue;
		root = f;
		if (mode !== undefined) {
			// Turned on, it takes what lies inside it now; after that, only what is dragged in.
			if (mode && !f.layout) f.kids = held(els(), f);
			if (mode) f.layout = mode;
			else {
				delete f.layout;
				delete f.kids;
			}
		}
		if (gap) f.gap = gap;
		touch(id);
	}
	reflow(was);
	end();
	if (root && was.size && !reduced()) animate(root, [], false, was);
}

/**
 * After things were moved or resized: `moved` (the ids dragged by hand) join the
 * frame with a layout they were dropped in, or leave the one they were dragged
 * out of, and the frames set their things in order. `own`: as a change of its own (for undo).
 */
export function reflowAll(own = false, moved = null) {
	const root = els().find((e) => e.type === "frame" && e.layout && !e.collapsed);
	if (!root) return;
	finish();
	settleKids();
	const was = new Map();
	if (own) begin();
	if (moved) joinFrames(els(), moved);
	reflow(was);
	if (own) end();
	if (was.size && !reduced()) animate(root, [], false, was);
}

/**
 * Folds a frame to its title bar, hiding what it holds, with the things under
 * it sliding up to fill the room; or opens it, and they slide back down.
 */
function toggleFrame(f) {
	finish();
	settleKids();
	const before = foldInfo(els()).hidden;
	const was = new Map();
	const shutting = !f.collapsed;
	const from = f.h;
	const room = cv.layoutOnFold !== false;
	begin();
	if (shutting) {
		const ids = held(els(), f);
		const dh = f.h - BAR;
		const under = below(f, f.y + f.h, new Set(ids));
		Object.assign(f, { collapsed: true, fullH: f.h, holds: ids, h: BAR });
		if (room) for (const e of under) nudge(was, e, 0, -dh);
	} else {
		const dh = f.fullH - BAR;
		const under = below(f, f.y + BAR, new Set(f.holds || []));
		f.h = f.fullH;
		for (const k of ["collapsed", "fullH", "holds"]) delete f[k];
		if (room) for (const e of under) nudge(was, e, 0, dh);
	}
	if (room) reflow(was);
	end();
	const after = foldInfo(els()).hidden;
	const [more, less] = shutting ? [after, before] : [before, after];
	const ids = [...more].filter((x) => !less.has(x));
	for (const x of ids) cv.selected.delete(x);
	touch(f.id);
	if ((ids.length || was.size) && !reduced()) animate(f, ids, shutting, was, { from, to: f.h });
	return true;
}

/** Zooms the view to an opened thing and the things it just let out (not the lines). */
function closeUpView(el, shown) {
	const byId = elsById();
	const parts = [el, ...shown.map((id) => byId.get(id)).filter((e) => e && !isLinear(e))];
	const box = boundsOf(parts);
	if (box) showBox(box);
}

/** Folds a thing shut, or opens it. Returns whether it could (lines must leave it). */
export function toggleFold(id) {
	const el = getEl(id);
	if (!el || !folded().sides.has(id)) return false;
	if (el.type === "frame") return toggleFrame(el);
	finish();
	settleKids();
	const before = foldInfo(els()).hidden;
	// Folding shut asks the map to be in order now; opening asks it after (see closeUp).
	const ordered = el.collapsed || mindOrdered(id);
	begin();
	if (el.collapsed) delete el.collapsed;
	else {
		el.collapsed = true;
		// The branches under it fold shut too: opened again, it shows one step at a time. A frame folds its own way.
		for (const k of foldUnder(els(), id)) if (getEl(k).type !== "frame") getEl(k).collapsed = true;
	}
	const room = cv.layoutOnFold !== false;
	const shift = room && ordered ? closeUp(id, el.collapsed ? null : before) : new Map();
	// What is folded away leaves its frame's row, column or grid; opened, it takes its place again.
	if (room) reflow(shift);
	end();
	const after = foldInfo(els()).hidden;
	const shutting = !!el.collapsed;
	const [more, less] = shutting ? [after, before] : [before, after];
	const ids = [...more].filter((x) => !less.has(x));
	for (const x of ids) cv.selected.delete(x);
	touch(id);
	if ((ids.length || shift.size) && !matchMedia("(prefers-reduced-motion: reduce)").matches) animate(el, ids, shutting, shift);
	// Opened: the camera glides to the thing and what it let out, so a crowded board never loses it.
	if (!shutting && !cv.present && room) closeUpView(el, ids);
	return true;
}

/** Folds every thing that can fold, or opens them all. */
export function foldAll(shut) {
	finish();
	settleKids();
	const can = folded().sides;
	// Shutting closes up only the mind maps that are in order now; opening only where what returns already sits right.
	const ordered = new Set();
	const hiddenNow = new Set(folded().hidden);
	for (const id of can.keys()) {
		const plan = mindLayout(els(), id);
		if (plan && (shut ? mindOrdered(id) : true)) ordered.add(plan.root);
	}
	change(() => {
		for (const el of els()) {
			if (!can.has(el.id) || el.type === "frame") continue;
			if (shut) el.collapsed = true;
			else delete el.collapsed;
		}
		// Each mind map closes up (or makes room) once, from its root.
		if (cv.layoutOnFold === false) return;
		const done = new Set();
		const ruled = ruledIds();
		const was = new Map();
		for (const id of can.keys()) {
			const plan = mindLayout(els(), id);
			if (!plan || done.has(plan.root) || !ordered.has(plan.root)) continue;
			done.add(plan.root);
			if (!shut && [...plan.ys].some(([k, y]) => hiddenNow.has(k) && Math.abs(getEl(k).y - y) > 2)) continue;
			for (const [k, y] of plan.ys) if (!ruled.has(k)) place(was, k, getEl(k).x, y);
		}
		reflow(was);
	});
}

function animate(root, ids, shutting, shift, grow = null) {
	const byId = elsById();
	// How many lines away from the folding thing each one is.
	const next = new Map();
	for (const l of els()) {
		const flow = lineFlow(l);
		if (!flow) continue;
		if (!next.has(flow[0].id)) next.set(flow[0].id, []);
		next.get(flow[0].id).push(flow[1].id);
	}
	const moving = new Set(ids);
	const ring = new Map([[root.id, 0]]);
	const queue = [root.id];
	while (queue.length) {
		const a = queue.shift();
		for (const b of next.get(a) || []) {
			if (ring.has(b) || !moving.has(b)) continue;
			ring.set(b, Math.min(RINGS, ring.get(a) + 1));
			queue.push(b);
		}
	}
	// A group's parts with no lines fold in the same ring as the part that has them.
	const groupRing = new Map();
	for (const [id, n] of ring) for (const k of [byId.get(id)?.group, byId.get(id)?.sub]) if (k) groupRing.set(k, n);
	for (const id of ids) {
		const part = byId.get(id);
		const n = part?.group && !ring.has(id) ? groupRing.get(part.sub) ?? groupRing.get(part.group) : undefined;
		if (n !== undefined) ring.set(id, n);
	}
	let things = ids.map((id) => byId.get(id)).filter((e) => e && !isLinear(e));
	let lines = ids.map((id) => byId.get(id)).filter((e) => e && isLinear(e));
	if (things.length > MOST) {
		things = things.sort((p, q) => (ring.get(p.id) || 1) - (ring.get(q.id) || 1)).slice(0, MOST);
		const near = new Set(things.map((e) => e.id));
		lines = lines.filter((l) => near.has(lineFlow(l)[1].id));
		ids = [...things, ...lines].map((e) => e.id);
	}
	if (shift.size > MOST * 2) shift = new Map();
	const last = Math.max(1, ...things.map((e) => ring.get(e.id) || 1));
	const wait = (e) => (shutting ? last - (ring.get(e.id) || 1) : (ring.get(e.id) || 1) - 1) * STEP;
	const total = TIME + (last - 1) * STEP;
	// Lines that aren't folding but hold to something that slides: drawn again as it goes.
	const rest = shift.size ? els().filter((l) => isLinear(l) && !moving.has(l.id) && ((l.from && shift.has(l.from.id)) || (l.to && shift.has(l.to.id)))) : [];
	for (const id of ids) {
		foldBusy.add(id);
		for (const n of [nodeOf(id), markOf(id)]) {
			if (!n) continue;
			n.style.display = "";
			if (!shutting) n.style.opacity = "0";
		}
	}
	// Lines are drawn to where the things are on the way, not where they rest:
	// each moving thing has one stand-in, made here and moved every frame.
	const mid = new Map();
	for (const e of things) mid.set(e.id, { ...e });
	for (const id of shift.keys()) if (byId.has(id) && !moving.has(id)) mid.set(id, { ...byId.get(id) });
	const view = { get: (id) => mid.get(id) || byId.get(id) };
	const t0 = performance.now();
	const step = (now) => {
		const t = now - t0;
		const folds = new Map();
		// Branches take their destination column and settle vertically.
		const slid = 1 - Math.pow(1 - Math.min(1, t / total), 3);
		for (const [id, from] of shift) {
			const e = byId.get(id);
			const at = mid.get(id);
			if (!e || moving.has(id)) continue;
			at.x = e.x;
			at.y = from.y + (e.y - from.y) * slid;
			const g = nodeOf(id);
			if (g) g.setAttribute("transform", `translate(${at.x.toFixed(2)} ${at.y.toFixed(2)})`);
		}
		const home = mid.get(root.id) || root;
		const oy = home.y + home.h / 2;
		for (const e of things) {
			const k = Math.min(1, Math.max(0, (t - wait(e)) / TIME));
			const eased = 1 - Math.pow(1 - k, 3);
			const f = shutting ? eased : 1 - eased; // 0 open, 1 folded
			folds.set(e.id, f);
			const s = 1 - f * 0.9;
			const cx = e.x + e.w / 2;
			const cy = e.y + e.h / 2;
			const x = cx - (e.w * s) / 2;
			const y = cy + (oy - cy) * f - (e.h * s) / 2;
			Object.assign(mid.get(e.id), { x, y, w: e.w * s, h: e.h * s });
			const g = nodeOf(e.id);
			if (!g) continue;
			g.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${s.toFixed(3)})`);
			g.style.opacity = String(1 - f);
		}
		const whole = Math.min(1, t / total);
		const c = ctx({ byId: view });
		const gn = grow && nodeOf(root.id);
		if (gn) gn.innerHTML = elementMarkup({ ...root, h: grow.from + (grow.to - grow.from) * (1 - Math.pow(1 - whole, 3)) }, c);
		for (const l of lines) {
			const g = nodeOf(l.id);
			if (!g) continue;
			const flow = lineFlow(l);
			// A line fades with the thing at its far end (or its near one, when the far one stays).
			const f = (flow && (folds.get(flow[1].id) ?? folds.get(flow[0].id))) ?? (shutting ? whole : 1 - whole);
			g.innerHTML = elementMarkup(l, c);
			g.style.opacity = String(1 - f);
			paintMark(l, c);
			const m = markOf(l.id);
			if (m) m.style.opacity = String(1 - f);
		}
		for (const l of rest) {
			const g = nodeOf(l.id);
			if (g) g.innerHTML = elementMarkup(l, c);
			paintMark(l, c);
		}
		if (t < total && run) run.frame = requestAnimationFrame(step);
		else finish();
	};
	// A frame that folds or opens grows or shrinks as it goes.
	if (grow) foldBusy.add(root.id);
	run = { ids: [...ids, ...shift.keys(), ...rest.map((l) => l.id), ...(grow ? [root.id] : [])], frame: 0 };
	run.frame = requestAnimationFrame(step);
	schedule();
}
