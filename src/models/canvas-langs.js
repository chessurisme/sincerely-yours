// A page of the Canvas in other people's languages: Mermaid (flowcharts and
// mind maps), D2 and JSON Canvas. No DOM here, so the app, the tests and the
// API all read and write them the same way.
//
// Out: the page's things that these languages can say (shapes, texts, cards,
// boxes, frames, and the lines held between them) become a small graph, and
// the graph becomes text. Drawings, pictures, icons and comments have no word
// there and are left out.
//
// In: text becomes a graph, and the graph is laid over the page as it is
// (readCode). A thing whose name is already on the page keeps its place, size
// and look; a new one is put down by a layout (Mermaid and D2 say nothing of
// where things are), near what it is joined to. What the languages can't say
// stays as it was; what they can say and no longer do is taken away.

import { bounds, COLORS, contains, fitLine, GRID, isLinear, makeElement, newId, normalizeElement, PALETTE } from "./canvas.js";

export const LANGS = [
	["sy", "Canvas code"],
	["mermaid", "Mermaid"],
	["d2", "D2"],
	["jsoncanvas", "JSON Canvas"],
];

const SAFE = /^[\w-]{1,80}$/;
const NODE_TYPES = new Set(["shape", "text", "card", "box"]);
const MAX_NODES = 2000;
const round = (v) => Math.round(v / GRID) * GRID;
const up = (v) => Math.ceil(v / GRID) * GRID;
const clone = (o) => JSON.parse(JSON.stringify(o));
const centre = (b) => [b.x + b.w / 2, b.y + b.h / 2];

// ---- Colors -------------------------------------------------------------------------

function rgbOf(raw) {
	const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(raw || "").trim());
	if (!m) return null;
	const h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
	return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** The canvas color nearest a hex one: { color, tone }, or null when it isn't a hex color. */
export function nearestColor(raw) {
	const rgb = rgbOf(raw);
	if (!rgb) return null;
	let best = null;
	for (const color of COLORS) {
		PALETTE.light[color].forEach((hex, i) => {
			const c = rgbOf(hex);
			const d = (c[0] - rgb[0]) ** 2 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2;
			if (!best || d < best.d) best = { d, color, tone: i === 1 ? "light" : "bold" };
		});
	}
	return { color: best.color, tone: best.tone };
}

/** A shape's fill as a hex color, or undefined when it has none. */
const fillHex = (el) => (el && el.type === "shape" && el.fill !== "none" ? PALETTE.light[el.fill][el.tone === "bold" ? 2 : 1] : undefined);

// ---- A page as a graph -------------------------------------------------------------

function wordsOf(el, notes, boxes) {
	if (el.type === "card") {
		const n = notes && notes.get(el.noteId);
		return (n && (n.title || (n.article && n.article.title))) || "Card";
	}
	if (el.type === "box") {
		const b = boxes && boxes.get(el.boxId);
		return (b && b.name) || "Box";
	}
	return el.text || "";
}

/**
 * The part of a page these languages can say:
 * { dir, mind, nodes: [{ id, text, shape, parent, el }], groups: [{ id, name,
 * parent, el }], edges: [{ id, from, to, label, startHead, endHead, dash, thick, el }] }
 */
export function pageGraph(elements, { notes, boxes } = {}) {
	const nodes = [];
	const groups = [];
	const ids = new Set();
	for (const el of elements) {
		if (NODE_TYPES.has(el.type)) {
			nodes.push({ id: el.id, text: wordsOf(el, notes, boxes), shape: el.type === "shape" ? el.shape : el.type === "text" ? "text" : "rectangle", el });
			ids.add(el.id);
		} else if (el.type === "frame") {
			groups.push({ id: el.id, name: el.name || "Frame", el });
			ids.add(el.id);
		}
	}
	// A thing belongs to the smallest frame it sits wholly inside.
	const holder = (el) => {
		let best = null;
		for (const g of groups) {
			if (g.el === el || g.el.w * g.el.h <= el.w * el.h || !contains(bounds(g.el), bounds(el))) continue;
			if (!best || g.el.w * g.el.h < best.el.w * best.el.h) best = g;
		}
		return best ? best.id : "";
	};
	for (const n of nodes) n.parent = holder(n.el);
	for (const g of groups) g.parent = holder(g.el);
	const byId = new Map(elements.map((e) => [e.id, e]));
	const edges = [];
	let across = 0;
	let down = 0;
	for (const el of elements) {
		if (!isLinear(el) || !el.from || !el.to || el.from.id === el.to.id || !ids.has(el.from.id) || !ids.has(el.to.id)) continue;
		edges.push({ id: el.id, from: el.from.id, to: el.to.id, label: el.label || "", startHead: !!el.startHead, endHead: !!el.endHead, dash: !!el.dash, thick: el.weight === "l" || el.weight === "xl", el });
		const a = centre(bounds(byId.get(el.from.id)));
		const b = centre(bounds(byId.get(el.to.id)));
		across += Math.abs(b[0] - a[0]);
		down += Math.abs(b[1] - a[1]);
	}
	return { dir: across > down ? "LR" : "TD", mind: isTree(nodes, groups, edges), nodes, groups, edges };
}

/** A mind map: bare lines only, one root, every other thing reached from it by one way. */
function isTree(nodes, groups, edges) {
	if (!edges.length || groups.length || nodes.length !== edges.length + 1 || edges.some((e) => e.startHead || e.endHead)) return false;
	const kids = new Map();
	const into = new Set();
	for (const e of edges) {
		if (into.has(e.to)) return false;
		into.add(e.to);
		if (!kids.has(e.from)) kids.set(e.from, []);
		kids.get(e.from).push(e.to);
	}
	const roots = nodes.filter((n) => !into.has(n.id));
	if (roots.length !== 1) return false;
	let seen = 0;
	const stack = [roots[0].id];
	while (stack.length) {
		seen++;
		stack.push(...(kids.get(stack.pop()) || []));
	}
	return seen === nodes.length;
}

/** Children in the order they sit on the page: down, then across. */
const byPlace = (a, b) => a.el.y - b.el.y || a.el.x - b.el.x;

// ---- Mermaid, out ------------------------------------------------------------------

const M_RESERVED = /^(?:end|graph|flowchart|subgraph|style|class|classDef|click|direction|linkStyle|default|mindmap)$/i;
/** A name Mermaid won't mistake for one of its own words. */
const mName = (id) => (M_RESERVED.test(id) ? `${id}_` : id);
const mUnname = (id) => (id.endsWith("_") && M_RESERVED.test(id.slice(0, -1)) ? id.slice(0, -1) : id);
const mQuote = (s) => `"${String(s).replace(/"/g, "#quot;").replace(/\n/g, "<br/>")}"`;
const mUnquote = (s) =>
	String(s)
		.trim()
		.replace(/^"([\s\S]*)"$/, "$1")
		.replace(/^`([\s\S]*)`$/, "$1")
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/#quot;/g, '"');

