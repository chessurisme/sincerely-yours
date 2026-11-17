// A canvas inside a note (views/editor/canvas-block.js): a small board whose
// truth is Mermaid. The note keeps only the code; the board is laid out from
// it each time, so what is seen is always what the code says. A change made
// on the board (a box added, linked, named or taken away) is made to the
// board's elements and written back as Mermaid. No DOM here.
import { pageCode, readCode } from "./canvas-langs.js";
import { makeElement } from "./canvas.js";

/** What a new canvas in a note starts as: one box. Kept the same as views/editor/block-switch.js. */
export const START = 'flowchart TD\n    n1["Idea"]';

const NODE = new Set(["shape", "text"]);
const isBox = (el) => !!el && NODE.has(el.type);
const isLine = (el) => !!el && (el.type === "arrow" || el.type === "line");

/** How the code is written: { mind } for a mind map, or { dir } ("TD", "LR", …) for a flowchart. */
export function shapeOf(code) {
	const head = String(code || "")
		.split("\n")
		.map((l) => l.trim())
		.find((l) => l && !l.startsWith("%%"));
	if (head && /^mindmap\b/i.test(head)) return { mind: true, dir: "" };
	const m = head && /^(?:flowchart|graph)\s+(TD|TB|BT|LR|RL)\b/i.exec(head);
	return { mind: false, dir: m ? m[1].toUpperCase().replace("TB", "TD") : "TD" };
}

/**
 * The board for the code: { els, errors, ok }. `ok` is false when the code
 * can't be read at all (the last good board is then kept by the caller).
 * `measure(text)` gives a line's width, for boxes that fit their words.
 */
export function readBoard(code, measure) {
	const text = String(code || "").trim();
	if (!text) return { els: [], errors: [], ok: true };
	const { elements, errors } = readCode("mermaid", text, [], measure ? { measure } : {});
	return elements ? { els: elements, errors, ok: true } : { els: [], errors, ok: false };
}

/** The board as Mermaid, written the way the code it came from was (a flowchart stays one, its way kept). */
export function writeBoard(els, was) {
	const { mind, dir } = typeof was === "string" ? shapeOf(was) : was || {};
	if (!els.some(isBox)) return mind ? "mindmap" : `flowchart ${dir || "TD"}`;
	const code = pageCode("mermaid", els, mind ? {} : { mind: false, dir: dir || "TD" });
	return code.replace(/\n+$/, "");
}

/** The boxes on the board, in the order they were written. */
export const boxesOf = (els) => els.filter(isBox);

/** A name for a new box that no other thing on the board has: n1, n2, … */
export function freeId(els) {
	const used = new Set(els.map((e) => e.id));
	let i = 1;
	while (used.has(`n${i}`)) i++;
	return `n${i}`;
}

/**
 * A new box with `text`, joined from the box `from` when given (as the code
 * joins things: an arrow in a flowchart, a bare line in a mind map).
 * Returns { els, id }.
 */
export function addBox(els, { from = "", text = "Idea", mind = false } = {}) {
	const id = freeId(els);
	const src = els.find((e) => e.id === from && isBox(e));
	// Put down after everything, so a mind map's new branch comes last among its sisters.
	const y = Math.max(0, ...els.map((e) => (e.y || 0) + (e.h || 0))) + 64;
	const box = makeElement("shape", { id, text, x: src ? src.x : 0, y, w: 128, h: 64 });
	const out = [...els, box];
	if (src) out.push(joinEl(src.id, id, mind));
	return { els: out, id };
}

function joinEl(a, b, mind) {
	return makeElement(mind ? "line" : "arrow", { from: { id: a, side: "b" }, to: { id: b, side: "t" }, startHead: false, endHead: !mind });
}

/** Whether a line joins boxes `a` and `b`, either way round. */
export const linked = (els, a, b) => els.some((e) => isLine(e) && e.from && e.to && ((e.from.id === a && e.to.id === b) || (e.from.id === b && e.to.id === a)));

/** Joins box `a` to box `b`, or takes the line between them away when there is one. */
export function toggleLink(els, a, b, { mind = false } = {}) {
	if (!a || !b || a === b) return els;
	if (!els.some((e) => e.id === a && isBox(e)) || !els.some((e) => e.id === b && isBox(e))) return els;
	if (linked(els, a, b)) return els.filter((e) => !(isLine(e) && e.from && e.to && ((e.from.id === a && e.to.id === b) || (e.from.id === b && e.to.id === a))));
	return [...els, joinEl(a, b, mind)];
}

/** Takes box `id` away, with the lines that held to it. */
export function removeBox(els, id) {
	return els.filter((e) => e.id !== id && !(isLine(e) && ((e.from && e.from.id === id) || (e.to && e.to.id === id))));
}

/** Box `id` with new words. */
export function renameBox(els, id, text) {
	return els.map((e) => (e.id === id && isBox(e) ? { ...e, text } : e));
}

/** The code turned the other way: down becomes across and back. A mind map stays as it is. */
export function turn(code) {
	const { mind, dir } = shapeOf(code);
	if (mind) return code;
	const next = dir === "LR" || dir === "RL" ? "TD" : "LR";
	const lines = String(code || "").split("\n");
	const at = lines.findIndex((l) => l.trim() && !l.trim().startsWith("%%"));
	if (at < 0) return `flowchart ${next}`;
	if (/^\s*(?:flowchart|graph)\b/i.test(lines[at])) lines[at] = lines[at].replace(/^(\s*)(flowchart|graph)(?:\s+(?:TD|TB|BT|LR|RL))?/i, `$1$2 ${next}`);
	else lines.unshift(`flowchart ${next}`);
	return lines.join("\n");
}

/** The box (not a line) at board point x, y, the one on top first; or null. */
export function boxAt(els, x, y) {
	for (let i = els.length - 1; i >= 0; i--) {
		const e = els[i];
		if (isBox(e) && x >= e.x && x <= e.x + e.w && y >= e.y && y <= e.y + e.h) return e;
	}
	return null;
}
