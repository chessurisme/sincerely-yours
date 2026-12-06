import { moodOf } from "../config/emotions.js";

// The stars fill the whole round circle, edge to edge, like a sky: the closest
// card sits nearest the middle and each next one a little further out, at the
// radius that gives every star the same share of the circle's room (the square
// root of its rank). The golden angle spreads them around; then cards that are
// alike slide around their own ring toward each other, while stars that come
// too close push apart, so the disc stays evenly filled. No DOM or clock.
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
export function layoutStars(scores, pairs) {
	const R = STAR_EDGE * 0.92;
	const n = scores.length;
	if (!n) return [{ x: 0, y: 0 }];
	const rank = new Array(n);
	scores.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s || a.i - b.i).forEach(({ i }, r) => { rank[i] = r; });
	// A small fixed wobble (from each star's rank, not chance) so the rings don't read as a pattern.
	const wobble = (r) => Math.sin(r * 12.9898) * 0.5;
	const inner = Math.min(R * 0.3, 18); // room left around the middle star
	const ring = (i) => inner + (R - inner) * Math.sqrt((rank[i] + 0.5 + wobble(rank[i]) * 0.4) / n);
	const pos = scores.map((_, i) => {
		const a = rank[i] * GOLDEN + 0.4;
		return { x: Math.cos(a) * ring(i), y: Math.sin(a) * ring(i) };
	});
	// Stars closer than this push apart: a little under the spacing an even fill gives them.
	const apart = Math.max(14, R * Math.sqrt(Math.PI / n) * 0.8);
	for (let step = 0; step < 200; step++) {
		const t = 0.08 * (1 - step / 200);
		for (let i = 0; i < n; i++) {
			for (let j = i + 1; j < n; j++) {
				const dx = pos[j].x - pos[i].x;
				const dy = pos[j].y - pos[i].y;
				const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
				const alike = pairs ? pairs[i][j] : 0;
				// Too close always pushes apart; far only pulls, gently, when they're alike.
				const f = d < apart ? (d - apart) * 0.5 : alike > 0.35 ? (d - R * (1.15 - alike)) * 0.02 : 0;
				const mx = (dx / d) * f * t;
				const my = (dy / d) * f * t;
				pos[i].x += mx;
				pos[i].y += my;
				pos[j].x -= mx;
				pos[j].y -= my;
			}
		}
		// Each stays on its own ring, so the fill from the middle to the edge holds.
		for (let i = 0; i < n; i++) {
			const d = Math.hypot(pos[i].x, pos[i].y) || 0.01;
			const k = ring(i) / d;
			pos[i].x *= k;
			pos[i].y *= k;
		}
	}
	return [{ x: 0, y: 0 }, ...pos];
}


// The fastest a star moves in one step. High enough that a held star's
// neighbours can keep up with a quick drag and trail it like a comet's tail,
// instead of falling further and further behind.
const MAX_STEP = 8;
/** The constellation's circle: its stars are kept inside it (layoutStars places them within it too). */
export const STAR_EDGE = 100;

/** Advances one 60 Hz step. A held node still pulls on its neighbors. Returns motion energy. */
export function stepStars(nodes, links, held = null) {
	for (const link of links) {
		const a = nodes[link.a], b = nodes[link.b];
		const dx = b.x - a.x, dy = b.y - a.y;
		const distance = Math.hypot(dx, dy) || 0.01;
		const force = (distance - link.rest) * 0.014 * link.strength;
		const x = dx / distance * force, y = dy / distance * force;
		a.vx += x / a.mass; a.vy += y / a.mass;
		b.vx -= x / b.mass; b.vy -= y / b.mass;
	}
	for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
		const a = nodes[i], b = nodes[j];
		const dx = b.x - a.x || 0.01, dy = b.y - a.y || 0.01;
		const distanceSquared = dx * dx + dy * dy;
		const distance = Math.sqrt(distanceSquared);
		const gap = a.size + b.size + 7;
		const force = 20 / (distanceSquared + 16) + Math.max(0, gap - distance) * 0.07;
		const x = dx / distance * force, y = dy / distance * force;
		a.vx -= x / a.mass; a.vy -= y / a.mass;
		b.vx += x / b.mass; b.vy += y / b.mass;
	}
	let energy = 0;
	for (const [i, node] of nodes.entries()) {
		if (node === held) { node.vx = node.vy = 0; continue; }
		// Past the circle's edge a firm pull brings a star back, so the constellation stays one round group.
		// Not while a star is held: its neighbours trail it where the hand takes it, and come home after.
		const d = Math.hypot(node.x, node.y) || 0.01;
		const gravity = (i ? 0.00035 : 0.003) + (!held && d > STAR_EDGE ? ((d - STAR_EDGE) / d) * 0.12 : 0);
		node.vx = Math.max(-MAX_STEP, Math.min(MAX_STEP, (node.vx - node.x * gravity) * 0.88));
		node.vy = Math.max(-MAX_STEP, Math.min(MAX_STEP, (node.vy - node.y * gravity) * 0.88));
		node.x += node.vx; node.y += node.vy;
		energy += node.vx * node.vx + node.vy * node.vy;
	}
	return energy / Math.max(1, nodes.length);
}

