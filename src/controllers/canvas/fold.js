// Folding on the Canvas: a thing that lines leave can be folded shut, and
// what its lines lead to is put away until it is opened again (the rules are
// models/canvas.js: foldInfo). Here is the doing of it, and the motion: the
// things fold into the one that hides them, the furthest first, and their
// lines draw back with them; opening lets them out again, the nearest first.
import { foldInfo, foldUnder, isLinear, lineFlow, mindLayout } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { elementMarkup } from "../../views/canvas/render.js";
import { begin, change, ctx, els, elsById, end, foldBusy, folded, getEl, nodeOf, schedule, touch } from "./core.js";

const TIME = 420; // ms one thing takes to fold
const STEP = 50; // ms between one ring of things and the next
const RINGS = 6; // rings further out than this go with the sixth

let run = null; // the fold under way: { ids, frame }

/**
 * In a mind map, the branches close up round a fold (models/canvas.js:
 * mindLayout). Moves the things and returns where each one that moved was:
 * Map(id -> its y before).
 */
function closeUp(id) {
	const was = new Map();
	const plan = mindLayout(els(), id);
	if (!plan) return was;
	for (const [k, y] of plan.ys) {
		const e = getEl(k);
		if (!e || e.locked || Math.abs(e.y - y) < 0.5) continue;
		was.set(k, e.y);
		e.y = y;
		touch(k, "move");
	}
	return was;
}

/** Ends the motion under way at once, everything where it belongs. */
function finish() {
	if (!run) return;
	cancelAnimationFrame(run.frame);
	for (const id of run.ids) {
		foldBusy.delete(id);
		const g = nodeOf(id);
		if (g) g.style.opacity = "";
		touch(id);
	}
	run = null;
}

/** Folds a thing shut, or opens it. Returns whether it could (lines must leave it). */
export function toggleFold(id) {
	const el = getEl(id);
	if (!el || !folded().sides.has(id)) return false;
	finish();
	const before = foldInfo(els()).hidden;
	begin();
	if (el.collapsed) delete el.collapsed;
	else {
		el.collapsed = true;
		// The branches under it fold shut too: opened again, it shows one step at a time.
		for (const k of foldUnder(els(), id)) getEl(k).collapsed = true;
	}
	const shift = closeUp(id);
	end();
	const after = foldInfo(els()).hidden;
	const shutting = !!el.collapsed;
	const [more, less] = shutting ? [after, before] : [before, after];
	const ids = [...more].filter((x) => !less.has(x));
	for (const x of ids) cv.selected.delete(x);
	touch(id);
	if ((ids.length || shift.size) && !matchMedia("(prefers-reduced-motion: reduce)").matches) animate(el, ids, shutting, shift);
	return true;
}

/** Folds every thing that can fold, or opens them all. */
export function foldAll(shut) {
	finish();
	const can = folded().sides;
	change(() => {
		for (const el of els()) {
			if (!can.has(el.id)) continue;
			if (shut) el.collapsed = true;
			else delete el.collapsed;
		}
		// Each mind map closes up (or makes room) once, from its root.
		const done = new Set();
		for (const id of can.keys()) {
			const plan = mindLayout(els(), id);
			if (!plan || done.has(plan.root)) continue;
			done.add(plan.root);
			for (const [k, y] of plan.ys) if (!getEl(k).locked) getEl(k).y = y;
		}
	});
}

function animate(root, ids, shutting, shift) {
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
	const things = ids.map((id) => byId.get(id)).filter((e) => e && !isLinear(e));
	const lines = ids.map((id) => byId.get(id)).filter((e) => e && isLinear(e));
	const last = Math.max(1, ...things.map((e) => ring.get(e.id) || 1));
	const wait = (e) => (shutting ? last - (ring.get(e.id) || 1) : (ring.get(e.id) || 1) - 1) * STEP;
	const total = TIME + (last - 1) * STEP;
	// Lines that aren't folding but hold to something that slides: drawn again as it goes.
	const rest = shift.size ? els().filter((l) => isLinear(l) && !moving.has(l.id) && ((l.from && shift.has(l.from.id)) || (l.to && shift.has(l.to.id)))) : [];
	for (const id of ids) {
		foldBusy.add(id);
		const g = nodeOf(id);
		if (!g) continue;
		g.style.display = "";
		if (!shutting) g.style.opacity = "0";
	}
	// Lines are drawn to where the things are on the way, not where they rest.
	const mid = new Map();
	const view = { get: (id) => mid.get(id) || byId.get(id) };
	const t0 = performance.now();
	const step = (now) => {
		const t = now - t0;
		const folds = new Map();
		// The branches that close up slide to their new place.
		const slid = 1 - Math.pow(1 - Math.min(1, t / total), 3);
		for (const [id, y0] of shift) {
			const e = byId.get(id);
			if (!e || moving.has(id)) continue;
			const y = y0 + (e.y - y0) * slid;
			mid.set(id, { ...e, y });
			const g = nodeOf(id);
			if (g) g.setAttribute("transform", `translate(${e.x} ${y.toFixed(2)})`);
		}
		const home = mid.get(root.id) || root;
		const ox = home.x + home.w / 2;
		const oy = home.y + home.h / 2;
		for (const e of things) {
			const k = Math.min(1, Math.max(0, (t - wait(e)) / TIME));
			const eased = 1 - Math.pow(1 - k, 3);
			const f = shutting ? eased : 1 - eased; // 0 open, 1 folded
			folds.set(e.id, f);
			const s = 1 - f * 0.9;
			const cx = e.x + e.w / 2;
			const cy = e.y + e.h / 2;
			const x = cx + (ox - cx) * f - (e.w * s) / 2;
			const y = cy + (oy - cy) * f - (e.h * s) / 2;
			mid.set(e.id, { ...e, x, y, w: e.w * s, h: e.h * s });
			const g = nodeOf(e.id);
			if (!g) continue;
			g.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${s.toFixed(3)})`);
			g.style.opacity = String(1 - f);
		}
		const whole = Math.min(1, t / total);
		const c = ctx({ byId: view });
		for (const l of lines) {
			const g = nodeOf(l.id);
			if (!g) continue;
			const flow = lineFlow(l);
			// A line fades with the thing at its far end (or its near one, when the far one stays).
			const f = (flow && (folds.get(flow[1].id) ?? folds.get(flow[0].id))) ?? (shutting ? whole : 1 - whole);
			g.innerHTML = elementMarkup(l, c);
			g.style.opacity = String(1 - f);
		}
		for (const l of rest) {
			const g = nodeOf(l.id);
			if (g) g.innerHTML = elementMarkup(l, c);
		}
		if (t < total && run) run.frame = requestAnimationFrame(step);
		else finish();
	};
	run = { ids: [...ids, ...shift.keys(), ...rest.map((l) => l.id)], frame: 0 };
	run.frame = requestAnimationFrame(step);
	schedule();
}