const M_WRAP = { rectangle: ["[", "]"], oval: ["([", "])"], ellipse: ["((", "))"], kite: ["{", "}"], hexagon: ["{{", "}}"], parallelogram: ["[/", "/]"], trapezoid: ["[/", "\\]"], cylinder: ["[(", ")]"] };
const MIND_WRAP = { rectangle: ["[", "]"], oval: ["(", ")"], ellipse: ["((", "))"], hexagon: ["{{", "}}"] };
/** How a shape is written: its opening and closing marks (what a shape "is" in Mermaid). */
const mWrap = (shape, mind) => (mind ? MIND_WRAP : M_WRAP)[shape] || ["[", "]"];

function toMermaid(g) {
	if (g.mind) {
		const kids = new Map();
		const into = new Set(g.edges.map((e) => e.to));
		const byId = new Map(g.nodes.map((n) => [n.id, n]));
		for (const e of g.edges) {
			if (!kids.has(e.from)) kids.set(e.from, []);
			kids.get(e.from).push(byId.get(e.to));
		}
		const lines = ["mindmap"];
		const walk = (n, depth) => {
			const [a, b] = mWrap(n.shape, true);
			lines.push(`${"  ".repeat(depth)}${mName(n.id)}${a}${mQuote(n.text || " ")}${b}`);
			for (const k of (kids.get(n.id) || []).sort(byPlace)) walk(k, depth + 1);
		};
		walk(
			g.nodes.find((n) => !into.has(n.id)),
			1,
		);
		return lines.join("\n") + "\n";
	}
	const lines = [`flowchart ${g.dir}`];
	const styles = [];
	const inside = (parent, depth) => {
		const pad = "    ".repeat(depth);
		for (const gr of g.groups.filter((x) => x.parent === parent)) {
			lines.push(`${pad}subgraph ${mName(gr.id)}[${mQuote(gr.name)}]`);
			inside(gr.id, depth + 1);
			lines.push(`${pad}end`);
		}
		for (const n of g.nodes.filter((x) => x.parent === parent)) {
			const [a, b] = mWrap(n.shape);
			lines.push(`${pad}${mName(n.id)}${a}${mQuote(n.text || " ")}${b}`);
			const fill = fillHex(n.el);
			if (n.shape === "text") styles.push(`    style ${mName(n.id)} fill:none,stroke:none`);
			else if (fill) styles.push(`    style ${mName(n.id)} fill:${fill},stroke:${PALETTE.light[n.el.stroke][0]}`);
		}
	};
	inside("", 1);
	for (const e of g.edges) {
		// Mermaid's arrows point one way: an arrow with a head only at its start is written turned round.
		const turned = e.startHead && !e.endHead;
		const [a, b] = turned ? [e.to, e.from] : [e.from, e.to];
		const head = e.endHead || turned;
		const op = `${e.startHead && e.endHead ? "<" : ""}${e.dash ? (head ? "-.->" : "-.-") : e.thick ? (head ? "==>" : "===") : head ? "-->" : "---"}`;
		lines.push(`    ${mName(a)} ${op}${e.label ? `|${mQuote(e.label)}|` : ""} ${mName(b)}`);
	}
	return [...lines, ...styles].join("\n") + "\n";
}

// ---- Mermaid, in -------------------------------------------------------------------

const newGraph = () => ({ dir: "TD", mind: false, placed: false, colors: false, nodes: [], groups: [], edges: [], errors: [] });

const M_ID = /^[\wÀ-￿]+(?:-(?![-.>])[\wÀ-￿]+)*/;
// Opening mark, closing mark (null: a slanted one, either way), shape.
const M_OPEN = [
	["(((", ")))", "ellipse"],
	["((", "))", "ellipse"],
	["([", "])", "oval"],
	["[[", "]]", "rectangle"],
	["[(", ")]", "cylinder"],
	["[/", null, "parallelogram"],
	["[\\", null, "parallelogram"],
	["{{", "}}", "hexagon"],
	["[", "]", "rectangle"],
	["(", ")", "rectangle"],
	["{", "}", "kite"],
	[">", "]", "rectangle"],
];

/** A node at s[i]: { id, text, shape, kind, next }, or null. */
function readNode(s, i) {
	const m = M_ID.exec(s.slice(i));
	if (!m) return null;
	const out = { id: mUnname(m[0]), next: i + m[0].length };
	const rest = s.slice(out.next);
	for (const [open, close, shape] of M_OPEN) {
		if (!rest.startsWith(open)) continue;
		let j = open.length;
		while (rest[j] === " ") j++;
		let text;
		let end;
		const closers = close ? [close] : ["/]", "\\]"];
		if (rest[j] === '"') {
			const q = rest.indexOf('"', j + 1);
			if (q < 0) return null;
			text = rest.slice(j + 1, q);
			end = q + 1;
			while (rest[end] === " ") end++;
		} else {
			const at = closers.map((c) => rest.indexOf(c, j)).filter((k) => k >= 0);
			if (!at.length) return null;
			end = Math.min(...at);
			text = rest.slice(j, end);
		}
		const shut = closers.find((c) => rest.startsWith(c, end));
		if (!shut) return null;
		out.text = mUnquote(text);
		// A slanted box is a parallelogram when both ends lean the same way.
		out.shape = close ? shape : (open === "[/") === (shut === "/]") ? "parallelogram" : "trapezoid";
		out.kind = mWrap(out.shape)[0] === open && mWrap(out.shape)[1] === shut ? open : `${open}!`;
		out.next += end + shut.length;
		break;
	}
	const cls = /^:::[\w-]+/.exec(s.slice(out.next));
	if (cls) out.next += cls[0].length;
	return out;
}

