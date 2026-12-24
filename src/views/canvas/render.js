// Drawing a canvas as SVG: each element as markup, the board live on screen
// (only what changed is drawn again), and a whole page or a selection as a
// picture of its own (for a card's face, export, and copy).
import { typeIcon, TYPE_LABEL } from "../../models/card-types.js";
import { bounds, boundsOf } from "../../models/canvas-boxes.js";
import { colorHex, isLinear, PENS, TEXT_SIZES, WEIGHTS } from "../../models/canvas.js";
import { curvePoints, lineMiddle, linePoints, lineTrace } from "../../models/canvas-lines.js";
import { foldInfo, foldSpot } from "../../models/canvas-folding.js";
import { cardType } from "../../models/note.js";

const XML = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => XML[c]);
const r = (n) => Math.round(n * 100) / 100;

export const FONT_STACK = {
	sans: '"Work Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
	serif: '"Libre Baskerville", Baskerville, Georgia, serif',
	mono: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
};

/** A color as hex: which (0 line, 1 light fill, 2 bold fill), in the theme; a color picked by hand too. */
export const paint = colorHex;

// ---- Text --------------------------------------------------------------------------

let measureCtx = null;
const widthCache = new Map();
/** The CSS font weight a text is drawn with: bold, or the font's own. */
export const fontWeight = (font, style) => (style && style.bold ? 700 : font === "serif" ? 400 : 450);

/** How wide a line of text is, in board units. style: the element, for bold and italic. */
export function textWidth(text, font = "sans", size = 20, style = null) {
	const b = style && style.bold ? "b" : "";
	const it = style && style.italic ? "i" : "";
	const key = `${font}|${size}|${b}${it}|${text}`;
	const hit = widthCache.get(key);
	if (hit !== undefined) return hit;
	if (!measureCtx) measureCtx = (typeof document !== "undefined" && document.createElement("canvas").getContext("2d")) || null;
	let w;
	if (measureCtx) {
		measureCtx.font = `${it ? "italic " : ""}${fontWeight(font, style)} ${size}px ${FONT_STACK[font] || FONT_STACK.sans}`;
		w = measureCtx.measureText(text).width;
	} else w = text.length * size * (b ? 0.6 : 0.55);
	if (widthCache.size > 4000) widthCache.clear();
	widthCache.set(key, w);
	return w;
}

export const lineHeight = (size) => Math.round(size * 1.35);

/** Text broken into lines no wider than `max` (newlines kept). style: the element, for bold and italic. */
export function wrapText(text, font, size, max, style = null) {
	const width = (t) => textWidth(t, font, size, style);
	const out = [];
	for (const para of String(text).split("\n")) {
		if (!max || width(para) <= max) {
			out.push(para);
			continue;
		}
		let line = "";
		for (const word of para.split(/(\s+)/)) {
			const next = line + word;
			if (line && width(next.trimEnd()) > max) {
				out.push(line.trimEnd());
				line = word.trimStart();
				// A single word longer than the line: cut it.
				while (width(line) > max && line.length > 1) {
					let cut = line.length - 1;
					while (cut > 1 && width(line.slice(0, cut)) > max) cut--;
					out.push(line.slice(0, cut));
					line = line.slice(cut);
				}
			} else line = next;
		}
		out.push(line);
	}
	return out;
}

/** The size a text element takes for its words: { w, h }. */
export function textBox(el) {
	const size = TEXT_SIZES[el.size] || 20;
	const lines = String(el.text || " ").split("\n");
	const w = Math.min(640, Math.max(24, ...lines.map((l) => textWidth(l || " ", el.font, size, el)))) + 4;
	const wrapped = wrapText(el.text || " ", el.font, size, w, el);
	return { w: Math.ceil(w), h: wrapped.length * lineHeight(size) };
}

// A text's alignment as SVG's text-anchor.
const ANCHOR = { left: "start", center: "middle", right: "end" };

/** The SVG attributes for a text's style (bold, italic, underline, strike), or "". */
function styleAttrs(style) {
	if (!style) return "";
	let out = style.bold ? ' font-weight="700"' : "";
	if (style.italic) out += ' font-style="italic"';
	const lines = [style.underline && "underline", style.strike && "line-through"].filter(Boolean);
	if (lines.length) out += ` text-decoration="${lines.join(" ")}"`;
	return out;
}

function textLines(lines, { x, y, size, font, fill, anchor = "start", style = null }) {
	const lh = lineHeight(size);
	const spans = lines.map((l, i) => `<tspan x="${r(x)}" y="${r(y + lh * i + lh / 2)}">${esc(l) || " "}</tspan>`).join("");
	return `<text font-family="${esc(FONT_STACK[font] || FONT_STACK.sans)}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" dominant-baseline="central"${styleAttrs(style)} style="white-space:pre">${spans}</text>`;
}

