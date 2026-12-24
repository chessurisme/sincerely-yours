// A canvas from a backup, another device or typed code, made well-formed. Nothing
// else may ride along: only known fields, known values and safe drawings.
import { CANVAS_IMAGE_CHARS } from "../config/images.js";
import { canConnect, COLORS, FONTS, FRAME_GAPS, FRAME_LAYOUTS, isHex, LOOKS, PENS, ROUTES, SHAPES, SIDES, TEXT_ALIGNS, TEXT_SIZES, TEXT_STYLES, TYPES, WEIGHTS } from "./canvas.js";

// Limits, so a canvas from a backup can't grow without end.
const MAX_PAGES = 100;
const MAX_ELEMENTS = 5000;
const MAX_POINTS = 20000; // numbers in one drawing (x and y each count)
const MAX_TEXT = 20000;
const MAX_IMAGE = CANVAS_IMAGE_CHARS; // a picture's data URL, in characters

export const SAFE = /^[\w-]{1,80}$/;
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