const M_TEXT1 = /^(<)?(--|==)\s+(?![-=>\s])("[^"]*"|.+?)\s+(-{2,}|={2,})(>|[xo](?=\s))?/;
const M_TEXT2 = /^(<)?-\.\s*(?![.\s-])("[^"]*"|.+?)\s*\.+-(>|[xo](?=\s))?/;
const M_LINK = /^(<|[xo](?=[-=]))?(-\.+-|-{2,}|={2,})(>|[xo](?=\s))?(?:\s*\|\s*("[^"]*"|[^|]*?)\s*\|)?/;

/** A link at s[i]: { startHead, endHead, dash, thick, label, next }, or null. */
function readLink(s, i) {
	const rest = s.slice(i);
	let m = M_TEXT1.exec(rest);
	if (m) return { startHead: !!m[1], endHead: !!m[5], dash: false, thick: m[2] === "==", label: mUnquote(m[3]), next: i + m[0].length };
	m = M_TEXT2.exec(rest);
	if (m) return { startHead: !!m[1], endHead: !!m[3], dash: true, thick: false, label: mUnquote(m[2]), next: i + m[0].length };
	m = M_LINK.exec(rest);
	if (m) return { startHead: !!m[1], endHead: !!m[3], dash: m[2].includes("."), thick: m[2].includes("="), label: m[4] === undefined ? "" : mUnquote(m[4]), next: i + m[0].length };
	return null;
}

function fromMermaid(text) {
	const g = newGraph();
	const lines = String(text || "").split(/\r?\n/);
	const head = lines.findIndex((l) => l.trim() && !l.trim().startsWith("%%"));
	const first = head < 0 ? "" : lines[head].trim();
	if (/^mindmap\b/i.test(first)) return mermaidMind(g, lines, head);
	const hm = /^(?:flowchart|graph)(?:\s+(TD|TB|BT|LR|RL))?\s*;?$/i.exec(first);
	if (!hm) {
		g.errors.push({ line: head + 1 || 1, why: 'Mermaid starts with "flowchart TD" (or LR), or "mindmap"' });
		return g;
	}
	g.dir = (hm[1] || "TD").toUpperCase().replace("TB", "TD");
	g.colors = true;
	const nodes = new Map();
	const open = []; // the subgraphs being written
	let auto = 0;
	const node = (ref) => {
		let n = nodes.get(ref.id);
		if (!n) {
			n = { id: ref.id, parent: open.length ? open[open.length - 1] : "" };
			nodes.set(ref.id, n);
			g.nodes.push(n);
		}
		if (ref.text !== undefined) Object.assign(n, { text: ref.text, shape: ref.shape, kind: ref.kind });
		return n;
	};
	lines.forEach((raw, i) => {
		if (i <= head) return;
		const line = raw.replace(/%%.*$/, "").trim().replace(/;$/, "").trim();
		if (!line) return;
		const fail = (why) => g.errors.push({ line: i + 1, why });
		const word = line.split(/\s+/)[0];
		if (word === "end") {
			if (!open.pop()) fail('this "end" closes nothing');
			return;
		}
		if (word === "subgraph") {
			const rest = line.slice(8).trim();
			const m = /^([\w-]+)\s*\[\s*(?:"([^"]*)"|([^\]]*?))\s*\]$/.exec(rest);
			const id = m ? mUnname(m[1]) : /^[\w-]+$/.test(rest) ? rest : `sub${++auto}`;
			g.groups.push({ id, name: m ? mUnquote(m[2] ?? m[3]) : mUnquote(rest) || "Frame", parent: open.length ? open[open.length - 1] : "" });
			open.push(id);
			return;
		}
		if (word === "style") {
			const m = /^style\s+([\wÀ-￿-]+)\s+(.*)$/.exec(line);
			if (!m) return fail("a style needs a name and its colors");
			const n = node({ id: mUnname(m[1]) });
			const fill = /(?:^|,)\s*fill\s*:\s*([^,;]+)/.exec(m[2]);
			const stroke = /(?:^|,)\s*stroke\s*:\s*([^,;]+)/.exec(m[2]);
			n.fill = fill ? fill[1].trim().toLowerCase() : undefined;
			// No fill and no border: only its words show, a text.
			if (fill && stroke && /^(?:none|transparent)$/.test(n.fill) && /^(?:none|transparent)$/i.test(stroke[1].trim())) n.plain = true;
			if (n.fill && !rgbOf(n.fill)) n.fill = undefined;
			return;
		}
		// What only matters to Mermaid's own drawing.
		if (["classDef", "class", "linkStyle", "click", "direction", "accTitle", "accDescr"].includes(word)) return;
		// The whole line is read first: one that can't be read to its end draws nothing.
		let at = 0;
		let before = null;
		const refs = [];
		const links = [];
		for (;;) {
			const group = [];
			for (;;) {
				while (line[at] === " ") at++;
				const ref = readNode(line, at);
				if (!ref) return fail(`couldn't read "${line.slice(at, at + 24)}"`);
				refs.push(ref);
				group.push(ref.id);
				at = ref.next;
				while (line[at] === " ") at++;
				if (line[at] !== "&") break;
				at++;
			}
			if (before) for (const a of before.group) for (const b of group) links.push({ from: a, to: b, label: before.link.label, startHead: before.link.startHead, endHead: before.link.endHead, dash: before.link.dash, thick: before.link.thick });
			if (at >= line.length) break;
			const link = readLink(line, at);
			if (!link) return fail(`couldn't read "${line.slice(at, at + 24)}"`);
			before = { group, link };
			at = link.next;
		}
		refs.forEach(node);
		g.edges.push(...links);
	});
	// A name that is a subgraph's is the frame, not a thing of its own.
	const frames = new Set(g.groups.map((x) => x.id));
	g.nodes = g.nodes.filter((n) => !frames.has(n.id));
	for (const n of g.nodes) if (n.plain) Object.assign(n, { shape: "text", fill: undefined });
	return g;
}

const MIND_SHAPE = /^([\wÀ-￿-]*)(\(\(|\{\{|\)\)|\[|\(|\))\s*([\s\S]*?)\s*(\)\)|\}\}|\(\(|\]|\)|\()$/;
const MIND_PAIR = { "((": ["))", "ellipse"], "{{": ["}}", "hexagon"], "[": ["]", "rectangle"], "(": [")", "oval"], "))": ["((", "rectangle"], ")": ["(", "rectangle"] };

function mermaidMind(g, lines, head) {
	g.mind = true;
	g.dir = "LR";
	const stack = []; // [{ indent, id }]
	const used = new Set();
	let auto = 0;
	lines.forEach((raw, i) => {
		if (i <= head) return;
		const line = raw.replace(/%%.*$/, "");
		const text = line.trim();
		if (!text || text.startsWith("::")) return;
		const indent = line.match(/^\s*/)[0].replace(/\t/g, "    ").length;
		const m = MIND_SHAPE.exec(text);
		const pair = m && MIND_PAIR[m[2]];
		const shaped = pair && pair[0] === m[4];
		let id = shaped && m[1] ? mUnname(m[1]) : "";
		if (!id || used.has(id)) {
			do id = `m${++auto}`;
			while (used.has(id));
		}
		used.add(id);
		const shape = shaped ? pair[1] : "oval";
		g.nodes.push({ id, text: mUnquote(shaped ? m[3] : text), shape, kind: shaped && MIND_WRAP[shape] && MIND_WRAP[shape][0] === m[2] ? m[2] : `${shaped ? m[2] : ""}!`, parent: "" });
		while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
		if (stack.length) g.edges.push({ from: stack[stack.length - 1].id, to: id, label: "", startHead: false, endHead: false });
		else if (g.nodes.length > 1) g.errors.push({ line: i + 1, why: "a mind map has one root: indent this under it" });
		stack.push({ indent, id });
	});
	return g;
}

// ---- D2, out -----------------------------------------------------------------------

const D2_SHAPE = { ellipse: "oval", oval: "oval", kite: "diamond", hexagon: "hexagon", parallelogram: "parallelogram", cylinder: "cylinder", text: "text" };
const D2_IN = { rectangle: "rectangle", square: "rectangle", circle: "ellipse", oval: "ellipse", diamond: "kite", hexagon: "hexagon", parallelogram: "parallelogram", cylinder: "cylinder", stored_data: "cylinder", queue: "cylinder", text: "text" };
/** A shape's D2 name ("" for the usual rectangle). */
const d2Shape = (el, shape) => (shape === "ellipse" && el && Math.abs(el.w - el.h) < 1 ? "circle" : D2_SHAPE[shape] || "");
const dQuote = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
const dKey = (id) => (/^[A-Za-z0-9_]+$/.test(id) ? id : dQuote(id));

function toD2(g) {
	const lines = [`direction: ${g.dir === "LR" ? "right" : "down"}`];
	const paths = new Map();
	const inside = (parent, path, depth) => {
		const pad = "  ".repeat(depth);
		for (const n of g.nodes.filter((x) => x.parent === parent)) {
			paths.set(n.id, [...path, dKey(n.id)].join("."));
			const attrs = [];
			const shape = d2Shape(n.el, n.shape);
			const fill = fillHex(n.el);
			if (shape) attrs.push(`shape: ${shape}`);
			if (fill) attrs.push(`style.fill: "${fill}"`);
			if (n.el.dash) attrs.push("style.stroke-dash: 3");
			lines.push(`${pad}${dKey(n.id)}: ${dQuote(n.text || " ")}${attrs.length ? ` { ${attrs.join("; ")} }` : ""}`);
		}
		for (const gr of g.groups.filter((x) => x.parent === parent)) {
			paths.set(gr.id, [...path, dKey(gr.id)].join("."));
			lines.push(`${pad}${dKey(gr.id)}: ${dQuote(gr.name)} {`);
			inside(gr.id, [...path, dKey(gr.id)], depth + 1);
			lines.push(`${pad}}`);
		}
	};
	inside("", [], 0);
	for (const e of g.edges) {
		const op = e.startHead && e.endHead ? "<->" : e.endHead ? "->" : e.startHead ? "<-" : "--";
		const attrs = [];
		if (e.dash) attrs.push("style.stroke-dash: 3");
		if (e.thick) attrs.push("style.stroke-width: 4");
		lines.push(`${paths.get(e.from)} ${op} ${paths.get(e.to)}${e.label ? `: ${dQuote(e.label)}` : ""}${attrs.length ? `${e.label ? "" : ":"} { ${attrs.join("; ")} }` : ""}`);
	}
	return lines.join("\n") + "\n";
}

// ---- D2, in ------------------------------------------------------------------------

// Words D2 keeps for itself: after one of these, a key says how a thing looks.
const D2_ATTR = new Set(["shape", "label", "style", "direction", "icon", "near", "width", "height", "link", "tooltip", "class", "classes", "vars", "constraint", "grid-rows", "grid-columns", "grid-gap", "vertical-gap", "horizontal-gap", "source-arrowhead", "target-arrowhead", "top", "left"]);

/** Splits at a mark that isn't inside quotes: the parts, trimmed. */
function splitOut(s, re) {
	const out = [];
	let buf = "";
	let q = "";
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (q) {
			buf += c;
			if (c === "\\") buf += s[++i] ?? "";
			else if (c === q) q = "";
			continue;
		}
		if (c === '"' || c === "'") {
			q = c;
			buf += c;
			continue;
		}
		const m = re.exec(s.slice(i));
		if (m) {
			out.push(buf.trim(), m[0]);
			buf = "";
			i += m[0].length - 1;
		} else buf += c;
	}
	out.push(buf.trim());
	return out;
}

