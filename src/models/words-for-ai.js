// What a card the person made gives its Send to AI button to sum up (no DOM,
// tested): a canvas's board, a kept PDF's pages, or a note's own words.
import { isLinear } from "./canvas.js";
import { notePdfMarkdown } from "./pdf-text.js";
import { plainWords } from "./space.js";

export const MAX_WORDS = 12000; // the same as api/summarize.js takes

const oneLine = (t) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim() : "");
const wordsOn = (el) => oneLine(el.type === "frame" ? el.name : el.text);

/**
 * A canvas as lines of words: each thing's own, then what its lines join
 * ("Abraham -> Isaac"), since words alone don't say what a diagram means. A
 * card placed on the board is left out: it may be private or locked from the AI.
 */
export function canvasWords(doc) {
	const pages = (doc && doc.pages) || [];
	return pages
		.map((page) => {
			const words = new Map(page.elements.filter((el) => !isLinear(el)).map((el) => [el.id, wordsOn(el)]));
			const joins = page.elements.filter(isLinear).map((el) => {
				const from = el.from && words.get(el.from.id);
				const to = el.to && words.get(el.to.id);
				const label = oneLine(el.label);
				if (!from || !to) return label;
				const [a, b] = el.startHead && !el.endHead ? [to, from] : [from, to];
				return `${a} ${el.startHead === el.endHead ? "-" : "->"} ${b}${label ? ` (${label})` : ""}`;
			});
			const lines = [...words.values(), ...joins].filter(Boolean);
			return lines.length && pages.length > 1 ? [`${oneLine(page.name) || "Page"}:`, ...lines].join("\n") : lines.join("\n");
		})
		.filter(Boolean)
		.join("\n\n");
}

/** The pictures put on a canvas itself (data: addresses), each once, in order. */
export function canvasPictures(doc) {
	const out = [];
	for (const page of (doc && doc.pages) || []) for (const el of page.elements) if (el.type === "image" && el.src && !out.includes(el.src)) out.push(el.src);
	return out;
}

/** All there is to read on a card the person made, its title left out. */
export function wordsForAi(n) {
	const own = n.canvas ? canvasWords(n.canvas) : plainWords(n.body);
	return [own, plainWords(notePdfMarkdown(n)), n.pictureText || "", (n.tags || []).join(", ")]
		.map((t) => t.trim())
		.filter(Boolean)
		.join("\n")
		.slice(0, MAX_WORDS);
}
