// Snapping to the whitespace between things: a moving box lands the same
// distance from a neighbor as two other things already are from each other, or
// in the middle of the space between two things. Boxes are { x, y, w, h }.
// No DOM here; controllers/canvas/move.js asks, and overlay.js draws the guides.

const overlap = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0) > 0;
const AXES = {
	x: { p: "x", l: "w", q: "y", m: "h" },
	y: { p: "y", l: "h", q: "x", m: "w" },
};
// Pairs are worked out once per drag; past this many things it would stall a move.
const MAX_THINGS = 250;

/** The gaps already on the board: { size, a, b, axis } for each pair side by side, one example per size and axis. */
export function existingGaps(boxes) {
	const out = [];
	if (boxes.length > MAX_THINGS) return out;
	for (const axis of ["x", "y"]) {
		const { p, l, q, m } = AXES[axis];
		const seen = new Set();
		for (const a of boxes) {
			for (const b of boxes) {
				const size = Math.round((b[p] - (a[p] + a[l])) * 10) / 10;
				if (size <= 0 || seen.has(size) || !overlap(a[q], a[q] + a[m], b[q], b[q] + b[m])) continue;
				seen.add(size);
				out.push({ size, a, b, axis });
			}
		}
	}
	return out;
}

/** A short line across a gap, at the middle of what the two sides share. */
function across(axis, from, to, lo, hi) {
	const { q, m } = AXES[axis];
	const mid = (Math.max(lo[q], hi[q]) + Math.min(lo[q] + lo[m], hi[q] + hi[m])) / 2;
	return axis === "x" ? { y: mid, x1: from, x2: to } : { x: mid, y1: from, y2: to };
}

function best(axis, box, others, gaps, move, cross, reach) {
	const { p, l, q, m } = AXES[axis];
	const at = box[p] + move;
	const cq = box[q] + cross;
	const sameRow = others.filter((o) => overlap(cq, cq + box[m], o[q], o[q] + o[m]));
	const mine = { ...box, [p]: at, [q]: cq };
	let hit = null;
	const take = (target, guides) => {
		const d = target - at;
		if (Math.abs(d) <= reach && (!hit || Math.abs(d) < Math.abs(hit.d))) hit = { d, guides };
	};
	const seg = (a, b) => across(axis, a[p] + a[l], b[p], a, b);
	for (const o of sameRow) {
		for (const gap of gaps) {
			// Right of (or below) the neighbor, then left of (or above) it.
			let target = o[p] + o[l] + gap.size;
			take(target, () => [seg(gap.a, gap.b), seg(o, { ...mine, [p]: target })]);
			target = o[p] - gap.size - box[l];
			take(target, () => [seg(gap.a, gap.b), seg({ ...mine, [p]: target }, o)]);
		}
	}
	// In the middle of the space between two things, when it fits.
	for (const a of sameRow) {
		for (const b of sameRow) {
			const room = b[p] - (a[p] + a[l]);
			if (room < box[l]) continue;
			const target = (a[p] + a[l] + b[p] - box[l]) / 2;
			take(target, () => [seg(a, { ...mine, [p]: target }), seg({ ...mine, [p]: target }, b)]);
		}
	}
	return hit && { d: hit.d, guides: hit.guides() };
}

/**
 * The nudge, along x and along y, that makes the moving `box` (moved by dx, dy)
 * keep a gap that already exists, with the guides to draw. Each is null if none is near.
 */
export function gapSnap(box, others, gaps, dx, dy, reach) {
	return {
		x: best("x", box, others, gaps, dx, dy, reach),
		y: best("y", box, others, gaps, dy, dx, reach),
	};
}

/**
 * Joins a gap snap onto the edge-and-middle snap `r` ({ sx, sy, ax, ay }: the
 * nudges and the guide lines of lining up). A gap that matches wins a tie.
 * Returns { sx, sy, guides }.
 */
export function withGaps(r, box, others, gaps, dx, dy, reach) {
	const gap = gapSnap(box, others, gaps, dx, dy, reach);
	const wins = (g, d) => g && (d === null || Math.abs(g.d) <= Math.abs(d));
	const gx = wins(gap.x, r.sx) ? gap.x : null;
	const gy = wins(gap.y, r.sy) ? gap.y : null;
	return {
		sx: gx ? gx.d : r.sx,
		sy: gy ? gy.d : r.sy,
		guides: [...(gx ? gx.guides : r.ax ? [r.ax] : []), ...(gy ? gy.guides : r.ay ? [r.ay] : [])],
	};
}