const dUnquote = (s) => {
	const t = String(s).trim();
	if (/^"[\s\S]*"$/.test(t)) return t.slice(1, -1).replace(/\\(.)/g, (_, c) => (c === "n" ? "\n" : c));
	if (/^'[\s\S]*'$/.test(t)) return t.slice(1, -1);
	return t;
};

function fromD2(text) {
	const g = newGraph();
	g.colors = true;
	const src = String(text || "");
	const items = new Map(); // "a.b" -> { key, name, parent, text, shape, kind, fill, kids }
	let i = 0;
	let line = 1;

	const ensure = (path) => {
		for (let k = 1; k <= path.length; k++) {
			const key = path.slice(0, k).join(".");
			if (items.has(key)) continue;
			const parent = path.slice(0, k - 1).join(".");
			items.set(key, { key, name: path[k - 1], parent, kids: 0 });
			if (parent) items.get(parent).kids++;
		}
		return items.get(path.join("."));
	};
	/** A name as written at a place: its path from the top ("_" steps back out). */
	const resolve = (ref, at) => {
		const path = [...at];
		for (const k of splitOut(ref, /^\./)
			.filter((_, n) => n % 2 === 0)
			.map(dUnquote)) {
			if (k === "_") path.pop();
			else if (k) path.push(k);
		}
		return path;
	};
	const setAttr = (path, attr, value, edges) => {
		const v = dUnquote(value);
		if (edges) {
			for (const e of edges) {
				if (attr === "label") e.label = v;
				if (attr === "style.stroke-dash") e.dash = Number(v) > 0;
				if (attr === "style.stroke-width") e.thick = Number(v) > 2;
			}
			return;
		}
		if (!path.length) {
			if (attr === "direction") g.dir = { right: "LR", left: "RL", up: "BT", down: "TD" }[v] || g.dir;
			return;
		}
		const it = ensure(path);
		if (attr === "label") it.text = v;
		if (attr === "shape") {
			it.shape = D2_IN[v] || "rectangle";
			it.kind = v;
		}
		if (attr === "style.fill") it.fill = rgbOf(v) ? v.toLowerCase() : undefined;
	};

	const statement = (st, ctx, at, opens) => {
		const colon = splitOut(st, /^:/);
		const lhs = colon[0];
		const rhs = colon.length > 1 ? colon.slice(2).join("") : undefined;
		if (!lhs) return opens ? block({ ...ctx }) : undefined;
		const parts = splitOut(lhs, /^(?:<->|->|<-|--)/);
		if (parts.length > 1) {
			if (lhs.startsWith("(")) return opens ? block({ path: ctx.path, edges: [], prefix: "" }) : undefined;
			const made = [];
			for (let k = 0; k + 2 < parts.length; k += 2) {
				const [a, op, b] = [parts[k], parts[k + 1], parts[k + 2]];
				if (!a || !b) {
					g.errors.push({ line: at, why: "a line needs a name at both ends" });
					return opens ? block({ path: ctx.path, edges: [], prefix: "" }) : undefined;
				}
				const e = { from: ensure(resolve(a, ctx.path)).key, to: ensure(resolve(b, ctx.path)).key, label: rhs === undefined ? "" : dUnquote(rhs), startHead: op === "<->" || op === "<-", endHead: op === "<->" || op === "->", dash: false, thick: false };
				g.edges.push(e);
				made.push(e);
			}
			if (opens) block({ path: ctx.path, edges: made, prefix: "" });
			return;
		}
		const keys = splitOut(lhs, /^\./)
			.filter((_, n) => n % 2 === 0)
			.map(dUnquote);
		const cut = ctx.prefix || ctx.edges ? 0 : keys.findIndex((k) => D2_ATTR.has(k));
		if (cut >= 0) {
			const owner = [...ctx.path, ...keys.slice(0, cut)];
			const attr = [ctx.prefix, ...keys.slice(cut)].filter(Boolean).join(".");
			if (opens) block({ path: owner, edges: ctx.edges, prefix: attr });
			else if (rhs !== undefined) setAttr(owner, attr, rhs, ctx.edges);
			return;
		}
		const path = resolve(lhs, ctx.path);
		if (!path.length) return opens ? block({ ...ctx }) : undefined;
		const it = ensure(path);
		if (rhs !== undefined && rhs.trim()) it.text = dUnquote(rhs);
		if (opens) block({ path, edges: null, prefix: "" });
	};

	function block(ctx) {
		while (i < src.length) {
			let buf = "";
			let q = "";
			let term = "";
			const at = line;
			while (i < src.length) {
				const c = src[i];
				if (q) {
					buf += c;
					if (c === "\\") buf += src[++i] ?? "";
					else if (c === q) q = "";
					if (c === "\n") line++;
					i++;
					continue;
				}
				if (c === '"' || c === "'") {
					q = c;
					buf += c;
					i++;
					continue;
				}
				if (c === "#") {
					while (i < src.length && src[i] !== "\n") i++;
					continue;
				}
				if (c === "\n" || c === ";" || c === "{" || c === "}") {
					if (c === "\n") line++;
					term = c;
					i++;
					break;
				}
				buf += c;
				i++;
			}
			const st = buf.trim();
			if (term === "{") statement(st, ctx, at, true);
			else if (st) statement(st, ctx, at, false);
			if (term === "}") return;
		}
	}
	block({ path: [], edges: null, prefix: "" });

	// Names for the page: the last word of a path where it is free, else the whole path.
	const ids = new Map();
	const taken = new Set();
	for (const it of items.values()) {
		const whole = it.key.replace(/[^\w-]/g, "-");
		let id = SAFE.test(it.name) && !taken.has(it.name) ? it.name : SAFE.test(whole) && !taken.has(whole) ? whole : newId();
		taken.add(id);
		ids.set(it.key, id);
	}
	for (const it of items.values()) {
		const parent = it.parent ? ids.get(it.parent) : "";
		if (it.kids) g.groups.push({ id: ids.get(it.key), name: it.text ?? it.name, parent });
		else g.nodes.push({ id: ids.get(it.key), text: it.text ?? it.name, shape: it.shape || "rectangle", kind: it.kind || "", fill: it.fill, parent });
	}
	for (const e of g.edges) Object.assign(e, { from: ids.get(e.from), to: ids.get(e.to) });
	return g;
}