// ---- Shapes ------------------------------------------------------------------------

/** A shape's outline in its own box (0,0 to w,h), as path data. */
export function shapePath(shape, w, h) {
	const rx = (a) => r(a);
	switch (shape) {
		case "ellipse":
			return `M${rx(w / 2)} 0A${rx(w / 2)} ${rx(h / 2)} 0 1 1 ${rx(w / 2)} ${rx(h)}A${rx(w / 2)} ${rx(h / 2)} 0 1 1 ${rx(w / 2)} 0Z`;
		case "oval": {
			const k = Math.min(w, h) / 2;
			return `M${rx(k)} 0H${rx(w - k)}A${rx(k)} ${rx(k)} 0 0 1 ${rx(w - k)} ${rx(h)}H${rx(k)}A${rx(k)} ${rx(k)} 0 0 1 ${rx(k)} 0Z`;
		}
		case "kite":
			return `M${rx(w / 2)} 0L${rx(w)} ${rx(h / 2)}L${rx(w / 2)} ${rx(h)}L0 ${rx(h / 2)}Z`;
		case "triangle":
			return `M${rx(w / 2)} 0L${rx(w)} ${rx(h)}L0 ${rx(h)}Z`;
		case "parallelogram": {
			const o = Math.min(w * 0.22, h);
			return `M${rx(o)} 0H${rx(w)}L${rx(w - o)} ${rx(h)}H0Z`;
		}
		case "trapezoid": {
			const o = Math.min(w * 0.2, h);
			return `M${rx(o)} 0H${rx(w - o)}L${rx(w)} ${rx(h)}H0Z`;
		}
		case "hexagon": {
			const o = Math.min(w * 0.25, h * 0.6);
			return `M${rx(o)} 0H${rx(w - o)}L${rx(w)} ${rx(h / 2)}L${rx(w - o)} ${rx(h)}H${rx(o)}L0 ${rx(h / 2)}Z`;
		}
		case "star": {
			const pts = [];
			for (let i = 0; i < 10; i++) {
				const a = -Math.PI / 2 + (i * Math.PI) / 5;
				const k = i % 2 ? 0.4 : 1;
				pts.push(`${rx(w / 2 + Math.cos(a) * (w / 2) * k)} ${rx(h * 0.53 + Math.sin(a) * (h * 0.53) * k)}`);
			}
			return `M${pts.join("L")}Z`;
		}
		case "heart":
			return `M${rx(w / 2)} ${rx(h * 0.28)}C${rx(w * 0.5)} ${rx(h * 0.1)} ${rx(w * 0.22)} 0 ${rx(w * 0.1)} ${rx(h * 0.12)}C${rx(-w * 0.04)} ${rx(h * 0.27)} 0 ${rx(h * 0.5)} ${rx(w * 0.14)} ${rx(h * 0.64)}L${rx(w / 2)} ${rx(h)}L${rx(w * 0.86)} ${rx(h * 0.64)}C${rx(w)} ${rx(h * 0.5)} ${rx(w * 1.04)} ${rx(h * 0.27)} ${rx(w * 0.9)} ${rx(h * 0.12)}C${rx(w * 0.78)} 0 ${rx(w * 0.5)} ${rx(h * 0.1)} ${rx(w / 2)} ${rx(h * 0.28)}Z`;
		case "cylinder": {
			const e = Math.min(h * 0.18, w * 0.3);
			return `M0 ${rx(e)}A${rx(w / 2)} ${rx(e)} 0 0 1 ${rx(w)} ${rx(e)}V${rx(h - e)}A${rx(w / 2)} ${rx(e)} 0 0 1 0 ${rx(h - e)}Z`;
		}
		case "cube": {
			const d = Math.min(w, h) * 0.22;
			return `M0 ${rx(d)}L${rx(d)} 0H${rx(w)}V${rx(h - d)}L${rx(w - d)} ${rx(h)}H0Z`;
		}
		default: {
			const k = Math.min(8, w / 4, h / 4);
			return `M${rx(k)} 0H${rx(w - k)}Q${rx(w)} 0 ${rx(w)} ${rx(k)}V${rx(h - k)}Q${rx(w)} ${rx(h)} ${rx(w - k)} ${rx(h)}H${rx(k)}Q0 ${rx(h)} 0 ${rx(h - k)}V${rx(k)}Q0 0 ${rx(k)} 0Z`;
		}
	}
}

