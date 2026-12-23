// The Canvas: a board of shapes, lines, arrows, drawings, text, icons, frames,
// comments, pictures and cards, in pages. No DOM here: the data, its rules,
// and the canvas as text ("code") and back.
//
// A canvas is a document: { v, pages: [{ id, name, elements }], updatedAt }.
// The board in the Canvas tab is kept on this device until it is saved as a
// card; a card that is a canvas keeps it in `note.canvas` (type "canvas"),
// which backs up and syncs with the note like any other field.
//
// Every element has an id, a type and a place (x, y, w, h, in board units).
// The order of `elements` is the order they're drawn in: last on top.
//   shape    shape (SHAPES), fill (a color or "none"), tone (light | bold),
//            stroke (a color), look (plain | shadow | watercolor), weight
//            (s | m | l | xl), dash, text (a label inside), textColor, size, font
//   line / arrow   x1 y1 x2 y2 (ends, absolute), route (straight | elbow |
//            arc | curve; an arrow starts as an elbow; a curve leaves square
//            to the side it holds to, as a mind map's branches do), label
//            (words on its middle), bend (arc's pull, -1..1), split
//            (where an elbow's middle run sits between its ends, 0..1), runs and runsFrom (an
//            elbow shaped by hand: where each straight piece between its ends lies, in order,
//            the first on the runsFrom axis ("x": it goes up and down at that x; "y": across
//            at that y), the rest turning in turn; none: the route is worked out, see
//            elbowRuns), startHead, endHead, from / to
//            ({ id, side }: an end held to the node in the middle of a side
//            of another element, t | r | b | l), stroke, weight, dash
//   draw     points (flat [x, y, x, y, …] inside the box), stroke, pen (s | m | l | xl)
//   text     text, textColor, size (s | m | l), font (sans | serif | mono),
//            textAlign (left | center | right; a shape's label has it too),
//            bold, italic, underline, strike (the whole text's style; a shape's label has them too)
// A color is one of COLORS, or any "#rrggbb" picked by hand (colorHex gives its light fill).
//   icon     icon ("lucide:<name>" | "brand:<slug>"), nodes (its SVG drawn as
//            [tag, attrs] pairs, kept so it shows offline and exports), filled, color
//   frame    name, layout (row | column | grid: keeps what is inside in order), gap,
//            kids (with a layout: what it sets in order; only what is dragged in joins),
//            fullH and holds (only while collapsed: its open height, and what it hides)
//   comment  text, createdAt
//   card     noteId (a card of the notes, drawn small)
//   box      boxId (a box from before Indexes, drawn with its name and how many cards)
//   image    src (a data: picture); iw, ih (its own size), fx, fy (which part shows when it is
//            cropped: 0 to 1, the middle is .5) and zoom (1 and up): drawn from these (double-click)
// Any element can also carry group (the id it shares with the rest of a
// component it was placed with: picked and moved together) and locked.
// One that lines leave can be collapsed: what its lines lead to is folded
// away, and those lines with it, until it is opened again (foldInfo).

import { CANVAS_IMAGE_CHARS } from "../config/images.js";

export const GRID = 16; // board units between the dots
export const MIN_SIZE = 8;

export const SHAPES = ["rectangle", "ellipse", "kite", "triangle", "oval", "parallelogram", "trapezoid", "hexagon", "star", "heart", "cylinder", "cube"];
export const SHAPE_LABEL = {
	rectangle: "Rectangle",
	ellipse: "Ellipse",
	kite: "Kite",
	triangle: "Triangle",
	oval: "Oval",
	parallelogram: "Parallelogram",
	trapezoid: "Trapezoid",
	hexagon: "Hexagon",
	star: "Star",
	heart: "Heart",
	cylinder: "Cylinder",
	cube: "Cube",
};
export const FRAME_LAYOUTS = ["row", "column", "grid"];
export const FRAME_GAPS = [8, 16, 24, 32, 48]; // the space between things in a frame with a layout
export const TYPES = ["shape", "line", "arrow", "draw", "text", "icon", "frame", "comment", "card", "box", "image"];
export const COLORS = ["ink", "gray", "red", "orange", "yellow", "green", "teal", "blue", "violet", "pink"];
export const COLOR_LABEL = { ink: "Ink", gray: "Gray", red: "Red", orange: "Orange", yellow: "Yellow", green: "Green", teal: "Teal", blue: "Blue", violet: "Violet", pink: "Pink" };
// Each color as a line (stroke), a light fill and a bold fill; one set for
// the light theme and one for the dark. Exports always use the light set.
export const PALETTE = {
	light: {
		ink: ["#1d2524", "#eef1f0", "#3c4644"],
		gray: ["#7a8784", "#f1f3f2", "#a6b1ae"],
		red: ["#d22b24", "#fde2e0", "#ef6a63"],
		orange: ["#e4570f", "#ffe6d3", "#ff9450"],
		yellow: ["#c99a06", "#fff4c2", "#ffd43b"],
		green: ["#2f9e44", "#dcf5df", "#69db7c"],
		teal: ["#0e5e63", "#d8eeec", "#38a3a5"],
		blue: ["#1c64d6", "#dce9fd", "#5c9cf5"],
		violet: ["#7048e8", "#ebe4fd", "#9775fa"],
		pink: ["#d6336c", "#fde1ec", "#f783ac"],
	},
	dark: {
		ink: ["#e2ebe9", "#1f2928", "#c9d3d1"],
		gray: ["#94a3a0", "#1d2625", "#5d6b68"],
		red: ["#ff6b63", "#3d1a19", "#c9302a"],
		orange: ["#ff8f52", "#3d2414", "#d4600f"],
		yellow: ["#ffd43b", "#3a3212", "#b98d09"],
		green: ["#69db7c", "#16301b", "#2f9e44"],
		teal: ["#4cc1b6", "#123130", "#16807a"],
		blue: ["#74a9ff", "#162a47", "#2f6fd6"],
		violet: ["#a98bff", "#271d45", "#6e48d9"],
		pink: ["#ff8ab6", "#3d1a29", "#c2306a"],
	},
};
export const WEIGHTS = { s: 1.5, m: 2.5, l: 4, xl: 7 };
export const WEIGHT_LABEL = { s: "Small", m: "Medium", l: "Large", xl: "Extra large" };
export const PENS = { s: 2, m: 4, l: 8, xl: 14 };
export const PEN_LABEL = { s: "Small", m: "Regular", l: "Large", xl: "Extra large" };
export const TEXT_SIZES = { s: 14, m: 20, l: 32 };
export const TEXT_SIZE_LABEL = { s: "Small", m: "Regular", l: "Large" };
export const FONTS = ["sans", "serif", "mono"];
/** How a text's lines line up: a text starts at the left, a shape's label in the middle. */
export const TEXT_ALIGNS = ["left", "center", "right"];
export const TEXT_ALIGN_LABEL = { left: "Align left", center: "Align center", right: "Align right" };
export const FONT_LABEL = { sans: "Sans-serif", serif: "Serif", mono: "Mono" };
export const LOOKS = ["plain", "shadow", "watercolor"];
export const LOOK_LABEL = { plain: "Plain", shadow: "Shadow", watercolor: "Watercolor" };
export const ROUTES = ["straight", "elbow", "arc", "curve"];
export const ROUTE_LABEL = { straight: "Straight", elbow: "Elbow", arc: "Arc", curve: "Curve" };
export const SIDES = ["t", "r", "b", "l"];
/** How a text or a shape's label can be styled, each on or off for the whole of it. */
export const TEXT_STYLES = ["bold", "italic", "underline", "strike"];
export const TEXT_STYLE_LABEL = { bold: "Bold", italic: "Italic", underline: "Underline", strike: "Strikethrough" };
const NO_STYLE = { bold: false, italic: false, underline: false, strike: false };