// ---- The whole space: every placed card at once ------------------------------

const SPACE_LINKS = 2; // each card's threads to its closest cards
const SPACE_REST = 16; // a thread's length at rest
const SPACE_REACH = 36; // stars push only on stars this close, so the cost grows with the count, not its square

/**
 * The threads of the whole space. `rows`: [{ id, all: [{ to, s }] }], each
 * card's list. `index`: short id to node number, for the cards shown. Each card
 * keeps its `SPACE_LINKS` closest cards at `min` or more; a pair is one thread.
 */
export function spaceLinks(rows, index, min = 0) {
	const links = [];
	const seen = new Set();
	for (const row of rows) {
		const a = index.get(row.id);
		if (a === undefined) continue;
		let kept = 0;
		for (const e of row.all || []) {
			if (kept >= SPACE_LINKS) break;
			const b = index.get(e.to);
			if (b === undefined || b === a || e.s < min) continue;
			kept++;
			const key = a < b ? `${a}:${b}` : `${b}:${a}`;
			if (seen.has(key)) continue;
			seen.add(key);
			links.push({ a, b, rest: SPACE_REST, strength: 0.4 + Math.min(1, e.s / 100) * 0.6, s: e.s });
		}
	}
	return links;
}

/**
 * Where a star arriving in the space first shows: beside a shown star it is
 * joined to, or at the group's edge when it has none. `rand` is 0-1.
 */
export function arrivalSpot(i, nodes, links, rand = Math.random) {
	const angle = rand() * Math.PI * 2;
	for (const l of links) {
		const j = l.a === i ? l.b : l.b === i ? l.a : -1;
		if (j < 0 || !nodes[j].shown) continue;
		return { x: nodes[j].x + Math.cos(angle) * SPACE_REST * 0.6, y: nodes[j].y + Math.sin(angle) * SPACE_REST * 0.6 };
	}
	const home = nodes[i].home;
	const cx = home ? home.x : 0, cy = home ? home.y : 0;
	let edge = 0;
	for (const n of nodes) if (n.shown && n.home === home) edge = Math.max(edge, Math.hypot(n.x - cx, n.y - cy));
	if (home) edge = Math.min(edge, home.r);
	return { x: cx + Math.cos(angle) * (edge + 6), y: cy + Math.sin(angle) * (edge + 6) };
}

/** How wide the settled space is for `count` stars, in map units: it grows with the square root, as a disc does. */
export const spaceRadius = (count) => 10 * Math.sqrt(Math.max(1, count)) + 2;

/**
 * Advances the whole space one 60 Hz step. Only shown stars move or push.
 * Threads pull and near stars push apart (found through a grid), filling a disc
 * whose edge (`spaceRadius`) grows with the count. Only past that edge is there
 * a real pull to the middle: one inside it packed the middle tighter the more
 * stars there were. Returns motion energy.
 */
export function stepSpace(nodes, links, held = null) {
	let count = 0;
	for (const n of nodes) if (n.shown) count++;
	const edge = spaceRadius(count); // for stars with no circle of their own
	for (const link of links) {
		const a = nodes[link.a], b = nodes[link.b];
		if (!a.shown || !b.shown) continue;
		const dx = b.x - a.x, dy = b.y - a.y;
		const distance = Math.hypot(dx, dy) || 0.01;
		// A long thread pulls no harder than a short stretch would: pulling with its whole
		// length, threads across the space drew it in, and it stopped growing.
		const force = Math.min(distance - link.rest, 6) * 0.006 * link.strength;
		const x = dx / distance * force, y = dy / distance * force;
		a.vx += x / a.mass; a.vy += y / a.mass;
		b.vx -= x / b.mass; b.vy -= y / b.mass;
	}
	const grid = new Map();
	const cell = (v) => Math.floor(v / SPACE_REACH);
	for (const n of nodes) {
		if (!n.shown) continue;
		const key = cell(n.x) * 100003 + cell(n.y);
		const list = grid.get(key);
		if (list) list.push(n); else grid.set(key, [n]);
	}
	for (const a of nodes) {
		if (!a.shown) continue;
		const cx = cell(a.x), cy = cell(a.y);
		for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
			const list = grid.get(gx * 100003 + gy);
			if (!list) continue;
			for (const b of list) {
				// Each pair once: by position in the nodes' own order.
				if (b.order <= a.order) continue;
				const dx = b.x - a.x || 0.01, dy = b.y - a.y || 0.01;
				const distanceSquared = dx * dx + dy * dy;
				if (distanceSquared > SPACE_REACH * SPACE_REACH) continue;
				const distance = Math.sqrt(distanceSquared);
				const gap = a.size + b.size + 6;
				const force = 160 / (distanceSquared + 16) * (1 - distance / SPACE_REACH) + Math.max(0, gap - distance) * 0.07;
				const x = dx / distance * force, y = dy / distance * force;
				a.vx -= x / a.mass; a.vy -= y / a.mass;
				b.vx += x / b.mass; b.vy += y / b.mass;
			}
		}
	}
	let energy = 0;
	for (const node of nodes) {
		if (!node.shown) continue;
		if (node === held) { node.vx = node.vy = 0; continue; }
		// A star with a circle (`home`, from spaceGroups) is drawn to its middle and kept inside it.
		const home = node.home;
		const ox = node.x - (home ? home.x : 0), oy = node.y - (home ? home.y : 0);
		const limit = home ? home.r : edge;
		const d = Math.hypot(ox, oy) || 0.01;
		const pull = (home ? 0.0004 : 0.00003) + (d > limit ? ((d - limit) / d) * 0.15 : 0);
		node.vx = Math.max(-MAX_STEP, Math.min(MAX_STEP, (node.vx - ox * pull) * 0.86));
		node.vy = Math.max(-MAX_STEP, Math.min(MAX_STEP, (node.vy - oy * pull) * 0.86));
		node.x += node.vx; node.y += node.vy;
		energy += node.vx * node.vx + node.vy * node.vy;
	}
	return energy / Math.max(1, count);
}