/** The inner lines some shapes have (the top of a cylinder, a cube's edges). */
function shapeDetail(shape, w, h) {
	if (shape === "cylinder") {
		const e = Math.min(h * 0.18, w * 0.3);
		return `M0 ${r(e)}A${r(w / 2)} ${r(e)} 0 0 0 ${r(w)} ${r(e)}`;
	}
	if (shape === "cube") {
		const d = Math.min(w, h) * 0.22;
		return `M0 ${r(d)}H${r(w - d)}V${r(h)}M${r(w - d)} ${r(d)}L${r(w)} 0`;
	}
	return "";
}

const dashOf = (weight, on) => (on ? ` stroke-dasharray="${r(weight * 3 + 2)} ${r(weight * 2.2 + 3)}"` : "");

function shapeMarkup(el, theme) {
	const { w, h } = el;
	const sw = WEIGHTS[el.weight] || 2.5;
	const line = paint(el.stroke, 0, theme);
	const fill = el.fill === "none" ? "none" : paint(el.fill, el.tone === "bold" ? 2 : 1, theme);
	const d = shapePath(el.shape, w, h);
	const detail = shapeDetail(el.shape, w, h);
	let out = "";
	if (el.look === "shadow") out += `<path d="${d}" transform="translate(${r(sw + 3)} ${r(sw + 3)})" fill="${line}" stroke="${line}" stroke-width="${sw}" stroke-linejoin="round"/>`;
	if (el.look === "watercolor") {
		// A wash: the color bleeds a little past a soft, uneven edge.
		const wash = fill === "none" ? paint(el.stroke, 1, theme) : fill;
		out += `<g filter="url(#cv-wash)"><path d="${d}" fill="${wash}" fill-opacity="0.85" stroke="${line}" stroke-opacity="0.55" stroke-width="${r(sw * 1.6)}" stroke-linejoin="round"/></g>`;
		out += `<path d="${d}" fill="none" stroke="${line}" stroke-width="${r(sw * 0.8)}" stroke-opacity="0.8" stroke-linejoin="round" filter="url(#cv-edge)"${dashOf(sw, el.dash)}/>`;
	} else {
		const solidFill = el.look === "shadow" && fill === "none" ? (theme === "dark" ? "#141e1d" : "#ffffff") : fill;
		out += `<path d="${d}" fill="${solidFill}" stroke="${line}" stroke-width="${sw}" stroke-linejoin="round"${dashOf(sw, el.dash)}/>`;
	}
	if (detail) out += `<path d="${detail}" fill="none" stroke="${line}" stroke-width="${sw}" stroke-linejoin="round"${dashOf(sw, el.dash)}/>`;
	if (el.text) {
		const size = TEXT_SIZES[el.size] || 20;
		const lines = wrapText(el.text, el.font, size, Math.max(10, w - 16), el);
		const lh = lineHeight(size);
		const top = el.shape === "cylinder" ? h / 2 + Math.min(h * 0.18, w * 0.3) / 2 : el.shape === "triangle" ? h * 0.62 : h / 2;
		// Lined up as asked: left and right keep the label's own margin inside the shape.
		const al = el.textAlign || "center";
		const x = al === "left" ? 8 : al === "right" ? w - 8 : w / 2;
		out += textLines(lines, { x, y: top - (lines.length * lh) / 2, size, font: el.font, fill: paint(el.textColor, 0, theme), anchor: ANCHOR[al], style: el });
	}
	return out;
}

// ---- Lines and arrows ---------------------------------------------------------------

function headPath(tip, from, sw) {
	const len = 8 + sw * 2.4;
	const a = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
	const spread = 0.5;
	const p1 = [tip[0] - len * Math.cos(a - spread), tip[1] - len * Math.sin(a - spread)];
	const p2 = [tip[0] - len * Math.cos(a + spread), tip[1] - len * Math.sin(a + spread)];
	return `M${r(p1[0])} ${r(p1[1])}L${r(tip[0])} ${r(tip[1])}L${r(p2[0])} ${r(p2[1])}`;
}

/** A line's path data, with where its ends point from (for the heads). */
export function linePath(el, byId) {
	const pts = linePoints(el, byId);
	if (el.route === "arc") {
		const [a, c, b] = pts;
		const curve = curvePoints(a, c, b, 12);
		return { d: `M${r(a[0])} ${r(a[1])}Q${r(c[0])} ${r(c[1])} ${r(b[0])} ${r(b[1])}`, start: [a, curve[1]], end: [b, curve[curve.length - 2]], pts };
	}
	if (el.route === "curve") {
		const [a, c1, c2, b] = pts;
		return { d: `M${r(a[0])} ${r(a[1])}C${r(c1[0])} ${r(c1[1])} ${r(c2[0])} ${r(c2[1])} ${r(b[0])} ${r(b[1])}`, start: [a, c1], end: [b, c2], pts };
	}
	const d = el.route === "elbow" ? roundedPath(pts, 12) : `M${pts.map((p) => `${r(p[0])} ${r(p[1])}`).join("L")}`;
	return { d, start: [pts[0], pts[1]], end: [pts[pts.length - 1], pts[pts.length - 2]], pts };
}

