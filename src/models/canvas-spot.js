// Where a card added with a tap goes: rows, left to right, in the middle of what
// is on screen, around whatever is there. No DOM here;
// controllers/canvas/place.js asks. Also how far a duplicate goes (toolbar.js).
import { bounds, overlaps } from "./canvas-boxes.js";
import { GRID, isLinear } from "./canvas.js";

/** The room left between cards. */
const GAP = GRID * 2;

// Frames hold cards and lines run between them, so neither takes up a spot.
const takesRoom = (el) => !isLinear(el) && el.type !== "frame";

/** How much of a length is inside another, from 0 to 1 (all that would fit counts as 1). */
const inside = (a, length, b, room) => {
	const size = Math.max(1, length); // a flat line has no height
	return (Math.min(a + size, b + room) - Math.max(a, b)) / Math.min(size, room);
};

/** Whether `box` is in view: more than `part` of it each way inside `room`. */
export const inView = (box, room, part = 0.5) => inside(box.x, box.w, room.x, room.w) > part && inside(box.y, box.h, room.y, room.h) > part;

/**
 * How far from `from` (a box) its copy goes, [dx, dy]: the step the last copy was
 * moved by, or right beside the original when that would land out of view.
 */
export function copyStep(from, step, room) {
	const near = [GRID * 1.5, GRID * 1.5];
	if (!step || (!step[0] && !step[1])) return near;
	return inView({ ...from, x: from.x + step[0], y: from.y + step[1] }, room) ? step : near;
}

/**
 * The top left corner, [x, y], for a new thing `w` by `h`. `room` is the part of
 * the board in view, { x, y, w, h }: a row stays inside its sides, but rows go on
 * below its foot when all of it is taken.
 */
export function freeSpot({ w, h }, room, elements) {
	const boxes = elements.filter(takesRoom).map(bounds);
	const hits = (x, y) => boxes.filter((b) => overlaps({ x: x - GAP / 2, y: y - GAP / 2, w: w + GAP, h: h + GAP }, b));
	const step = w + GAP;
	const across = Math.max(1, Math.floor((room.w + GAP) / step));
	const left = room.x + (room.w - (across * step - GAP)) / 2;
	let columns = Array.from({ length: across }, (_, i) => left + i * step);
	const midY = room.y + room.h / 2;
	let top = midY - h / 2;
	const inTheWay = columns.flatMap((x) => hits(x, top));
	if (!inTheWay.length) return [columns[0], top];
	// Go on in the row that is there: the same top, and the same columns when it is as wide.
	const lead = inTheWay.find((b) => b.y <= midY && b.y + b.h >= midY) || inTheWay[0];
	top = lead.y;
	if (Math.abs(lead.w - w) < 1) {
		// A grid step of slack: snapping may have moved the row that much.
		const fit = [];
		for (let x = lead.x - Math.floor((lead.x - room.x + GRID) / step) * step; x + w <= room.x + room.w + GRID; x += step) fit.push(x);
		if (fit.length) columns = fit;
	}
	// Each turn starts below something that was in the way, so it ends.
	for (;;) {
		let below = top;
		for (const x of columns) {
			const taken = hits(x, top);
			if (!taken.length) return [x, top];
			for (const b of taken) below = Math.max(below, b.y + b.h);
		}
		top = below + GAP;
	}
}