/** A color picked by hand: "#rrggbb", in lower case. */
export const isHex = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

function mixHex(a, b, t) {
	const ch = (h, i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
	return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) * (1 - t) + ch(b, i) * t).toString(16).padStart(2, "0")).join("")}`;
}

/**
 * A color as hex: which (0 line, 1 light fill, 2 bold fill), in the theme. A
 * color picked by hand is its own line and bold fill; its light fill is it
 * washed toward the page, so a light background stays light in either theme.
 */
export function colorHex(key, which = 0, theme = "light") {
	if (isHex(key)) return which === 1 ? mixHex(key.toLowerCase(), theme === "dark" ? "#141e1d" : "#ffffff", 0.8) : key.toLowerCase();
	const set = PALETTE[theme] || PALETTE.light;
	return (set[key] || set.ink)[which];
}

// Limits, so a canvas from a backup can't grow without end.
const MAX_PAGES = 100;
const MAX_ELEMENTS = 5000;
const MAX_POINTS = 20000; // numbers in one drawing (x and y each count)
const MAX_TEXT = 20000;
const MAX_IMAGE = CANVAS_IMAGE_CHARS; // a picture's data URL, in characters

let counter = 0;
/** A short id for an element or page, unique on this board. */
export function newId(prefix = "e") {
	counter = (counter + 1) % 1296;
	return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** A new, empty canvas document with one page. */
export function newDoc(now = new Date().toISOString()) {
	return { v: 1, pages: [newPage(1)], updatedAt: now };
}

export function newPage(n = 1) {
	return { id: newId("p"), name: `Page ${n}`, elements: [] };
}

/** An element of `type` with the usual look, at x, y. */
export function makeElement(type, props = {}) {
	const base = { id: newId(), type, x: 0, y: 0, w: 0, h: 0 };
	if (type === "shape") Object.assign(base, { shape: "rectangle", fill: "none", tone: "light", stroke: "ink", look: "plain", weight: "m", dash: false, text: "", textColor: "ink", size: "m", font: "sans", textAlign: "center", ...NO_STYLE });
	if (type === "line" || type === "arrow") Object.assign(base, { x1: 0, y1: 0, x2: 0, y2: 0, route: type === "arrow" ? "elbow" : "straight", label: "", bend: 0.3, split: 0.5, runs: [], runsFrom: "", startHead: false, endHead: type === "arrow", from: null, to: null, stroke: "ink", weight: "m", dash: false });
	if (type === "draw") Object.assign(base, { points: [], stroke: "ink", pen: "m" });
	if (type === "text") Object.assign(base, { text: "", textColor: "ink", size: "m", font: "sans", textAlign: "left", ...NO_STYLE });
	if (type === "icon") Object.assign(base, { icon: "", nodes: [], filled: false, color: "ink", w: 48, h: 48 });
	if (type === "frame") Object.assign(base, { name: "Frame", layout: "", gap: 0, fullH: 0, holds: [] });
	if (type === "comment") Object.assign(base, { text: "", createdAt: new Date().toISOString(), w: 26, h: 26 });
	if (type === "card") Object.assign(base, { noteId: "", appearance: "original", w: 220, h: 150 });
	if (type === "box") Object.assign(base, { boxId: "", appearance: "original", w: 200, h: 140 });
	if (type === "image") Object.assign(base, { src: "", iw: 0, ih: 0, fx: 0.5, fy: 0.5, zoom: 1 });
	return Object.assign(base, props);
}

export const isLinear = (el) => el && (el.type === "line" || el.type === "arrow");

/** Whether an element can take arrows on the nodes at the middle of its sides. */
export const canConnect = (el) => !!el && !isLinear(el) && el.type !== "comment";

// ---- Geometry ----------------------------------------------------------------------

/** An element's box on the board: { x, y, w, h }. A line's covers both ends. */
export function bounds(el) {
	if (isLinear(el)) {
		const pts = lineTrace(el);
		const xs = pts.map((p) => p[0]);
		const ys = pts.map((p) => p[1]);
		const x = Math.min(...xs);
		const y = Math.min(...ys);
		return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
	}
	return { x: el.x, y: el.y, w: el.w, h: el.h };
}

/** The box around several elements, or null for none. */
export function boundsOf(els) {
	let x1 = Infinity;
	let y1 = Infinity;
	let x2 = -Infinity;
	let y2 = -Infinity;
	for (const el of els) {
		const b = bounds(el);
		x1 = Math.min(x1, b.x);
		y1 = Math.min(y1, b.y);
		x2 = Math.max(x2, b.x + b.w);
		y2 = Math.max(y2, b.y + b.h);
	}
	return x1 === Infinity ? null : { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** A frame's snapped rectangle, with space around its selected elements. */
export function frameAround(box, snapping = false) {
	if (!box) return null;
	const pad = GRID * 2;
	const x = snap(box.x - pad, snapping), y = snap(box.y - pad, snapping);
	return { x, y, w: snap(box.x + box.w + pad, snapping) - x, h: snap(box.y + box.h + pad, snapping) - y };
}

/** The node at the middle of side `side` of a box. */
export function anchorPoint(b, side) {
	if (side === "t") return [b.x + b.w / 2, b.y];
	if (side === "r") return [b.x + b.w, b.y + b.h / 2];
	if (side === "b") return [b.x + b.w / 2, b.y + b.h];
	return [b.x, b.y + b.h / 2];
}

/** How far an elbow goes straight out of a side before it turns. */
export const OUT = 20;

/** What an elbow's route needs to know: the sides its ends hold to, and its pieces if shaped by hand. */
export const lineSides = (el) => ({ from: el.from && el.from.side, to: el.to && el.to.side, runs: el.runs || [], runsFrom: el.runsFrom || "" });

/** Which way a side faces: [dx, dy]. */
export const sideDir = (side) => ({ t: [0, -1], r: [1, 0], b: [0, 1], l: [-1, 0] })[side] || [0, 0];

/** A line's two ends, following the elements they hold to. `byId` finds them. */
export function lineEnds(el, byId) {
	let a = [el.x1, el.y1];
	let b = [el.x2, el.y2];
	const from = el.from && byId && byId.get(el.from.id);
	const to = el.to && byId && byId.get(el.to.id);
	if (from && canConnect(from)) a = anchorPoint(bounds(from), el.from.side);
	if (to && canConnect(to)) b = anchorPoint(bounds(to), el.to.side);
	return [a, b];
}

/**
 * An elbow's frame: where it has left its start and is about to reach its end
 * (straight out of the sides it holds to, a tangent), and whether its middle
 * run goes across (true) or down.
 */
export function elbowFrame(a, b, sides = {}) {
	const ds = sideDir(sides.from);
	const de = sideDir(sides.to);
	const p1 = sides.from ? [a[0] + ds[0] * OUT, a[1] + ds[1] * OUT] : a;
	const p2 = sides.to ? [b[0] + de[0] * OUT, b[1] + de[1] * OUT] : b;
	const horizontalFirst = sides.from ? ds[0] !== 0 : Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
	return { p1, p2, horizontalFirst };
}

// ---- An elbow shaped by hand -------------------------------------------------------------
// An elbow is straight pieces, each turning square to the last. One shaped by
// hand keeps where its middle pieces lie (runs); its first and last pieces
// go through its ends, so they follow the boxes they hold to.

const other = (axis) => (axis === "x" ? "y" : "x");
const at = (p, axis) => (axis === "x" ? p[0] : p[1]);
/** The axis a piece leaving a side lies on: out of the left or right it goes across, at a y. */
const sideAxis = (side) => (side === "l" || side === "r" ? "y" : "x");

/**
 * Every piece of an elbow shaped by hand, in order: { axis, at, end } for the
 * pieces through its ends, { axis, at, stub } for a short piece put in so it
 * still leaves and reaches a side square to it, and { axis, at, i } for its
 * runs (i: which). Null when it has no runs.
 */
export function elbowRuns(a, b, sides = {}) {
	const runs = sides.runs || [];
	if (!runs.length || !sides.runsFrom) return null;
	const free = runs.map((v, i) => ({ axis: i % 2 ? other(sides.runsFrom) : sides.runsFrom, at: v, i }));
	const first = free[0];
	const last = free[free.length - 1];
	const oA = sides.from ? sideAxis(sides.from) : other(first.axis);
	const oB = sides.to ? sideAxis(sides.to) : other(last.axis);
	const list = [{ axis: oA, at: at(a, oA), end: "from" }];
	if (first.axis === oA) {
		const d = sideDir(sides.from);
		list.push({ axis: other(oA), at: at(a, other(oA)) + at(d, other(oA)) * OUT, stub: true });
	}
	list.push(...free);
	if (last.axis === oB) {
		const d = sideDir(sides.to);
		list.push({ axis: other(oB), at: at(b, other(oB)) + at(d, other(oB)) * OUT, stub: true });
	}
	list.push({ axis: oB, at: at(b, oB), end: "to" });
	return list;
}

/** Where two pieces meet. */
const corner = (p, q) => (p.axis === "x" ? [p.at, q.at] : [q.at, p.at]);

/** Points with the repeats and the points in a straight row left out. */
function tidy(pts) {
	const clean = [];
	for (const p of pts) {
		const last = clean[clean.length - 1];
		if (last && Math.abs(last[0] - p[0]) < 0.01 && Math.abs(last[1] - p[1]) < 0.01) continue;
		clean.push(p);
	}
	for (let i = clean.length - 2; i > 0; i--) {
		const [p, q, r] = [clean[i - 1], clean[i], clean[i + 1]];
		if ((Math.abs(p[0] - q[0]) < 0.01 && Math.abs(q[0] - r[0]) < 0.01) || (Math.abs(p[1] - q[1]) < 0.01 && Math.abs(q[1] - r[1]) < 0.01)) clean.splice(i, 1);
	}
	return clean;
}

/**
 * Shapes an elbow by hand from how it is drawn now (pts), to slide its piece
 * k: { runs, runsFrom, idx (the run that piece is now) }, or null. A piece
 * through an end can't move off it, so sliding one puts two pieces in there:
 * a short one out of the end, and the one that slides.
 */
export function shapeElbow(pts, k) {
	const m = pts.length - 1;
	if (m < 1 || k < 0 || k >= m) return null;
	const segs = [];
	for (let i = 0; i < m; i++) {
		const [p, q] = [pts[i], pts[i + 1]];
		const upright = Math.abs(p[0] - q[0]) < 0.01;
		if (!upright && Math.abs(p[1] - q[1]) >= 0.01) return null; // not square
		segs.push({ axis: upright ? "x" : "y", at: upright ? p[0] : p[1] });
	}
	// The short piece out of an end: OUT long, or half the piece when that is shorter.
	const stub = (seg, from, to) => {
		const ax = other(seg.axis);
		const len = at(to, ax) - at(from, ax);
		return { axis: ax, at: at(from, ax) + Math.sign(len) * Math.min(OUT, Math.abs(len) / 2) };
	};
	let list = segs;
	let idx = k;
	if (m === 1) {
		list = [segs[0], stub(segs[0], pts[0], pts[1]), { ...segs[0] }, stub(segs[0], pts[1], pts[0]), { ...segs[0] }];
		idx = 2;
	} else if (k === 0) {
		list = [segs[0], stub(segs[0], pts[0], pts[1]), { ...segs[0] }, ...segs.slice(1)];
		idx = 2;
	} else if (k === m - 1) {
		list = [...segs.slice(0, -1), { ...segs[m - 1] }, stub(segs[m - 1], pts[m], pts[m - 1]), segs[m - 1]];
		idx = m - 1;
	}
	const r2 = (v) => Math.round(v * 100) / 100;
	return { runs: list.slice(1, -1).map((p) => r2(p.at)), runsFrom: list[1].axis, idx: idx - 1 };
}

/**
 * An elbow's runs with the pieces that came to no length taken out (with the
 * piece after, so the rest still turn in turn): { runs, runsFrom }. With none
 * left, its route is worked out again.
 */
export function tidyRuns(a, b, sides) {
	const list = elbowRuns(a, b, sides);
	if (!list) return { runs: [], runsFrom: "" };
	const free = (p) => p && p.i !== undefined;
	for (let j = 1; j < list.length - 1; j++) {
		if (!free(list[j]) || Math.abs(list[j + 1].at - list[j - 1].at) >= 0.5) continue;
		if (free(list[j + 1])) list.splice(j, 2);
		else if (free(list[j - 1])) list.splice(j - 1, 2);
		else list.splice(j, 1);
		j = 0;
	}
	const runs = list.filter(free);
	return { runs: runs.map((p) => p.at), runsFrom: runs.length ? runs[0].axis : "" };
}

/**
 * The points a line passes through, ends included: two for a straight line,
 * the corners of an elbow, or the start, pull and end of an arc (a curve).
 */
export function routePoints(a, b, route, sides = {}, bend = 0.3, split = 0.5) {
	if (route === "elbow") {
		const shaped = elbowRuns(a, b, sides);
		if (shaped) {
			const pts = [a];
			for (let i = 0; i < shaped.length - 1; i++) pts.push(corner(shaped[i], shaped[i + 1]));
			pts.push(b);
			return tidy(pts);
		}
		const { p1, p2, horizontalFirst } = elbowFrame(a, b, sides);
		// The middle run sits `split` of the way between the two ends (0.5: halfway).
		const mx = p1[0] + (p2[0] - p1[0]) * split;
		const my = p1[1] + (p2[1] - p1[1]) * split;
		const mid = horizontalFirst ? [[mx, p1[1]], [mx, p2[1]]] : [[p1[0], my], [p2[0], my]];
		// Drop points that repeat or sit in a straight run.
		return tidy([a, p1, ...mid, p2, b]);
	}
	if (route === "arc") {
		const mx = (a[0] + b[0]) / 2;
		const my = (a[1] + b[1]) / 2;
		const dx = b[0] - a[0];
		const dy = b[1] - a[1];
		// The curve's pull: out from the middle, square to the line.
		return [a, [mx - dy * bend, my + dx * bend], b];
	}
	if (route === "curve") {
		// Each end leaves square to the side it holds to; a free end heads
		// along the longer way to the other. The pull grows with the distance.
		const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
		const k = Math.max(Math.min(24, len / 2), len * 0.4);
		const across = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
		const free = (p, q) => (across ? [Math.sign(q[0] - p[0]) || 1, 0] : [0, Math.sign(q[1] - p[1]) || 1]);
		const ds = sides.from ? sideDir(sides.from) : free(a, b);
		const de = sides.to ? sideDir(sides.to) : free(b, a);
		return [a, [a[0] + ds[0] * k, a[1] + ds[1] * k], [b[0] + de[0] * k, b[1] + de[1] * k], b];
	}
	return [a, b];
}

/** A line's points as drawn (see routePoints). */
export function linePoints(el, byId) {
	const [a, b] = lineEnds(el, byId);
	return routePoints(a, b, el.route, lineSides(el), el.bend ?? 0.3, el.split ?? 0.5);
}

const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

/** How far point p is from the segment a–b. */
export function segDist(p, a, b) {
	const l2 = dist2(a, b);
	if (!l2) return Math.sqrt(dist2(p, a));
	const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2));
	return Math.sqrt(dist2(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]));
}

/** Points along a quadratic curve, for hit tests and boxes. */
export function curvePoints(a, c, b, n = 16) {
	const out = [];
	for (let i = 0; i <= n; i++) {
		const t = i / n;
		const u = 1 - t;
		out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
	}
	return out;
}

/** Points along a cubic curve (a "curve" line: start, two pulls, end). */
export function cubicPoints(a, c1, c2, b, n = 20) {
	const out = [];
	for (let i = 0; i <= n; i++) {
		const t = i / n;
		const u = 1 - t;
		const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
		out.push([k[0] * a[0] + k[1] * c1[0] + k[2] * c2[0] + k[3] * b[0], k[0] * a[1] + k[1] * c1[1] + k[2] * c2[1] + k[3] * b[1]]);
	}
	return out;
}

/** A line as the straight runs it is drawn along (its curves as short steps). */
export function lineTrace(el, byId) {
	const pts = linePoints(el, byId);
	if (el.route === "arc") return curvePoints(pts[0], pts[1], pts[2]);
	if (el.route === "curve") return cubicPoints(pts[0], pts[1], pts[2], pts[3]);
	return pts;
}

/** The point halfway along a line, where its label sits. */
export function lineMiddle(el, byId) {
	const pts = lineTrace(el, byId);
	let total = 0;
	for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
	let left = total / 2;
	for (let i = 1; i < pts.length; i++) {
		const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
		if (d >= left && d > 0) return [pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * left) / d, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * left) / d];
		left -= d;
	}
	return pts[0];
}

/** Whether point p (board units) touches the element, within `tol`. */
export function hitTest(el, p, tol, byId) {
	if (isLinear(el)) {
		const pts = lineTrace(el, byId);
		for (let i = 1; i < pts.length; i++) if (segDist(p, pts[i - 1], pts[i]) <= tol + WEIGHTS[el.weight || "m"]) return true;
		return false;
	}
	if (el.type === "draw") {
		if (p[0] < el.x - tol || p[1] < el.y - tol || p[0] > el.x + el.w + tol || p[1] > el.y + el.h + tol) return false;
		const pts = el.points;
		const lp = [p[0] - el.x, p[1] - el.y];
		const r = tol + PENS[el.pen || "m"] / 2;
		if (pts.length === 2) return Math.sqrt(dist2(lp, [pts[0], pts[1]])) <= r;
		for (let i = 2; i < pts.length; i += 2) if (segDist(lp, [pts[i - 2], pts[i - 1]], [pts[i], pts[i + 1]]) <= r) return true;
		return false;
	}
	if (el.type === "frame") {
		// A frame is picked by its edge or its name, so what's inside stays easy to reach.
		const inside = p[0] >= el.x + tol && p[1] >= el.y + tol && p[0] <= el.x + el.w - tol && p[1] <= el.y + el.h - tol;
		const onBox = p[0] >= el.x - tol && p[1] >= el.y - 24 - tol && p[0] <= el.x + el.w + tol && p[1] <= el.y + el.h + tol;
		return onBox && (!inside || p[1] < el.y);
	}
	if (el.type === "shape" && el.fill === "none" && !el.text) {
		// An empty outline is picked by its line, or anywhere inside it (easier to grab).
		return p[0] >= el.x - tol && p[1] >= el.y - tol && p[0] <= el.x + el.w + tol && p[1] <= el.y + el.h + tol;
	}
	return p[0] >= el.x - tol && p[1] >= el.y - tol && p[0] <= el.x + el.w + tol && p[1] <= el.y + el.h + tol;
}

/** Whether two boxes overlap. */
export const overlaps = (a, b) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

/** Whether box `inner` sits wholly inside box `outer`. */
export const contains = (outer, inner) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

export const snap = (v, on) => (on ? Math.round(v / GRID) * GRID : v);

/** Moves an element by dx, dy (a drawing's points stay put inside its box). */
export function moveBy(el, dx, dy) {
	el.x += dx;
	el.y += dy;
	if (isLinear(el)) {
		el.x1 += dx;
		el.y1 += dy;
		el.x2 += dx;
		el.y2 += dy;
		if (el.runs && el.runs.length) el.runs = el.runs.map((v, i) => v + (((i % 2 ? other(el.runsFrom) : el.runsFrom) === "x") ? dx : dy));
	}
}

/** A line's box (x, y, w, h) brought up to date with its ends. */
export function fitLine(el, byId) {
	const [a, b] = lineEnds(el, byId);
	el.x1 = a[0];
	el.y1 = a[1];
	el.x2 = b[0];
	el.y2 = b[1];
	const bx = bounds(el);
	el.x = bx.x;
	el.y = bx.y;
	el.w = bx.w;
	el.h = bx.h;
}

/** A drawing's box fitted to its points (which become relative to it). */
export function fitDrawing(el) {
	const pts = el.points;
	if (!pts.length) return el;
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (let i = 0; i < pts.length; i += 2) {
		minX = Math.min(minX, pts[i]);
		maxX = Math.max(maxX, pts[i]);
		minY = Math.min(minY, pts[i + 1]);
		maxY = Math.max(maxY, pts[i + 1]);
	}
	for (let i = 0; i < pts.length; i += 2) {
		pts[i] = Math.round((pts[i] - minX) * 10) / 10;
		pts[i + 1] = Math.round((pts[i + 1] - minY) * 10) / 10;
	}
	el.x += minX;
	el.y += minY;
	el.w = Math.max(1, maxX - minX);
	el.h = Math.max(1, maxY - minY);
	return el;
}

/** Resizes a drawing's points to a new box size. */
export function scaleDrawing(el, w, h) {
	const sx = el.w ? w / el.w : 1;
	const sy = el.h ? h / el.h : 1;
	for (let i = 0; i < el.points.length; i += 2) {
		el.points[i] *= sx;
		el.points[i + 1] *= sy;
	}
	el.w = w;
	el.h = h;
}

/** Every element on a page that holds to element `id` (lines and arrows). */
export function linesTo(elements, ids) {
	const set = ids instanceof Set ? ids : new Set([ids]);
	return elements.filter((el) => isLinear(el) && ((el.from && set.has(el.from.id)) || (el.to && set.has(el.to.id))));
}

// ---- Folding -----------------------------------------------------------------------
//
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

// ---- Words -------------------------------------------------------------------------

/** All the words on a canvas, page by page (for its card's text and the search). */
export function docText(doc) {
	const out = [];
	for (const page of doc.pages) {
		for (const el of page.elements) {
			const t = el.type === "frame" ? el.name : isLinear(el) ? el.label : el.text;
			if (typeof t === "string" && t.trim()) out.push(t.trim());
		}
	}
	return out.join("\n");
}

/** How many things are on a canvas. */
export const elementCount = (doc) => doc.pages.reduce((k, p) => k + p.elements.length, 0);

// ---- Checking a canvas from a backup ------------------------------------------------

const SAFE = /^[\w-]{1,80}$/;
const num = (v, d = 0) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);
const str = (v, max = MAX_TEXT) => (typeof v === "string" ? v.slice(0, max) : "");
const color = (v, d = "ink") => (isHex(v) ? v.toLowerCase() : pick(v, COLORS, d));
/** An elbow's runs, well-formed: numbers on a known first axis, or none. */
function runsOf(el) {
	const runs = Array.isArray(el.runs) ? el.runs.slice(0, 200).filter((v) => typeof v === "number" && Number.isFinite(v)) : [];
	const from = el.runsFrom === "x" || el.runsFrom === "y" ? el.runsFrom : "";
	return runs.length && from && runs.length === el.runs.length ? { runs, runsFrom: from } : { runs: [], runsFrom: "" };
}
const styles = (el) => Object.fromEntries(TEXT_STYLES.map((k) => [k, el[k] === true]));

// Icon drawings are kept as plain [tag, attrs] pairs: only these tags and
// attributes, numbers and path data, so nothing else can ride along.
const ICON_TAGS = ["path", "circle", "ellipse", "rect", "line", "polyline", "polygon"];
const ICON_ATTRS = ["d", "cx", "cy", "r", "rx", "ry", "x", "y", "width", "height", "x1", "y1", "x2", "y2", "points"];
const SAFE_ATTR = /^[\d\s.,+\-eEMmLlHhVvCcSsQqTtAaZz]*$/;

export function normalizeNodes(nodes) {
	if (!Array.isArray(nodes)) return [];
	const out = [];
	for (const n of nodes.slice(0, 40)) {
		if (!Array.isArray(n) || !ICON_TAGS.includes(n[0]) || !n[1] || typeof n[1] !== "object") continue;
		const attrs = {};
		for (const k of ICON_ATTRS) {
			const v = n[1][k];
			if ((typeof v === "string" || typeof v === "number") && SAFE_ATTR.test(String(v)) && String(v).length < 20000) attrs[k] = String(v);
		}
		if (Object.keys(attrs).length) out.push([n[0], attrs]);
	}
	return out;
}

const side = (v) => pick(v, SIDES, "");
const bind = (b) => (b && typeof b === "object" && SAFE.test(b.id || "") && side(b.side) ? { id: b.id, side: b.side } : null);

/** One element, well-formed, or null. */
export function normalizeElement(el) {
	if (!el || typeof el !== "object" || !TYPES.includes(el.type) || !SAFE.test(el.id || "")) return null;
	const out = { id: el.id, type: el.type, x: num(el.x), y: num(el.y), w: Math.max(0, num(el.w)), h: Math.max(0, num(el.h)) };
	// Things made into a component together move and are picked together (a group).
	if (SAFE.test(el.group || "")) out.group = el.group;
	// A group inside that group (the inner one folds as a unit; the outer one picks and moves).
	if (out.group && el.sub !== el.group && SAFE.test(el.sub || "")) out.sub = el.sub;
	// Locked (Alt+L): stays put, can't be resized or deleted until unlocked.
	if (el.locked === true) out.locked = true;
	// Collapsed: what its lines lead to is folded away (see foldInfo).
	if (el.collapsed === true && canConnect(el)) out.collapsed = true;
	switch (el.type) {
		case "shape":
			Object.assign(out, {
				shape: pick(el.shape, SHAPES, "rectangle"),
				fill: el.fill === "none" ? "none" : color(el.fill, "none"),
				tone: pick(el.tone, ["light", "bold"], "light"),
				stroke: color(el.stroke),
				look: pick(el.look, LOOKS, "plain"),
				weight: pick(el.weight, Object.keys(WEIGHTS), "m"),
				dash: el.dash === true,
				text: str(el.text),
				textColor: color(el.textColor),
				size: pick(el.size, Object.keys(TEXT_SIZES), "m"),
				font: pick(el.font, FONTS, "sans"),
				textAlign: pick(el.textAlign, TEXT_ALIGNS, "center"),
				...styles(el),
			});
			break;
		case "line":
		case "arrow":
			Object.assign(out, {
				x1: num(el.x1),
				y1: num(el.y1),
				x2: num(el.x2),
				y2: num(el.y2),
				route: pick(el.route, ROUTES, "straight"),
				label: str(el.label, 200),
				bend: Math.max(-1, Math.min(1, num(el.bend, 0.3))),
				split: Math.max(-2, Math.min(3, num(el.split, 0.5))),
				...runsOf(el),
				startHead: el.startHead === true,
				endHead: el.endHead === true,
				from: bind(el.from),
				to: bind(el.to),
				stroke: color(el.stroke),
				weight: pick(el.weight, Object.keys(WEIGHTS), "m"),
				dash: el.dash === true,
			});
			break;
		case "draw":
			Object.assign(out, {
				points: Array.isArray(el.points) ? el.points.slice(0, MAX_POINTS).map((v) => num(v)) : [],
				stroke: color(el.stroke),
				pen: pick(el.pen, Object.keys(PENS), "m"),
			});
			if (out.points.length % 2) out.points.pop();
			break;
		case "text":
			Object.assign(out, { text: str(el.text), textColor: color(el.textColor), size: pick(el.size, Object.keys(TEXT_SIZES), "m"), font: pick(el.font, FONTS, "sans"), textAlign: pick(el.textAlign, TEXT_ALIGNS, "left"), ...styles(el) });
			break;
		case "icon":
			Object.assign(out, { icon: /^(?:lucide|brand):[\w-]{1,80}$/.test(el.icon || "") ? el.icon : "", nodes: normalizeNodes(el.nodes), filled: el.filled === true, color: color(el.color) });
			break;
		case "frame":
			out.name = str(el.name, 200);
			if (FRAME_LAYOUTS.includes(el.layout)) out.layout = el.layout;
			// What a frame with a layout sets in order (models/canvas-layout.js: kidsOf).
			if (out.layout && Array.isArray(el.kids)) out.kids = el.kids.filter((id) => SAFE.test(id || "")).slice(0, 5000);
			if (FRAME_GAPS.includes(el.gap)) out.gap = el.gap;
			if (el.collapsed === true && num(el.fullH) > 0) {
				out.fullH = num(el.fullH);
				out.holds = Array.isArray(el.holds) ? el.holds.filter((id) => SAFE.test(id || "")).slice(0, 5000) : [];
			}
			break;
		case "comment":
			Object.assign(out, { text: str(el.text), createdAt: typeof el.createdAt === "string" && !isNaN(Date.parse(el.createdAt)) ? el.createdAt : "" });
			break;
		case "box":
			out.boxId = /^[\w-]{1,100}$/.test(el.boxId || "") ? el.boxId : "";
			out.appearance = el.appearance === "compact" ? "compact" : "original";
			break;
		case "card":
			out.noteId = /^[\w-]{1,100}$/.test(el.noteId || "") ? el.noteId : "";
			out.appearance = el.appearance === "compact" ? "compact" : "original";
			break;
		case "image":
			out.src = typeof el.src === "string" && /^data:image\/(?:png|jpe?g|webp|gif);base64,[\w+/=]+$/i.test(el.src) && el.src.length <= MAX_IMAGE ? el.src : "";
			// Which part of a cropped picture shows (needs its own size to be worked out).
			if (num(el.iw) > 0 && num(el.ih) > 0 && num(el.iw) < 30000 && num(el.ih) < 30000) {
				Object.assign(out, { iw: num(el.iw), ih: num(el.ih) });
				const unit = (v) => Math.min(1, Math.max(0, num(v, 0.5)));
				if (unit(el.fx) !== 0.5) out.fx = unit(el.fx);
				if (unit(el.fy) !== 0.5) out.fy = unit(el.fy);
				if (num(el.zoom, 1) > 1) out.zoom = Math.min(8, num(el.zoom, 1));
			}
			break;
	}
	return out;
}

/** A canvas from a backup or another device, well-formed, or null. */
export function normalizeCanvas(doc) {
	if (!doc || typeof doc !== "object" || !Array.isArray(doc.pages)) return null;
	const pages = doc.pages
		.filter((p) => p && typeof p === "object" && SAFE.test(p.id || ""))
		.slice(0, MAX_PAGES)
		.map((p, i) => ({
			id: p.id,
			name: str(p.name, 120) || `Page ${i + 1}`,
			elements: (Array.isArray(p.elements) ? p.elements : []).slice(0, MAX_ELEMENTS).map(normalizeElement).filter(Boolean),
		}));
	if (!pages.length) return null;
	const versions = normalizeVersions(doc.versions);
	return { v: 1, pages, updatedAt: typeof doc.updatedAt === "string" && !isNaN(Date.parse(doc.updatedAt)) ? doc.updatedAt : "", ...(versions.length ? { versions } : {}) };
}

/** In a version, a picture kept only once: the same as in the next newer version (models/canvas-versions.js). */
export const SAME = "=";

/** A canvas's earlier versions, checked like the board; a picture kept as SAME stays so. */
function normalizeVersions(list) {
	if (!Array.isArray(list)) return [];
	return list
		.slice(0, 60)
		.map((v) => {
			if (!v || typeof v.savedAt !== "string" || isNaN(Date.parse(v.savedAt)) || !Array.isArray(v.pages)) return null;
			const same = new Set(v.pages.flatMap((p) => (p && Array.isArray(p.elements) ? p.elements : []).filter((e) => e && e.type === "image" && e.src === SAME).map((e) => e.id)));
			const d = normalizeCanvas({ pages: v.pages });
			if (!d) return null;
			for (const p of d.pages) for (const e of p.elements) if (same.has(e.id)) e.src = SAME;
			return { savedAt: v.savedAt, pages: d.pages, ...(v.star === true ? { star: true } : {}) };
		})
		.filter(Boolean);
}

// ---- The canvas as code -----------------------------------------------------------
//
// One line per element, readable and easy to change by hand, then turned back
// into the picture:
//
//   page "Ideas"
//   rectangle #a1 x=96 y=64 w=160 h=96 fill=yellow tone=light text="Hello"
//   arrow #a3 from=a1:r to=a2:l route=elbow
//
// A line starts with what the element is (a shape's name, or line, arrow,
// draw, text, icon, frame, comment, card, image), then its #id, then
// key=value pairs. Words with spaces go in double quotes (\" and \n inside).
// Anything left out takes the usual value.

const CODE_SKIP = new Set(["id", "type", "shape", "nodes", "holds", "kids"]);
const CODE_ORDER = ["group", "sub", "locked", "collapsed", "x", "y", "w", "h", "x1", "y1", "x2", "y2", "from", "to", "route", "label", "bend", "split", "runsFrom", "runs", "startHead", "endHead", "fill", "tone", "stroke", "look", "weight", "dash", "pen", "color", "icon", "filled", "name", "layout", "gap", "fullH", "noteId", "boxId", "appearance", "text", "textColor", "size", "font", "textAlign", "bold", "italic", "underline", "strike", "createdAt", "points", "iw", "ih", "fx", "fy", "zoom", "src"];

/** Makes `list` one group, `id`. A group already there stays inside it as a smaller group, not merged away. */
export function groupInto(list, id) {
	for (const e of list) {
		if (e.group) e.sub = e.sub || e.group;
		e.group = id;
	}
}

/** Takes one level off each: a smaller group inside becomes the group, or the thing is left free. */
export function peelGroup(list) {
	for (const e of list) {
		if (e.sub) {
			e.group = e.sub;
			delete e.sub;
		} else delete e.group;
	}
}

/**
 * The picked things and, for each picked frame, what it holds (a collapsed one
 * holds what it has folded away) and the lines between those: what copying or
 * duplicating a frame should take.
 */
export function withHeld(all, list) {
	const ids = new Set(list.map((e) => e.id));
	for (const f of list) {
		if (f.type !== "frame") continue;
		const box = bounds(f);
		for (const id of f.holds || []) ids.add(id);
		for (const e of all) if (e.id !== f.id && contains(box, bounds(e))) ids.add(e.id);
	}
	for (const e of all) if (isLinear(e) && !ids.has(e.id) && e.from && e.to && ids.has(e.from.id) && ids.has(e.to.id)) ids.add(e.id);
	return all.filter((e) => ids.has(e.id));
}

/** Copies of elements with new ids (lines between them held to the copies; a group gets a new id), moved by dx, dy. */
export function cloneElements(list, dx = 0, dy = 0) {
	const ids = new Map(list.map((e) => [e.id, newId()]));
	const groups = new Map();
	return list.map((e) => {
		const c = JSON.parse(JSON.stringify(e));
		c.id = ids.get(e.id);
		if (c.group) {
			if (!groups.has(c.group)) groups.set(c.group, newId("g"));
			c.group = groups.get(c.group);
		}
		if (c.sub) {
			if (!groups.has(c.sub)) groups.set(c.sub, newId("g"));
			c.sub = groups.get(c.sub);
		}
		delete c.locked;
		if (Array.isArray(c.holds)) c.holds = c.holds.map((id) => ids.get(id)).filter(Boolean);
		if (Array.isArray(c.kids)) c.kids = c.kids.map((id) => ids.get(id)).filter(Boolean);
		moveBy(c, dx, dy);
		if (isLinear(c)) {
			c.from = c.from && ids.has(c.from.id) ? { ...c.from, id: ids.get(c.from.id) } : null;
			c.to = c.to && ids.has(c.to.id) ? { ...c.to, id: ids.get(c.to.id) } : null;
		}
		return c;
	});
}

const quote = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
const bare = (s) => (/^[\w.:#+-]+$/.test(s) ? s : quote(s));

function codeValue(k, v) {
	if (k === "from" || k === "to") return v ? `${v.id}:${v.side}` : null;
	if (k === "runs") return quote(v.join(" "));
	if (k === "points") {
		const pairs = [];
		for (let i = 0; i < v.length; i += 2) pairs.push(`${v[i]},${v[i + 1]}`);
		return quote(pairs.join(" "));
	}
	if (typeof v === "boolean") return v ? "1" : "0";
	if (typeof v === "number") return String(Math.round(v * 100) / 100);
	if (typeof v === "string") return k === "text" || k === "name" || k === "label" ? quote(v) : bare(v);
	return null;
}

/** One element as a line of code. Values equal to the usual ones are left out. */
export function elementCode(el) {
	const kind = el.type === "shape" ? el.shape : el.type;
	const defaults = makeElement(el.type);
	const parts = [kind, `#${el.id}`];
	for (const k of CODE_ORDER) {
		if (!(k in el) || CODE_SKIP.has(k)) continue;
		const v = el[k];
		if (isLinear(el) && ["x", "y", "w", "h"].includes(k)) continue;
		if ((k === "points" || k === "runs") && !v.length) continue;
		if (!["x", "y", "w", "h"].includes(k) && JSON.stringify(v) === JSON.stringify(defaults[k])) continue;
		if ((k === "locked" || k === "collapsed") && !v) continue;
		const out = codeValue(k, v);
		if (out !== null) parts.push(`${k}=${out}`);
	}
	return parts.join(" ");
}

