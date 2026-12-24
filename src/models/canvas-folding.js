// What a collapsed thing or frame hides: the one place for that rule.
import { bounds, contains } from "./canvas-boxes.js";
import { anchorPoint, sideDir } from "./canvas-lines.js";
import { canConnect, isLinear } from "./canvas.js";

// A line runs from the thing at its start to the thing at its end (the other
// way for an arrow with a head only at its start). Collapsing a thing folds
// away all that its lines lead to, on and on, and the lines in between. A
// thing that something still in view also leads to stays (two ways into it).

/** Which way a held line runs: [from, to] binds, or null when an end is free. */
export function lineFlow(l) {
	if (!isLinear(l) || !l.from || !l.to || l.from.id === l.to.id) return null;
	return l.startHead && !l.endHead ? [l.to, l.from] : [l.from, l.to];
}

const NO_FOLDS = { hidden: new Set(), under: new Map(), count: new Map(), sides: new Map() };

/**
 * What folding does to a page's elements:
 *   sides   id -> the side most of its lines leave by (it can be folded)
 *   hidden  ids folded out of view (things and lines)
 *   under   a collapsed thing's id -> the ids it hides
 *   count   a collapsed thing's id -> how many things (not lines) it hides
 */
function lineFold(elements) {
	// A frame's collapse is about what it holds, not where its lines lead (frameFold).
	if (elements.some((e) => e.type === "frame" && e.collapsed)) elements = elements.map((e) => (e.type === "frame" && e.collapsed ? { ...e, collapsed: false } : e));
	const byId = new Map();
	const flows = [];
	for (const el of elements) byId.set(el.id, el);
	const out = new Map(); // id -> [{ to, side, line }]
	for (const l of elements) {
		const flow = lineFlow(l);
		if (!flow) continue;
		const a = byId.get(flow[0].id);
		const b = byId.get(flow[1].id);
		if (!canConnect(a) || !canConnect(b)) continue;
		if (!out.has(a.id)) out.set(a.id, []);
		out.get(a.id).push({ to: b.id, side: flow[0].side });
		flows.push([l.id, a.id, b.id]);
	}
	if (!out.size) return NO_FOLDS;
	const sides = new Map();
	for (const [id, list] of out) {
		const tally = {};
		let best = list[0].side;
		for (const e of list) {
			tally[e.side] = (tally[e.side] || 0) + 1;
			if (tally[e.side] > tally[best]) best = e.side;
		}
		sides.set(id, best);
	}
	// A card (a group) is one thing: lines leaving any of its parts leave the card.
	const cards = new Map();
	for (const el of elements) if (el.group && canConnect(el)) cards.set(el.sub || el.group, (cards.get(el.sub || el.group) || []).concat(el.id));
	const leaving = (id) => {
		const e = byId.get(id);
		return e && e.group ? cards.get(e.sub || e.group).flatMap((m) => out.get(m) || []) : out.get(id) || [];
	};
	const shut = elements.filter((el) => el.collapsed && out.has(el.id));
	if (!shut.length) return { ...NO_FOLDS, sides };
	// All a collapsed thing leads to, itself left out (a loop can't fold it away).
	const reach = new Map();
	const maybe = new Set();
	for (const el of shut) {
		const mine = new Set();
		const stack = [el.id];
		while (stack.length) {
			for (const e of leaving(stack.pop())) {
				if (e.to === el.id || mine.has(e.to)) continue;
				mine.add(e.to);
				stack.push(e.to);
			}
		}
		reach.set(el.id, mine);
		// Two that lead to each other: the first keeps the other, not both gone.
		if (!maybe.has(el.id)) for (const id of mine) maybe.add(id);
	}
	// Still reached from something in view that is open: it stays.
	const kept = new Set();
	const queue = [];
	// (a card with a part that is folded away isn't a starting point: it is only in view if something else reaches it)
	const folding = (id) => maybe.has(id) || (byId.get(id).group && cards.get(byId.get(id).sub || byId.get(id).group).some((m) => maybe.has(m)));
	for (const id of out.keys()) if (!folding(id) && !byId.get(id).collapsed) queue.push(id);
	while (queue.length) {
		for (const e of leaving(queue.pop())) {
			if (!maybe.has(e.to) || kept.has(e.to)) continue;
			kept.add(e.to);
			if (!byId.get(e.to).collapsed && leaving(e.to).length) queue.push(e.to);
		}
	}
	const hidden = new Set();
	for (const id of maybe) if (!kept.has(id)) hidden.add(id);
	// A group folds as one: its parts with no lines go with the part that is folded away,
	// unless another part is still held by a line in view (then the group stays).
	// With a group inside a bigger one, the small group is the unit; the bigger group's
	// own loose parts follow only when nothing of the whole is still held in view.
	const mates = new Map(); // a hidden id -> the ids of its group that go with it
	// Held by a line means reached by one: a part with lines only leaving it doesn't keep a hidden card in view.
	const linked = new Set(flows.map(([, , b]) => b));
	const nested = new Set(elements.filter((e) => e.sub).map((e) => e.group));
	const part = (map, key, el) => map.set(key, (map.get(key) || []).concat(el));
	const units = new Map();
	const wholes = new Map();
	for (const el of elements) {
		if (!el.group || !canConnect(el)) continue;
		if (nested.has(el.group)) part(wholes, el.group, el);
		part(units, el.sub || (nested.has(el.group) ? "" : el.group), el);
	}
	const gather = (all, rest) => {
		const lead = all.filter((el) => hidden.has(el.id));
		if (!lead.length || all.some((el) => linked.has(el.id) && !hidden.has(el.id))) return;
		const ids = rest.filter((el) => !hidden.has(el.id)).map((el) => el.id);
		for (const el of lead) mates.set(el.id, (mates.get(el.id) || []).concat(ids));
		for (const id of ids) hidden.add(id);
	};
	for (const [key, all] of units) if (key) gather(all, all);
	for (const all of wholes.values()) gather(all, all.filter((el) => !el.sub));
	// A frame folded away takes what is inside it along.
	for (const f of elements) {
		if (f.type !== "frame" || !hidden.has(f.id)) continue;
		const inside = elements.filter((e) => e.id !== f.id && !isLinear(e) && !hidden.has(e.id) && contains(bounds(f), bounds(e))).map((e) => e.id);
		mates.set(f.id, (mates.get(f.id) || []).concat(inside));
		for (const id of inside) hidden.add(id);
	}
	const gone = []; // [line, from, to] of the lines folded away
	for (const [line, a, b] of flows) {
		if (hidden.has(a) || hidden.has(b) || byId.get(a).collapsed) {
			gone.push([line, a, b]);
		}
	}
	const under = new Map();
	const count = new Map();
	for (const el of shut) {
		if (hidden.has(el.id)) continue;
		const mine = new Set();
		for (const id of reach.get(el.id)) if (hidden.has(id)) mine.add(id);
		count.set(el.id, mine.size);
		for (const id of [...mine]) for (const m of mates.get(id) || []) mine.add(m);
		for (const [line, a, b] of gone) if (a === el.id || mine.has(a) || mine.has(b)) mine.add(line);
		under.set(el.id, mine);
	}
	for (const [line] of gone) hidden.add(line);
	return { hidden, under, count, sides };
}