/** A run of straight legs with its corners rounded (an elbow line). */
export function roundedPath(pts, radius) {
	let d = `M${r(pts[0][0])} ${r(pts[0][1])}`;
	for (let i = 1; i < pts.length - 1; i++) {
		const [px, py] = pts[i - 1];
		const [cx, cy] = pts[i];
		const [nx, ny] = pts[i + 1];
		const l1 = Math.hypot(cx - px, cy - py);
		const l2 = Math.hypot(nx - cx, ny - cy);
		const k = Math.min(radius, l1 / 2, l2 / 2);
		if (!k) {
			d += `L${r(cx)} ${r(cy)}`;
			continue;
		}
		const a = [cx - ((cx - px) / l1) * k, cy - ((cy - py) / l1) * k];
		const b = [cx + ((nx - cx) / l2) * k, cy + ((ny - cy) / l2) * k];
		d += `L${r(a[0])} ${r(a[1])}Q${r(cx)} ${r(cy)} ${r(b[0])} ${r(b[1])}`;
	}
	const last = pts[pts.length - 1];
	return `${d}L${r(last[0])} ${r(last[1])}`;
}

function lineMarkup(el, byId, theme, bare) {
	const sw = WEIGHTS[el.weight] || 2.5;
	const color = paint(el.stroke, 0, theme);
	const { d, start, end } = linePath(el, byId);
	let out = `<path d="${d}" fill="none" stroke="transparent" stroke-width="${r(sw + 14)}" stroke-linecap="round" class="cv-hitline"/>`;
	out += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dashOf(sw, el.dash)}/>`;
	const head = (pair) => `<path d="${headPath(pair[0], pair[1], sw)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
	if (el.startHead) out += head(start);
	if (el.endHead) out += head(end);
	// On the live board the label is drawn in a layer of its own (createBoard), above everything.
	if (el.label && !bare) out += labelMarkup(el, byId, theme);
	return out;
}

export const LABEL_SIZE = 13;
/** A line's label: its words on a patch of the page's color, on its middle. */
function labelMarkup(el, byId, theme) {
	const [mx, my] = lineMiddle(el, byId);
	const lines = String(el.label).split("\n").slice(0, 4);
	const lh = lineHeight(LABEL_SIZE);
	const w = Math.max(...lines.map((l) => textWidth(l, "sans", LABEL_SIZE))) + 12;
	const h = lines.length * lh + 4;
	return `<rect class="cv-label-bg" x="${r(mx - w / 2)}" y="${r(my - h / 2)}" width="${r(w)}" height="${r(h)}" rx="5" fill="${theme === "dark" ? "#0d1413" : "#ffffff"}"/>${textLines(lines, { x: mx, y: my - (lines.length * lh) / 2, size: LABEL_SIZE, font: "sans", fill: paint(el.stroke, 0, theme), anchor: "middle" })}`;
}

// ---- Folding ------------------------------------------------------------------------

/**
 * The round button on a thing that can be folded: how many things it hides
 * when it is shut, a minus when it is open. `z` keeps it one size on the
 * live board however far in the board is zoomed.
 */
export function foldMark(el, side, { shut, count = 0, z = 1, theme = "light" }) {
	const [x, y] = foldSpot(el, side, 18 / z);
	const teal = paint("teal", shut ? 0 : 1, theme);
	const edge = paint("teal", 0, theme);
	const ink = shut ? (theme === "dark" ? "#0d1413" : "#ffffff") : edge;
	const label = shut ? `Open: ${count} folded away` : "Fold away what this leads to";
	const inner = shut
		? `<text y="0.5" font-family="${esc(FONT_STACK.sans)}" font-size="${count > 99 ? 8 : 11}" font-weight="700" fill="${ink}" text-anchor="middle" dominant-baseline="central">${count > 99 ? "99+" : count || "+"}</text>`
		: `<path d="M-4.5 0H4.5" stroke="${ink}" stroke-width="2" stroke-linecap="round"/>`;
	return `<g class="cv-fold${shut ? " is-shut" : ""}" data-fold="${esc(el.id)}" transform="translate(${r(x)} ${r(y)}) scale(${r(1 / z)})"><title>${label}</title><circle r="10" fill="${teal}" stroke="${edge}" stroke-width="1.5"/>${inner}</g>`;
}