// ---- JSON Canvas -------------------------------------------------------------------
// https://jsoncanvas.org: nodes (text, file, link, group) with a place and a
// size, and edges between their sides.

const J_SIDE = { t: "top", r: "right", b: "bottom", l: "left" };
const J_SIDE_IN = { top: "t", right: "r", bottom: "b", left: "l" };
const J_PRESET = { red: "1", orange: "2", yellow: "3", green: "4", teal: "5", violet: "6" };
const J_PRESET_IN = Object.fromEntries(Object.entries(J_PRESET).map(([k, v]) => [v, k]));
const jColor = (name) => J_PRESET[name] || PALETTE.light[name][0];
const jColorIn = (raw) => (J_PRESET_IN[raw] ? { color: J_PRESET_IN[raw], tone: "light" } : nearestColor(raw));

function toJsonCanvas(g, { notes } = {}) {
	const box = (el) => ({ x: Math.round(el.x), y: Math.round(el.y), width: Math.round(el.w), height: Math.round(el.h) });
	const nodes = [];
	for (const gr of g.groups) nodes.push({ id: gr.id, type: "group", ...box(gr.el), label: gr.name });
	for (const n of g.nodes) {
		const note = n.el.type === "card" && notes && notes.get(n.el.noteId);
		const url = note && note.article && /^https?:\/\//i.test(note.article.url || "") ? note.article.url : "";
		const out = url ? { id: n.id, type: "link", ...box(n.el), url } : { id: n.id, type: "text", ...box(n.el), text: n.text };
		if (n.el.type === "shape" && n.el.fill !== "none") out.color = jColor(n.el.fill);
		if (n.el.collapsed) out.collapsed = true;
		nodes.push(out);
	}
	const edges = g.edges.map((e) => {
		const out = { id: e.id, fromNode: e.from, fromSide: J_SIDE[e.el.from.side], toNode: e.to, toSide: J_SIDE[e.el.to.side] };
		if (e.startHead) out.fromEnd = "arrow";
		if (!e.endHead) out.toEnd = "none";
		if (e.el.stroke !== "ink") out.color = jColor(e.el.stroke);
		if (e.label) out.label = e.label;
		return out;
	});
	return JSON.stringify({ nodes, edges }, null, "\t") + "\n";
}

function fromJsonCanvas(text) {
	const g = newGraph();
	Object.assign(g, { placed: true, colors: true, folds: true, edgeIds: true });
	let doc;
	try {
		doc = JSON.parse(text);
	} catch (e) {
		g.errors.push({ line: 1, why: `this isn't JSON yet (${String(e.message).slice(0, 80)})` });
		g.broken = true;
		return g;
	}
	if (!doc || typeof doc !== "object" || !Array.isArray(doc.nodes)) {
		g.errors.push({ line: 1, why: 'a JSON Canvas has a "nodes" list' });
		g.broken = true;
		return g;
	}
	const num = (v, d) => (Number.isFinite(v) ? v : d);
	const seen = new Set();
	doc.nodes.forEach((n, i) => {
		if (!n || typeof n !== "object" || typeof n.id !== "string" || seen.has(n.id)) return g.errors.push({ line: 1, why: `node ${i + 1} needs an id of its own` });
		seen.add(n.id);
		const at = { x: num(n.x, 0), y: num(n.y, 0), w: Math.max(8, num(n.width, 160)), h: Math.max(8, num(n.height, 64)) };
		if (n.type === "group") return g.groups.push({ id: n.id, name: typeof n.label === "string" ? n.label : "Frame", box: at, parent: "" });
		const words = n.type === "link" ? n.url : n.type === "file" ? String(n.file || "").split("/").pop() : n.text;
		g.nodes.push({ id: n.id, text: typeof words === "string" ? words : "", shape: "rectangle", fill: typeof n.color === "string" ? n.color.toLowerCase() : undefined, collapsed: n.collapsed === true, box: at, parent: "" });
	});
	(Array.isArray(doc.edges) ? doc.edges : []).forEach((e, i) => {
		if (!e || typeof e !== "object" || !seen.has(e.fromNode) || !seen.has(e.toNode)) return g.errors.push({ line: 1, why: `edge ${i + 1} joins a node that isn't there` });
		const c = typeof e.color === "string" ? jColorIn(e.color.toLowerCase()) : null;
		g.edges.push({ id: typeof e.id === "string" ? e.id : "", from: e.fromNode, to: e.toNode, fromSide: J_SIDE_IN[e.fromSide], toSide: J_SIDE_IN[e.toSide], label: typeof e.label === "string" ? e.label : "", startHead: e.fromEnd === "arrow", endHead: e.toEnd !== "none", stroke: c ? c.color : "ink" });
	});
	return g;
}

// ---- Where new things go -----------------------------------------------------------

/** The size a new thing takes for its words. */
function sizeOf(n, measure, mind) {
	const lines = String(n.text ?? n.id).split("\n");
	const widest = Math.max(...lines.map(measure));
	if (n.shape === "text") return { w: Math.ceil(Math.max(24, widest) + 4), h: lines.length * 27 };
	let w = up(Math.min(256, Math.max(mind ? 96 : 128, widest + 40)));
	const rows = lines.reduce((k, l) => k + Math.max(1, Math.ceil(measure(l) / (w - 24))), 0);
	let h = up(Math.max(mind ? 48 : 64, rows * 27 + 24));
	if (n.shape === "kite") [w, h] = [up(w * 1.3), up(Math.max(96, h * 1.5))];
	else if (n.shape === "ellipse") [w, h] = n.kind === "circle" ? [Math.max(w, h), Math.max(w, h)] : [up(w * 1.2), up(h * 1.3)];
	else if (n.shape === "cylinder") h += 32;
	else if (["hexagon", "parallelogram", "trapezoid"].includes(n.shape)) w += 32;
	return { w, h };
}