/** A whole canvas as code: pages and their elements. */
export function docCode(doc) {
	const lines = ["# Sincerely Yours canvas: one line per element, last on top. Change it and press Apply."];
	for (const page of doc.pages) {
		lines.push("", `page ${quote(page.name)} #${page.id}`);
		for (const el of page.elements) lines.push(elementCode(el));
	}
	return lines.join("\n") + "\n";
}

function tokenize(line) {
	const out = [];
	let i = 0;
	while (i < line.length) {
		if (/\s/.test(line[i])) {
			i++;
			continue;
		}
		let tok = "";
		while (i < line.length && !/\s/.test(line[i])) {
			if (line[i] === '"') {
				i++;
				while (i < line.length && line[i] !== '"') {
					if (line[i] === "\\" && i + 1 < line.length) {
						const c = line[i + 1];
						tok += c === "n" ? "\n" : c;
						i += 2;
					} else tok += line[i++];
				}
				i++;
			} else tok += line[i++];
		}
		out.push(tok);
	}
	return out;
}

const KIND_TYPE = Object.fromEntries([...SHAPES.map((s) => [s, "shape"]), ...["line", "arrow", "draw", "text", "icon", "frame", "comment", "card", "box", "image"].map((t) => [t, t]), ["shelf", "box"], ["rect", "shape"], ["circle", "shape"], ["diamond", "shape"]]);
const KIND_SHAPE = { rect: "rectangle", circle: "ellipse", diamond: "kite" };

