// The canvas as code. One line per element: what it is, its #id, then key=value
// pairs. Anything left out takes the usual value: docs/wiki/data-formats.md.
import { bounds } from "./canvas-boxes.js";
import { normalizeElement, SAFE } from "./canvas-check.js";
import { isLinear, makeElement, newId, newPage, SHAPES, SIDES } from "./canvas.js";

const CODE_SKIP = new Set(["id", "type", "shape", "nodes", "holds", "kids"]);
const CODE_ORDER = ["group", "sub", "locked", "collapsed", "x", "y", "w", "h", "x1", "y1", "x2", "y2", "from", "to", "route", "label", "bend", "split", "runsFrom", "runs", "startHead", "endHead", "fill", "tone", "stroke", "look", "weight", "dash", "pen", "color", "icon", "filled", "name", "layout", "gap", "fullH", "noteId", "boxId", "appearance", "text", "textColor", "size", "font", "textAlign", "bold", "italic", "underline", "strike", "createdAt", "points", "iw", "ih", "fx", "fy", "zoom", "src"];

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
