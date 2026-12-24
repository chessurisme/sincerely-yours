// D2, out and in.
import { newId } from "../canvas.js";
import { fillHex, rgbOf } from "./colors.js";
import { newGraph, SAFE } from "./graph.js";

const D2_SHAPE = { ellipse: "oval", oval: "oval", kite: "diamond", hexagon: "hexagon", parallelogram: "parallelogram", cylinder: "cylinder", text: "text" };
const D2_IN = { rectangle: "rectangle", square: "rectangle", circle: "ellipse", oval: "ellipse", diamond: "kite", hexagon: "hexagon", parallelogram: "parallelogram", cylinder: "cylinder", stored_data: "cylinder", queue: "cylinder", text: "text" };
/** A shape's D2 name ("" for the usual rectangle). */
export const d2Shape = (el, shape) => (shape === "ellipse" && el && Math.abs(el.w - el.h) < 1 ? "circle" : D2_SHAPE[shape] || "");
const dQuote = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
const dKey = (id) => (/^[A-Za-z0-9_]+$/.test(id) ? id : dQuote(id));

export function toD2(g) {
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

export function fromD2(text) {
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