/** The fold buttons for a set of elements: the shut ones, or every one that can fold (`all`). */
export function foldMarks(els, fold, { all = false, theme = "light", z = 1 } = {}) {
	let out = "";
	for (const el of els) {
		const side = fold.sides.get(el.id);
		if (!side || fold.hidden.has(el.id)) continue;
		const shut = !!el.collapsed;
		if (shut || all) out += foldMark(el, side, { shut, count: fold.count.get(el.id) || 0, z, theme });
	}
	return out;
}

// ---- Drawings -----------------------------------------------------------------------

/** A drawing's points as a smooth path (curves through the midpoints). */
export function strokePath(pts) {
	if (pts.length < 2) return "";
	if (pts.length <= 4) return `M${r(pts[0])} ${r(pts[1])}L${r(pts[pts.length - 2] + 0.01)} ${r(pts[pts.length - 1])}`;
	let d = `M${r(pts[0])} ${r(pts[1])}`;
	for (let i = 2; i < pts.length - 2; i += 2) {
		const mx = (pts[i] + pts[i + 2]) / 2;
		const my = (pts[i + 1] + pts[i + 3]) / 2;
		d += `Q${r(pts[i])} ${r(pts[i + 1])} ${r(mx)} ${r(my)}`;
	}
	d += `L${r(pts[pts.length - 2])} ${r(pts[pts.length - 1])}`;
	return d;
}

function drawMarkup(el, theme) {
	return `<path d="${strokePath(el.points)}" fill="none" stroke="${paint(el.stroke, 0, theme)}" stroke-width="${PENS[el.pen] || 4}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

// ---- Icons, frames, comments, cards, pictures ------------------------------------

/** An icon's drawing ([tag, attrs] pairs) as markup. */
export function nodesMarkup(nodes) {
	return nodes.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(" ")}/>`).join("");
}

function iconMarkup(el, theme) {
	const color = paint(el.color, 0, theme);
	const s = `scale(${r(el.w / 24)} ${r(el.h / 24)})`;
	const paintAttrs = el.filled ? `fill="${color}" stroke="none"` : `fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
	const inner = el.nodes.length ? nodesMarkup(el.nodes) : '<rect x="3" y="3" width="18" height="18" rx="3" stroke-dasharray="3 3"/>';
	return `<rect width="${r(el.w)}" height="${r(el.h)}" fill="transparent"/><g transform="${s}" ${paintAttrs}>${inner}</g>`;
}

function frameMarkup(el, theme) {
	const bg = theme === "dark" ? "#141e1d" : "#ffffff";
	const edge = theme === "dark" ? "#33423f" : "#c9d5d2";
	return `<rect width="${r(el.w)}" height="${r(el.h)}" rx="6" fill="${bg}" fill-opacity="0.72" stroke="${edge}" stroke-width="1.5"/><text x="2" y="-9" font-family="${esc(FONT_STACK.sans)}" font-size="13" font-weight="500" fill="${theme === "dark" ? "#8c9c98" : "#5f6d69"}">${esc(el.name || "Frame")}</text>`;
}

/** A comment is a numbered pin, like a pin on a picture in the reader; its words open on a tap. */
function commentMarkup(el, theme, live, num) {
	const fill = paint("orange", 0, theme);
	const c = 13;
	let out = `<circle cx="${c}" cy="${c}" r="12" fill="${fill}" stroke="#fff" stroke-width="2.5"/><text x="${c}" y="${c}" font-family="${esc(FONT_STACK.sans)}" font-size="12" font-weight="700" fill="#fff" text-anchor="middle" dominant-baseline="central">${num || ""}</text>`;
	if (!live && el.text) {
		const lines = wrapText(el.text, "sans", 13, 220).slice(0, 8);
		const w = Math.max(...lines.map((l) => textWidth(l, "sans", 13))) + 20;
		const h = lines.length * lineHeight(13) + 14;
		out += `<rect x="32" y="-2" width="${r(w)}" height="${r(h)}" rx="8" fill="${theme === "dark" ? "#1b2928" : "#fff7f0"}" stroke="${fill}" stroke-width="1"/>`;
		out += textLines(lines, { x: 42, y: 5, size: 13, font: "sans", fill: theme === "dark" ? "#e2ebe9" : "#17211f" });
	}
	return out;
}