// The order the circles of the whole space go around in: the mood meter, then cards with no feeling.
const MOOD_ORDER = ["yellow", "green", "blue", "red", ""];
const GROUP_GAP = 14;

/**
 * The whole space's circles: one for each mood color the cards' stars glow in
 * (`feelings`: each card's color, "" for none). Each is as wide as its stars
 * need (`spaceRadius`): the biggest sits in the middle and the rest around it,
 * none overlapping. Returns { groups: [{ key, count, x, y, r }], of: index -> group, extent }.
 */
export function spaceGroups(feelings) {
	const counts = new Map();
	for (const f of feelings) counts.set(f || "", (counts.get(f || "") || 0) + 1);
	const groups = MOOD_ORDER.filter((key) => counts.has(key)).map((key) => ({ key, count: counts.get(key), x: 0, y: 0, r: spaceRadius(counts.get(key)) }));
	groups.sort((a, b) => b.count - a.count);
	const ring = groups.slice(1);
	if (ring.length) {
		// The others on a ring around the biggest: far enough out to clear it,
		// and wide enough that neighbours on the ring clear each other too.
		const middle = groups[0].r;
		let radius = middle + GROUP_GAP + Math.max(...ring.map((g) => g.r));
		const turn = (a, b) => 2 * Math.asin(Math.min(1, (a.r + b.r + GROUP_GAP) / (2 * radius)));
		const needed = () => (ring.length === 1 ? 0 : ring.reduce((sum, g, i) => sum + turn(g, ring[(i + 1) % ring.length]), 0));
		while (needed() > Math.PI * 2 || (ring.length > 1 && ring.some((g, i) => (g.r + ring[(i + 1) % ring.length].r + GROUP_GAP) / (2 * radius) >= 1))) radius *= 1.08;
		// What room is left over is shared out between them.
		const spare = ring.length > 1 ? (Math.PI * 2 - needed()) / ring.length : 0;
		let angle = -Math.PI / 2;
		ring.forEach((g, i) => {
			g.x = Math.cos(angle) * radius;
			g.y = Math.sin(angle) * radius;
			if (ring.length > 1) angle += turn(g, ring[(i + 1) % ring.length]) + spare;
		});
	}
	const byKey = new Map(groups.map((g) => [g.key, g]));
	let extent = 0;
	for (const g of groups) extent = Math.max(extent, Math.hypot(g.x, g.y) + g.r);
	return { groups, of: feelings.map((f) => byKey.get(f || "")), extent };
}

/**
 * Every mood-meter color a card's feelings are in, the color most of them are
 * in first (a tie goes to the first named). A star with two or more is drawn
 * in all of them, blended.
 */
export function feelingsOf(emotions) {
	const count = new Map();
	for (const e of emotions || []) {
		const color = moodOf(e);
		if (color) count.set(color, (count.get(color) || 0) + 1);
	}
	return [...count.keys()].sort((a, b) => count.get(b) - count.get(a));
}

/**
 * A star's glow: the mood-meter color ("yellow", "green", "blue", "red") most
 * of a card's feelings are in, the first one breaking a tie; "" with none.
 */
export function feelingOf(emotions) {
	const count = new Map();
	for (const e of emotions || []) {
		const color = moodOf(e);
		if (color) count.set(color, (count.get(color) || 0) + 1);
	}
	let best = "";
	for (const [color, n] of count) if (!best || n > count.get(best)) best = color;
	return best;
}