/** A collapsed frame hides what it holds (its `holds`), and the lines held to those. Every frame can fold. */
function frameFold(elements) {
	const sides = new Map();
	const hidden = new Set();
	const under = new Map();
	const count = new Map();
	const byId = new Map(elements.map((e) => [e.id, e]));
	for (const f of elements) {
		if (f.type !== "frame") continue;
		sides.set(f.id, "r");
		if (!f.collapsed) continue;
		const mine = new Set((f.holds || []).filter((id) => byId.has(id)));
		for (const l of elements) if (isLinear(l) && ((l.from && mine.has(l.from.id)) || (l.to && mine.has(l.to.id)))) mine.add(l.id);
		count.set(f.id, [...mine].filter((id) => !isLinear(byId.get(id))).length);
		under.set(f.id, mine);
		for (const id of mine) hidden.add(id);
	}
	return { hidden, under, count, sides };
}

/** What folding does to a page's elements: see lineFold (lines) and frameFold (frames). */
export function foldInfo(elements) {
	const a = lineFold(elements);
	if (!elements.some((e) => e.type === "frame")) return a;
	const b = frameFold(elements);
	return { hidden: new Set([...a.hidden, ...b.hidden]), under: new Map([...b.under, ...a.under]), count: new Map([...b.count, ...a.count]), sides: new Map([...b.sides, ...a.sides]) };
}

/** Where a thing's fold button sits: out from the middle of a side, by `gap`. */
export function foldSpot(el, side, gap = 18) {
	const [x, y] = anchorPoint(bounds(el), side);
	const [dx, dy] = sideDir(side);
	return [x + dx * gap, y + dy * gap];
}