/** A box, on a canvas made before boxes became Indexes: drawn as a box, with its name and how many cards are in it. */
function boxMarkup(el, boxes, theme) {
	const b = boxes && boxes.get(el.boxId);
	const dark = theme === "dark";
	const front = dark ? "#1b2928" : "#e2ecea";
	const lid = dark ? "#243231" : "#d3e0dd";
	const edge = dark ? "#33423f" : "#b8c7c4";
	const ink = dark ? "#e2ebe9" : "#17211f";
	const gray = dark ? "#8c9c98" : "#5f6d69";
	const lh = Math.min(28, el.h * 0.22);
	let out = `<rect y="${r(lh * 0.6)}" width="${r(el.w)}" height="${r(el.h - lh * 0.6)}" rx="10" fill="${front}" stroke="${edge}" stroke-width="1.5"/>`;
	out += `<rect x="-4" width="${r(el.w + 8)}" height="${r(lh)}" rx="7" fill="${lid}" stroke="${edge}" stroke-width="1.5"/>`;
	out += `<rect x="${r(el.w / 2 - 18)}" y="${r(lh + 12)}" width="36" height="6" rx="3" fill="${edge}"/>`;
	const name = b ? b.name : "This box is gone";
	const lines = wrapText(name, "sans", 15, el.w - 24).slice(0, Math.max(1, Math.floor((el.h - lh - 60) / lineHeight(15))));
	out += textLines(lines, { x: el.w / 2, y: lh + 28, size: 15, font: "sans", fill: b ? ink : gray, anchor: "middle" });
	if (b) {
		const n = (b.cards || []).length;
		out += textLines([`${n} card${n === 1 ? "" : "s"}`], { x: el.w / 2, y: el.h - 28, size: 12, font: "sans", fill: gray, anchor: "middle" });
	}
	return out;
}

const safeSrc = (s) => (typeof s === "string" && /^(?:https:\/\/|data:image\/)/i.test(s) ? s : "");