/** Which way each line runs for the layout: [from, to], only between things. */
function flows(g) {
	const ids = new Set(g.nodes.map((n) => n.id));
	return g.edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to).map((e) => (e.startHead && !e.endHead ? [e.to, e.from] : [e.from, e.to]));
}

/**
 * A flowchart's layout, in ranks: a thing sits one rank past the furthest
 * thing that leads to it (a line that loops back is left out of the count),
 * and each rank is ordered and placed under what leads into it.
 */
function layered(g, size) {
	const ids = g.nodes.map((n) => n.id);
	const out = new Map(ids.map((id) => [id, []]));
	const into = new Map(ids.map((id) => [id, []]));
	const edges = flows(g);
	for (const [a, b] of edges) out.get(a).push(b);
	// Lines that loop back, found by walking from the things nothing leads to.
	const state = new Map();
	const back = new Set();
	const done = [];
	const hasIn = new Set(edges.map((e) => e[1]));
	for (const root of [...ids.filter((id) => !hasIn.has(id)), ...ids]) {
		if (state.get(root)) continue;
		state.set(root, 1);
		const stack = [[root, 0]];
		while (stack.length) {
			const top = stack[stack.length - 1];
			const kids = out.get(top[0]);
			if (top[1] < kids.length) {
				const b = kids[top[1]++];
				if (state.get(b) === 1) back.add(`${top[0]} ${b}`);
				else if (!state.get(b)) {
					state.set(b, 1);
					stack.push([b, 0]);
				}
			} else {
				state.set(top[0], 2);
				done.push(top[0]);
				stack.pop();
			}
		}
	}
	const rank = new Map(ids.map((id) => [id, 0]));
	for (const a of done.reverse()) {
		for (const b of out.get(a)) {
			if (back.has(`${a} ${b}`)) continue;
			into.get(b).push(a);
			rank.set(b, Math.max(rank.get(b), rank.get(a) + 1));
		}
	}
	// A thing nothing leads to waits beside what it leads to, not up at the top.
	for (const id of ids) {
		const next = out.get(id).filter((b) => !back.has(`${id} ${b}`));
		if (!into.get(id).length && next.length) rank.set(id, Math.max(0, Math.min(...next.map((b) => rank.get(b))) - 1));
	}
	const rows = [];
	for (const id of ids) (rows[rank.get(id)] ||= []).push(id);
	for (let r = 0; r < rows.length; r++) rows[r] ||= [];
	const parent = new Map(g.nodes.map((n) => [n.id, n.parent || ""]));
	const order = new Map();
	rows.forEach((row, r) => {
		const was = new Map(row.map((id, k) => [id, k]));
		const want = (id) => {
			const from = into.get(id).filter((p) => order.has(p));
			return from.length && r ? from.reduce((k, p) => k + order.get(p), 0) / from.length : was.get(id);
		};
		row.sort((a, b) => want(a) - want(b) || was.get(a) - was.get(b));
		// Things of one frame stay side by side.
		const first = new Map();
		row.forEach((id, k) => first.has(parent.get(id)) || first.set(parent.get(id), k));
		const at = new Map(row.map((id, k) => [id, k]));
		row.sort((a, b) => first.get(parent.get(a)) - first.get(parent.get(b)) || at.get(a) - at.get(b));
		row.forEach((id, k) => order.set(id, k));
	});
	const flat = g.dir === "LR" || g.dir === "RL";
	const across = (id) => (flat ? size.get(id).h : size.get(id).w); // along a rank
	const deep = (id) => (flat ? size.get(id).w : size.get(id).h); // from rank to rank
	const gap = flat ? 32 : 48;
	const step = (flat ? 96 : 72) + (g.edges.some((e) => e.label) ? 24 : 0);
	const mid = new Map(); // the middle of each thing along its rank
	const settle = (row, wish) => {
		let cursor = -Infinity;
		for (const id of row) {
			const c = Math.max(wish(id) - across(id) / 2, cursor);
			mid.set(id, c + across(id) / 2);
			cursor = c + across(id) + gap;
		}
	};
	const mean = (list, fallback) => (list.length ? list.reduce((k, id) => k + mid.get(id), 0) / list.length : fallback);
	let run = 0;
	rows.forEach((row) =>
		settle(row, (id) => {
			const here = run + across(id) / 2;
			run += across(id) + gap;
			return mean(into.get(id), here);
		}),
	);
	// Then from the foot up: what leads to several things sits over their middle.
	for (let r = rows.length - 2; r >= 0; r--)
		settle(rows[r], (id) =>
			mean(
				out.get(id).filter((b) => !back.has(`${id} ${b}`) && rank.get(b) > r),
				mid.get(id),
			),
		);
	const pos = new Map();
	let far = 0;
	rows.forEach((row) => {
		if (!row.length) return;
		const thick = Math.max(...row.map(deep));
		for (const id of row) {
			const a = mid.get(id) - across(id) / 2;
			const d = far + (thick - deep(id)) / 2;
			let [x, y] = flat ? [d, a] : [a, d];
			if (g.dir === "RL") x = -x - size.get(id).w;
			if (g.dir === "BT") y = -y - size.get(id).h;
			pos.set(id, { x: round(x), y: round(y) });
		}
		far += thick + step;
	});
	return pos;
}

/** A mind map's layout: the root at the left, each branch's children stacked to its right. */
function tree(g, size) {
	const kids = new Map();
	const hasIn = new Set();
	for (const [a, b] of flows(g)) {
		if (hasIn.has(b)) continue;
		hasIn.add(b);
		if (!kids.has(a)) kids.set(a, []);
		kids.get(a).push(b);
	}
	const gap = 16;
	const tall = new Map();
	const wide = [];
	const seen = new Set();
	const measure = (id, d) => {
		seen.add(id);
		wide[d] = Math.max(wide[d] || 0, size.get(id).w);
		const below = (kids.get(id) || []).filter((k) => !seen.has(k));
		kids.set(id, below);
		const sum = below.reduce((k, c) => k + measure(c, d + 1), 0) + gap * Math.max(0, below.length - 1);
		tall.set(id, Math.max(size.get(id).h, sum));
		return tall.get(id);
	};
	const pos = new Map();
	const colX = (d) => wide.slice(0, d).reduce((k, w) => k + w + 96, 0);
	const place = (id, d, top) => {
		const below = kids.get(id);
		pos.set(id, { x: round(colX(d)), y: round(top + (tall.get(id) - size.get(id).h) / 2) });
		const sum = below.reduce((k, c) => k + tall.get(c), 0) + gap * Math.max(0, below.length - 1);
		let y = top + (tall.get(id) - sum) / 2;
		for (const c of below) {
			place(c, d + 1, y);
			y += tall.get(c) + gap;
		}
	};
	let top = 0;
	for (const n of g.nodes) {
		if (hasIn.has(n.id) || seen.has(n.id)) continue;
		measure(n.id, 0);
		place(n.id, 0, top);
		top += tall.get(n.id) + 48;
	}
	return pos;
}

