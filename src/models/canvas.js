// What a canvas is made of: its kinds of things, their colors and styles, and how a
// new one starts. No DOM here. Elements are drawn in the order of `elements`, last
// on top. Every kind of element and its fields: docs/wiki/data-formats.md.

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