function parseValue(k, v, el) {
	if (k === "from" || k === "to") {
		const [id, s] = v.split(":");
		return id && SIDES.includes(s) ? { id, side: s } : null;
	}
	if (k === "points") {
		const out = [];
		for (const pair of v.trim().split(/\s+/)) {
			const [x, y] = pair.split(",").map(Number);
			if (Number.isFinite(x) && Number.isFinite(y)) out.push(x, y);
		}
		return out;
	}
	if (k === "runs") return v.trim() ? v.trim().split(/\s+/).map(Number).filter(Number.isFinite) : [];
	const d = el[k];
	if (typeof d === "boolean") return v === "1" || v === "true" || v === "yes";
	if (typeof d === "number") return Number(v);
	return v;
}

/**
 * Code back into a canvas. Returns { doc, errors }: lines that couldn't be
 * read are left out, and listed (line number and why).
 */
export function parseCode(text, base) {
	const errors = [];
	const pages = [];
	let page = null;
	const lines = String(text || "").split(/\r?\n/);
	const keep = new Map(); // id -> the element as it was, for what code can't say (an icon's drawing)
	for (const p of (base && base.pages) || []) for (const el of p.elements) keep.set(el.id, el);
	lines.forEach((raw, i) => {
		const line = raw.trim();
		if (!line || line.startsWith("#") || line.startsWith("//")) return;
		const toks = tokenize(line);
		const kind = toks[0].toLowerCase();
		if (kind === "page") {
			const id = (toks.find((t) => t.startsWith("#")) || "").slice(1);
			const name = toks.slice(1).find((t) => !t.startsWith("#")) || `Page ${pages.length + 1}`;
			page = { id: SAFE.test(id) && !pages.some((p) => p.id === id) ? id : newId("p"), name, elements: [] };
			pages.push(page);
			return;
		}
		const type = KIND_TYPE[kind];
		if (!type) {
			errors.push({ line: i + 1, why: `"${toks[0]}" isn't something a canvas has` });
			return;
		}
		if (!page) {
			page = { id: newId("p"), name: "Page 1", elements: [] };
			pages.push(page);
		}
		const idTok = toks.find((t) => t.startsWith("#"));
		const id = idTok && SAFE.test(idTok.slice(1)) ? idTok.slice(1) : newId();
		const el = makeElement(type, { id });
		if (type === "shape") el.shape = KIND_SHAPE[kind] || kind;
		for (const t of toks.slice(1)) {
			if (t.startsWith("#")) continue;
			const eq = t.indexOf("=");
			if (eq < 1) {
				errors.push({ line: i + 1, why: `"${t}" needs a value, like ${t}=…` });
				continue;
			}
			const k = t.slice(0, eq);
			if (k === "group" || k === "sub" || k === "locked" || k === "collapsed") {
				el[k] = k === "group" || k === "sub" ? t.slice(eq + 1) : ["1", "true", "yes"].includes(t.slice(eq + 1));
				continue;
			}
			if (!(k in el) || CODE_SKIP.has(k)) {
				errors.push({ line: i + 1, why: `a ${kind} has no "${k}"` });
				continue;
			}
			el[k] = parseValue(k, t.slice(eq + 1), el);
		}
		const old = keep.get(id);
		if (type === "icon" && old && old.type === "icon" && old.icon === el.icon) el.nodes = old.nodes;
		if (isLinear(el)) {
			const b = bounds(el);
			Object.assign(el, b);
		}
		if (type === "shape" && !el.w && !el.h) Object.assign(el, { w: 160, h: 96 });
		const clean = normalizeElement(el);
		if (!clean) errors.push({ line: i + 1, why: "couldn't be read" });
		else if (page.elements.some((e) => e.id === clean.id)) errors.push({ line: i + 1, why: `#${clean.id} is used twice` });
		else page.elements.push(clean);
	});
	if (!pages.length) pages.push(newPage(1));
	return { doc: { v: 1, pages, updatedAt: new Date().toISOString() }, errors };
}