/** The sides a new line holds to, from where its two ends sit. */
function sidesFor(a, b, g) {
	const [ax, ay] = centre(a);
	const [bx, by] = centre(b);
	if (g.mind) return bx >= ax ? ["r", "l"] : ["l", "r"];
	if (g.placed) {
		if (Math.abs(bx - ax) >= Math.abs(by - ay)) return bx >= ax ? ["r", "l"] : ["l", "r"];
		return by >= ay ? ["b", "t"] : ["t", "b"];
	}
	if (g.dir === "LR" || g.dir === "RL") {
		const on = g.dir === "LR" ? b.x >= a.x + a.w : b.x + b.w <= a.x;
		const off = g.dir === "LR" ? b.x + b.w <= a.x : b.x >= a.x + a.w;
		if (on) return g.dir === "LR" ? ["r", "l"] : ["l", "r"];
		// A line that loops back goes round by the foot.
		if (off) return ["b", "b"];
		return by >= ay ? ["b", "t"] : ["t", "b"];
	}
	const on = g.dir === "BT" ? b.y + b.h <= a.y : b.y >= a.y + a.h;
	const off = g.dir === "BT" ? b.y >= a.y + a.h : b.y + b.h <= a.y;
	if (on) return g.dir === "BT" ? ["t", "b"] : ["b", "t"];
	if (off) return ["r", "r"];
	return bx >= ax ? ["r", "l"] : ["l", "r"];
}

// ---- A graph laid over the page -----------------------------------------------------

const BRANCH = ["blue", "green", "yellow", "pink", "orange", "teal"];

/** In a mind map, each thing's branch off the root (-1 for the root), for its color. */
function branches(g) {
	const out = new Map();
	const kids = new Map();
	const hasIn = new Set();
	for (const [a, b] of flows(g)) {
		hasIn.add(b);
		if (!kids.has(a)) kids.set(a, []);
		kids.get(a).push(b);
	}
	for (const root of g.nodes.filter((n) => !hasIn.has(n.id))) {
		out.set(root.id, -1);
		(kids.get(root.id) || []).forEach((k, i) => {
			const stack = [k];
			while (stack.length) {
				const id = stack.pop();
				if (out.has(id)) continue;
				out.set(id, i);
				stack.push(...(kids.get(id) || []));
			}
		});
	}
	return out;
}

function build(old, g, lang, { measure = (s) => String(s).length * 11 } = {}) {
	const prev = new Map(old.map((e) => [e.id, e]));
	const sayable = (e) => !!e && (NODE_TYPES.has(e.type) || e.type === "frame");
	const wasEdge = (e) => isLinear(e) && e.from && e.to && e.from.id !== e.to.id && sayable(prev.get(e.from.id)) && sayable(prev.get(e.to.id));
	g.nodes = g.nodes.slice(0, MAX_NODES);
	// The page's name for each name in the code: its own where it fits, else a new one.
	const ids = new Map();
	const taken = new Set();
	const name = (id, isGroup) => {
		const p = prev.get(id);
		const fits = SAFE.test(id) && !taken.has(id) && (!p || (isGroup ? p.type === "frame" : NODE_TYPES.has(p.type)));
		const out = fits ? id : newId();
		taken.add(out);
		ids.set(id, out);
		return out;
	};
	for (const gr of g.groups) gr.eid = name(gr.id, true);
	for (const n of g.nodes) n.eid = name(n.id, false);
	const was = (x) => prev.get(x.eid);

	const size = new Map(g.nodes.map((n) => [n.id, n.box ? { w: n.box.w, h: n.box.h } : was(n) ? { w: was(n).w, h: was(n).h } : sizeOf(n, measure, g.mind)]));
	let pos;
	if (g.placed) pos = new Map(g.nodes.map((n) => [n.id, { x: n.box.x, y: n.box.y }]));
	else {
		const fresh = g.mind ? tree(g, size) : layered(g, size);
		const kept = g.nodes.filter(was);
		if (!kept.length) pos = fresh;
		else {
			// What was here stays put; a new thing goes where the layout has it
			// from something it is joined to that is already placed.
			pos = new Map(kept.map((n) => [n.id, { x: was(n).x, y: was(n).y }]));
			const near = new Map();
			for (const [a, b] of flows(g)) {
				if (!near.has(a)) near.set(a, []);
				if (!near.has(b)) near.set(b, []);
				near.get(a).push(b);
				near.get(b).push(a);
			}
			const queue = kept.map((n) => n.id);
			while (queue.length) {
				const a = queue.shift();
				for (const b of near.get(a) || []) {
					if (pos.has(b)) continue;
					pos.set(b, { x: round(pos.get(a).x + fresh.get(b).x - fresh.get(a).x), y: round(pos.get(a).y + fresh.get(b).y - fresh.get(a).y) });
					queue.push(b);
				}
			}
			// Joined to nothing here: under what there is.
			const rest = g.nodes.filter((n) => !pos.has(n.id));
			if (rest.length) {
				const left = Math.min(...kept.map((n) => was(n).x));
				const foot = Math.max(...kept.map((n) => was(n).y + was(n).h));
				const fx = Math.min(...rest.map((n) => fresh.get(n.id).x));
				const fy = Math.min(...rest.map((n) => fresh.get(n.id).y));
				for (const n of rest) pos.set(n.id, { x: round(left + fresh.get(n.id).x - fx), y: round(foot + 64 + fresh.get(n.id).y - fy) });
			}
		}
	}

	const made = new Map(); // the page's name -> its element
	const fresh = { frames: [], things: [], lines: [] };
	const branch = g.mind ? branches(g) : null;
	for (const n of g.nodes) {
		const p = was(n);
		const box = { ...pos.get(n.id), ...size.get(n.id) };
		let el;
		if (p) {
			el = clone(p);
			if (g.placed) Object.assign(el, box);
			if ((el.type === "shape" || el.type === "text") && n.text !== undefined) el.text = n.text;
			if (el.type === "shape") {
				// Only what the code changed: a shape these languages have no word for stays as it is.
				if (n.kind !== undefined && n.shape !== "text" && n.kind !== lang.kind(p, g)) el.shape = n.shape;
				// A color is taken when the code gives a new one; saying none leaves it be.
				if (g.colors && n.fill && n.fill !== lang.fill(p)) {
					const c = lang.color(n.fill);
					if (c) Object.assign(el, { fill: c.color, tone: c.tone });
				}
			}
		} else if (n.shape === "text") el = makeElement("text", { id: n.eid, text: n.text ?? n.id, ...box });
		else {
			el = makeElement("shape", { id: n.eid, shape: n.shape || "rectangle", text: n.text ?? n.id, ...box });
			const c = n.fill && lang.color(n.fill);
			if (c) Object.assign(el, { fill: c.color, tone: c.tone, stroke: c.color });
			else if (branch) {
				// A mind map's branches each take a color; the root stands out.
				const k = branch.get(n.id) ?? -1;
				const color = k < 0 ? "violet" : BRANCH[k % BRANCH.length];
				Object.assign(el, { fill: color, stroke: color, weight: k < 0 ? "l" : "m" });
			}
			fresh.things.push(el);
		}
		if (g.folds) {
			if (n.collapsed) el.collapsed = true;
			else delete el.collapsed;
		}
		made.set(n.eid, el);
	}
	// Frames, the innermost first, so an outer one can go round an inner one.
	const depth = (gr) => {
		let d = 0;
		for (let p = gr; p && p.parent && d < 50; p = g.groups.find((x) => x.id === p.parent)) d++;
		return d;
	};
	for (const gr of [...g.groups].sort((a, b) => depth(b) - depth(a))) {
		const p = was(gr);
		let el;
		if (p) {
			el = clone(p);
			if (gr.box) Object.assign(el, gr.box);
			if (gr.name !== undefined) el.name = gr.name;
		} else {
			const inside = [...g.nodes, ...g.groups].filter((x) => x.parent === gr.id && made.has(x.eid)).map((x) => made.get(x.eid));
			const box = gr.box || (inside.length ? around(inside) : { x: 0, y: 0, w: 320, h: 224 });
			el = makeElement("frame", { id: gr.eid, name: gr.name || "Frame", ...box });
			fresh.frames.push(el);
		}
		made.set(gr.eid, el);
	}

	// Lines: one that was between the same two things keeps its look and its sides.
	const pool = new Map();
	for (const e of old) {
		if (!wasEdge(e)) continue;
		const key = g.edgeIds ? e.id : `${e.from.id} ${e.to.id}`;
		if (!pool.has(key)) pool.set(key, []);
		pool.get(key).push(e);
	}
	const take = (key) => (pool.get(key) || []).shift();
	for (const e of g.edges) {
		const a = ids.get(e.from);
		const b = ids.get(e.to);
		if (!made.has(a) || !made.has(b) || a === b) continue;
		let { startHead, endHead } = e;
		let p = g.edgeIds ? take(e.id) : take(`${a} ${b}`);
		if (!p && !g.edgeIds) {
			// Written turned round (an arrow with a head only at its start).
			p = take(`${b} ${a}`);
			if (p) [startHead, endHead] = [endHead, startHead];
		}
		let el;
		if (p) {
			el = clone(p);
			if (g.edgeIds) Object.assign(el, { from: { id: a, side: e.fromSide || p.from.side }, to: { id: b, side: e.toSide || p.to.side } });
		} else {
			const sides = sidesFor(made.get(a), made.get(b), g);
			const color = branch ? BRANCH[Math.max(0, branch.get(e.to) ?? 0) % BRANCH.length] : "ink";
			el = makeElement("arrow", { id: g.edgeIds && SAFE.test(e.id) && !prev.has(e.id) && !taken.has(e.id) ? e.id : newId(), from: { id: a, side: e.fromSide || sides[0] }, to: { id: b, side: e.toSide || sides[1] }, route: g.mind || g.placed ? "curve" : "elbow", stroke: color });
			taken.add(el.id);
			fresh.lines.push(el);
		}
		Object.assign(el, { startHead, endHead, type: startHead || endHead ? "arrow" : "line" });
		if (e.label !== undefined) el.label = e.label;
		if (e.dash !== undefined) el.dash = e.dash;
		if (e.stroke !== undefined) el.stroke = e.stroke;
		if (e.thick !== undefined && e.thick !== (el.weight === "l" || el.weight === "xl")) el.weight = e.thick ? "l" : "m";
		made.set(el.id, el);
	}

	// The page again, in its old order: what the code says, and what it has no words for.
	const out = [...fresh.frames];
	for (const e of old) {
		if (made.has(e.id)) out.push(made.get(e.id));
		else if (!sayable(e) && !wasEdge(e)) out.push(clone(e));
	}
	out.push(...fresh.things, ...fresh.lines);
	const byId = new Map(out.map((e) => [e.id, e]));
	const elements = [];
	for (const e of out) {
		if (isLinear(e)) {
			// A line let go of what is no longer there.
			if (e.from && !byId.has(e.from.id)) e.from = null;
			if (e.to && !byId.has(e.to.id)) e.to = null;
			fitLine(e, byId);
		}
		const clean = normalizeElement(e);
		if (clean) elements.push(clean);
	}
	return elements;
}