function cardMarkup(el, notes, theme) {
	const n = notes && notes.get(el.noteId);
	const dark = theme === "dark";
	const bg = dark ? "#141e1d" : "#fbfdfc";
	const edge = dark ? "#2a3a38" : "#d9e3e1";
	const ink = dark ? "#e2ebe9" : "#17211f";
	const gray = dark ? "#8c9c98" : "#5f6d69";
	let out = `<rect width="${r(el.w)}" height="${r(el.h)}" rx="10" fill="${bg}" stroke="${edge}" stroke-width="1.5"/>`;
	if (!n) return out + textLines(["This card is gone"], { x: 14, y: el.h / 2 - 9, size: 13, font: "sans", fill: gray });
	const type = cardType(n) || "note";
	const pic = safeSrc(n.article && n.article.image);
	let top = 12;
	if (pic && el.h >= 120) {
		const ph = Math.round(el.h * 0.5);
		out += `<clipPath id="cv-clip-${esc(el.id)}"><rect width="${r(el.w)}" height="${ph}" rx="10"/></clipPath><image href="${esc(pic)}" width="${r(el.w)}" height="${ph}" preserveAspectRatio="xMidYMid slice" clip-path="url(#cv-clip-${esc(el.id)})"/>`;
		top = ph + 10;
	}
	const title = n.title || (n.article && n.article.title) || (n.body || "").replace(/[#>*_`[\]()!-]/g, " ").replace(/\s+/g, " ").trim() || TYPE_LABEL[type] || "Card";
	const room = Math.max(1, Math.floor((el.h - top - 30) / lineHeight(14)));
	const lines = wrapText(title, "sans", 14, el.w - 24).slice(0, room);
	out += textLines(lines, { x: 12, y: top, size: 14, font: "sans", fill: ink });
	out += `<svg x="12" y="${r(el.h - 24)}" width="14" height="14" viewBox="0 0 24 24" color="${gray}">${typeIcon(type, "")}</svg>`;
	out += textLines([TYPE_LABEL[type] || "Card"], { x: 31, y: el.h - 26, size: 12, font: "sans", fill: gray });
	return out;
}

function imageMarkup(el) {
	if (!el.src) return `<rect width="${r(el.w)}" height="${r(el.h)}" fill="#e2ecea"/>`;
	const clip = `cv-image-${esc(el.id)}`;
	// Cropped, it shows the part chosen (fx, fy) at the zoom chosen; with no size of its own, the middle.
	const k = el.iw && el.ih ? Math.max(el.w / el.iw, el.h / el.ih) * (el.zoom || 1) : 0;
	const box = k ? `x="${r((el.w - el.iw * k) * (el.fx ?? 0.5))}" y="${r((el.h - el.ih * k) * (el.fy ?? 0.5))}" width="${r(el.iw * k)}" height="${r(el.ih * k)}" preserveAspectRatio="none"` : `width="${r(el.w)}" height="${r(el.h)}" preserveAspectRatio="xMidYMid slice"`;
	return `<clipPath id="${clip}"><rect width="${r(el.w)}" height="${r(el.h)}" rx="${r(Math.min(12, el.w / 2, el.h / 2))}"/></clipPath><image href="${esc(el.src)}" ${box} clip-path="url(#${clip})"/>`;
}

function textMarkup(el, theme) {
	const size = TEXT_SIZES[el.size] || 20;
	const lines = wrapText(el.text || "", el.font, size, el.w, el);
	const al = el.textAlign || "left";
	const x = al === "center" ? el.w / 2 : al === "right" ? el.w : 0;
	return `<rect width="${r(el.w)}" height="${r(el.h)}" fill="transparent"/>${textLines(lines, { x, y: 0, size, font: el.font, fill: paint(el.textColor, 0, theme), anchor: ANCHOR[al], style: el })}`;
}

/**
 * One element's markup. Boxed elements are drawn in their own box (0,0 at
 * their corner; the caller moves them there), lines and arrows on the board.
 * ctx: { theme, byId (elements by id, for lines held to them), notes (cards by id),
 * boxes (boxes by id), pinNum (a comment's number), live }
 */
export function elementMarkup(el, ctx) {
	const theme = ctx.theme || "light";
	switch (el.type) {
		case "shape":
			return shapeMarkup(el, theme);
		case "line":
		case "arrow":
			return lineMarkup(el, ctx.byId, theme, ctx.live);
		case "draw":
			return drawMarkup(el, theme);
		case "text":
			return textMarkup(el, theme);
		case "icon":
			return iconMarkup(el, theme);
		case "frame":
			return frameMarkup(el, theme);
		case "comment":
			return commentMarkup(el, theme, ctx.live, ctx.pinNum ? ctx.pinNum(el.id) : "");
		case "box":
			return (ctx.realHolder && ctx.realHolder(el, "box", el.boxId, ctx)) || boxMarkup(el, ctx.boxes, theme);
		case "card":
			// On the live board (and the reader's preview), the card in its own design (views/canvas/real.js).
			return (ctx.realHolder && ctx.realHolder(el, "card", el.noteId, ctx)) || cardMarkup(el, ctx.notes, theme);
		case "image":
			return imageMarkup(el);
		default:
			return "";
	}
}

const moveOf = (el) => (isLinear(el) ? "" : `translate(${r(el.x)} ${r(el.y)})`);

/** The filters the watercolor look uses, for any SVG that draws elements. */
export function canvasDefs() {
	return `<filter id="cv-wash" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="3" seed="7"/><feDisplacementMap in="SourceGraphic" scale="9"/><feGaussianBlur stdDeviation="0.7"/></filter><filter id="cv-edge" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="2" seed="3"/><feDisplacementMap in="SourceGraphic" scale="3.5"/></filter>`;
}

/**
 * A set of elements as a standalone SVG picture, fitted with a margin.
 * Returns { svg, w, h, x, y } (x, y: the board point at its top left corner)
 * or null when there's nothing to draw. `folds: "all"` puts a fold button on
 * everything that can fold, not only on what is folded shut.
 */
export function picture(els, { theme = "light", byId, notes, boxes, pad = 24, background = true, maxSize = 0, real = null, folds = "shut" } = {}) {
	// What is folded away isn't in the picture; what hides it wears its button.
	const fold = foldInfo(byId ? [...byId.values()] : els);
	if (fold.hidden.size) els = els.filter((el) => !fold.hidden.has(el.id));
	const marks = foldMarks(els, fold, { all: folds === "all", theme });
	const marked = marks ? els.filter((el) => fold.sides.has(el.id) && (el.collapsed || folds === "all")).map((el) => { const [x, y] = foldSpot(el, fold.sides.get(el.id)); return { x: x - 11, y: y - 11, w: 22, h: 22 }; }) : [];
	// Lines are measured where they're drawn, following what they hold to;
	// a frame's name sits above it, and a comment's words beside it.
	const box = boundsOf([
		...els.map((el) => {
			if (isLinear(el)) return lineBox(el, byId);
			if (el.type === "frame") return { x: el.x, y: el.y - 24, w: el.w, h: el.h + 24 };
			if (el.type === "comment" && el.text) return { x: el.x, y: el.y, w: el.w + 270, h: Math.max(el.h, 8 * lineHeight(13) + 14) };
			return bounds(el);
		}),
		...marked,
	]);
	if (!box) return null;
	const w = Math.ceil(box.w + pad * 2);
	const h = Math.ceil(box.h + pad * 2);
	const scale = maxSize && Math.max(w, h) > maxSize ? maxSize / Math.max(w, h) : 1;
	const pins = els.filter((e) => e.type === "comment").map((e) => e.id);
	// `real`: { realHolder } to draw cards and boxes in their own design (filled in later with fillReal).
	const ctx = { theme, byId, notes, boxes, live: false, pinNum: (id) => pins.indexOf(id) + 1, ...(real || {}) };
	const bg = background ? `<rect x="${r(box.x - pad)}" y="${r(box.y - pad)}" width="${w}" height="${h}" fill="${theme === "dark" ? "#0d1413" : "#ffffff"}"/>` : "";
	const body = els.map((el) => `<g${moveOf(el) ? ` transform="${moveOf(el)}"` : ""}>${elementMarkup(el, ctx)}</g>`).join("");
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${r(w * scale)}" height="${r(h * scale)}" viewBox="${r(box.x - pad)} ${r(box.y - pad)} ${w} ${h}"><defs>${canvasDefs()}</defs>${bg}${body}${marks}</svg>`;
	return { svg, w: w * scale, h: h * scale, x: box.x - pad, y: box.y - pad };
}

/** A line's box as drawn. */
export function lineBox(el, byId) {
	const pts = lineTrace(el, byId);
	const xs = pts.map((p) => p[0]);
	const ys = pts.map((p) => p[1]);
	let x = Math.min(...xs);
	let y = Math.min(...ys);
	let x2 = Math.max(...xs);
	let y2 = Math.max(...ys);
	if (el.label) {
		// Its label can reach past the line itself.
		const [mx, my] = lineMiddle(el, byId);
		const w = Math.max(...String(el.label).split("\n").map((l) => textWidth(l, "sans", LABEL_SIZE))) / 2 + 6;
		x = Math.min(x, mx - w);
		x2 = Math.max(x2, mx + w);
		y = Math.min(y, my - 12);
		y2 = Math.max(y2, my + 12);
	}
	return { x, y, w: x2 - x, h: y2 - y };
}

// ---- The live board ------------------------------------------------------------------

/**
 * Keeps an SVG group in step with a page's elements, one <g> per element.
 * draw(elements, dirty): dirty is null to draw everything, or a Map of
 * id -> "move" (only its place changed) | "full".
 */
export function createBoard(layer) {
	const nodes = new Map();
	let order = "";
	const ns = "http://www.w3.org/2000/svg";
	// Line labels sit in a group over all the elements, so a line or shape drawn
	// later never covers one: it shows for as long as its line does.
	const labels = document.createElementNS(ns, "g");
	labels.style.pointerEvents = "none";
	const marks = new Map();
	function dropMark(id) {
		marks.get(id)?.remove();
		marks.delete(id);
	}
	function paintMark(el, ctx) {
		if (!isLinear(el) || !el.label) return dropMark(el.id);
		let m = marks.get(el.id);
		if (!m) {
			m = document.createElementNS(ns, "g");
			m.dataset.mark = el.id;
			marks.set(el.id, m);
			labels.append(m);
		}
		m.innerHTML = labelMarkup(el, ctx.byId, ctx.theme || "light");
	}
	function paintNode(g, el, ctx) {
		const t = moveOf(el);
		if (t) g.setAttribute("transform", t);
		else g.removeAttribute("transform");
		g.innerHTML = elementMarkup(el, ctx);
		paintMark(el, ctx);
		if (ctx.fillReal && (el.type === "card" || el.type === "box")) ctx.fillReal(g, ctx);
	}
	return {
		draw(elements, dirty, ctx) {
			const byId = ctx.byId;
			if (!dirty) {
				for (const g of nodes.values()) g.remove();
				nodes.clear();
				for (const id of [...marks.keys()]) dropMark(id);
				const frag = document.createDocumentFragment();
				for (const el of elements) {
					const g = document.createElementNS(ns, "g");
					g.dataset.el = el.id;
					g.dataset.type = el.type;
					paintNode(g, el, ctx);
					nodes.set(el.id, g);
					frag.append(g);
				}
				layer.append(frag, labels);
				order = elements.map((e) => e.id).join(" ");
				return;
			}
			for (const [id, kind] of dirty) {
				const el = byId.get(id);
				const g = nodes.get(id);
				if (!el) {
					if (g) g.remove();
					nodes.delete(id);
					dropMark(id);
					continue;
				}
				if (!g) {
					const ng = document.createElementNS(ns, "g");
					ng.dataset.el = el.id;
					ng.dataset.type = el.type;
					paintNode(ng, el, ctx);
					nodes.set(id, ng);
					layer.append(ng);
					continue;
				}
				if (kind === "move" && !isLinear(el)) g.setAttribute("transform", moveOf(el));
				else paintNode(g, el, ctx);
			}
			const now = elements.map((e) => e.id).join(" ");
			if (now !== order) {
				order = now;
				for (const el of elements) {
					const g = nodes.get(el.id);
					if (g) layer.append(g);
				}
			}
			if (layer.lastChild !== labels) layer.append(labels);
		},
		/** The <g> an element is drawn in. */
		node: (id) => nodes.get(id),
		/** The <g> a line's label is drawn in (above everything), and drawing it again. */
		mark: (id) => marks.get(id),
		paintMark,
	};
}
