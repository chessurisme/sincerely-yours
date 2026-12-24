// Mermaid flowcharts and mind maps, out and in.
import { colorHex } from "../canvas.js";
import { fillHex, rgbOf } from "./colors.js";
import { byPlace, newGraph } from "./graph.js";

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
export const mWrap = (shape, mind) => (mind ? MIND_WRAP : M_WRAP)[shape] || ["[", "]"];

export function toMermaid(g) {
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
			else if (fill) styles.push(`    style ${mName(n.id)} fill:${fill},stroke:${colorHex(n.el.stroke)}`);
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

export function fromMermaid(text) {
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