/** A frame's box round the things inside it, with room for its name. */
function around(els) {
	const x1 = Math.min(...els.map((e) => e.x));
	const y1 = Math.min(...els.map((e) => e.y));
	const x2 = Math.max(...els.map((e) => e.x + e.w));
	const y2 = Math.max(...els.map((e) => e.y + e.h));
	return { x: x1 - 32, y: y1 - 32, w: x2 - x1 + 64, h: y2 - y1 + 64 };
}

// ---- The three languages ------------------------------------------------------------

const LANG = {
	mermaid: {
		write: (g) => toMermaid(g),
		read: fromMermaid,
		kind: (el, g) => (el.type === "shape" ? mWrap(el.shape, g.mind)[0] : "["),
		fill: fillHex,
		color: nearestColor,
	},
	d2: {
		write: (g) => toD2(g),
		read: fromD2,
		kind: (el) => d2Shape(el, el.shape),
		fill: fillHex,
		color: nearestColor,
	},
	jsoncanvas: {
		write: toJsonCanvas,
		read: fromJsonCanvas,
		kind: () => undefined,
		fill: (el) => (el.type === "shape" && el.fill !== "none" ? jColor(el.fill) : undefined),
		color: jColorIn,
	},
};

/** Whether this is a language a page can be written in, other than the canvas's own. */
export const isLang = (lang) => Object.hasOwn(LANG, lang);

/**
 * A page's elements as code in `lang`. `ctx`: { notes, boxes } by id, for the
 * words of cards and boxes; `dir` ("TD", "LR") and `mind` (false: never a
 * mind map) say how it is written, over what the page's shape suggests.
 */
export function pageCode(lang, elements, ctx = {}) {
	const g = pageGraph(elements, ctx);
	if (ctx.dir) g.dir = ctx.dir;
	if (ctx.mind === false) g.mind = false;
	return LANG[lang].write(g, ctx);
}

/**
 * Code in `lang` laid over a page's elements (none, for a new page).
 * Returns { elements, errors }: elements is null when nothing could be read,
 * so the page is left as it was. `opts.measure(text)` gives a line's width.
 */
export function readCode(lang, text, old = [], opts = {}) {
	const g = LANG[lang].read(String(text || ""));
	if (g.broken || (!g.nodes.length && !g.groups.length && g.errors.length)) return { elements: null, errors: g.errors };
	return { elements: build(old, g, LANG[lang], opts), errors: g.errors };
}

/** Which of these languages a text is written in, or "" (D2 has no sure sign, so it is never guessed). */
export function sniffLang(text) {
	const t = String(text || "").trim();
	if (/^(?:%%[^\n]*\n\s*)*(?:(?:flowchart|graph)(?:\s+(?:TD|TB|BT|LR|RL))?|mindmap)\s*;?\s*(?:\n|$)/i.test(t)) return "mermaid";
	if (t.startsWith("{") && /"nodes"\s*:/.test(t)) {
		try {
			return Array.isArray(JSON.parse(t).nodes) ? "jsoncanvas" : "";
		} catch (_) {
			return "";
		}
	}
	return "";
}
