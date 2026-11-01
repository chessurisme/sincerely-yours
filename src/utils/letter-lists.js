// Lettered and Roman lists.
//
// CommonMark only numbers lists 1, 2, 3. Lines saved as `a. item` / `i. item`
// are read as a numbered list (their markers swapped for numbers before
// markdown-it sees them), and the list remembers how it counts.

const ROMAN = [
	[1000, "m"],
	[900, "cm"],
	[500, "d"],
	[400, "cd"],
	[100, "c"],
	[90, "xc"],
	[50, "l"],
	[40, "xl"],
	[10, "x"],
	[9, "ix"],
	[5, "v"],
	[4, "iv"],
	[1, "i"],
];

/** 1 → "i", 4 → "iv", … */
export function toRoman(n) {
	let out = "";
	for (const [v, s] of ROMAN) while (n >= v) (out += s), (n -= v);
	return out;
}

function fromRoman(s) {
	const t = s.toLowerCase();
	if (!/^[ivxlcdm]+$/.test(t)) return 0;
	let n = 0;
	let i = 0;
	for (const [v, sym] of ROMAN) {
		while (t.startsWith(sym, i)) {
			n += v;
			i += sym.length;
		}
	}
	return i === t.length && toRoman(n) === t ? n : 0;
}

/** 1 → "a", 26 → "z", 27 → "aa", … */
export function toLetters(n) {
	let out = "";
	while (n > 0) {
		n--;
		out = String.fromCharCode(97 + (n % 26)) + out;
		n = Math.floor(n / 26);
	}
	return out;
}

function fromLetters(s) {
	const t = s.toLowerCase();
	if (!/^[a-z]{1,2}$/.test(t)) return 0;
	let n = 0;
	for (const c of t) n = n * 26 + (c.charCodeAt(0) - 96);
	return n;
}

/** A list item's marker for number `n` in a list of `kind` (no dot). */
export function listMarker(kind, n) {
	if (kind === "lower-alpha") return toLetters(n);
	if (kind === "upper-alpha") return toLetters(n).toUpperCase();
	if (kind === "lower-roman") return toRoman(n);
	if (kind === "upper-roman") return toRoman(n).toUpperCase();
	return String(n);
}

/** What a typed marker ("b", "IV") means: [{ kind, n }], the likely reading first. */
export function readMarker(m) {
	const out = [];
	const upper = m === m.toUpperCase();
	const roman = fromRoman(m);
	const letters = fromLetters(m);
	if (roman) out.push({ kind: upper ? "upper-roman" : "lower-roman", n: roman });
	if (letters) out.push({ kind: upper ? "upper-alpha" : "lower-alpha", n: letters });
	// "i" and "v" start or carry on a Roman list; any other one letter is a lettered list first.
	if (out.length === 2 && !/^[iv]$/i.test(m)) out.reverse();
	return out;
}

const LETTER_LINE_RE = /^( *)([a-zA-Z]{1,2}|[ivxlcdmIVXLCDM]{1,7})\.( +)(?=\S)/;

/**
 * Swaps `a.` / `i.` list markers for numbers, so markdown-it reads them as a
 * numbered list; returns the text and, by line, the kind of list that starts there.
 * A list starts at `a`/`A`/`i`/`I` and goes on while each marker is the next one.
 */
export function readLetterLists(src, { tag = false } = {}) {
	const lines = src.split("\n");
	const kinds = new Map(); // line index → kind, for each line whose marker was swapped
	const open = new Map(); // indent → { kind, next }
	let fence = null;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const f = /^\s*(`{3,}|~{3,})/.exec(line);
		if (fence) {
			if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
			continue;
		}
		if (f) {
			fence = f[1];
			continue;
		}
		if (!line.trim()) continue;
		const m = LETTER_LINE_RE.exec(line);
		const indent = (/^ */.exec(line) || [""])[0].length;
		// A line further left ends the lists nested deeper than it.
		for (const k of [...open.keys()]) if (k > indent) open.delete(k);
		if (!m) {
			// Text that isn't a list item (and isn't inside one) ends the list.
			if (!open.size || indent === 0) open.clear();
			continue;
		}
		const at = open.get(indent);
		const readings = readMarker(m[2]);
		let hit = at && readings.find((r) => r.kind === at.kind && r.n === at.next);
		if (!hit) {
			const first = readings.find((r) => r.n === 1);
			if (!first) {
				open.delete(indent);
				continue;
			}
			hit = first;
		}
		open.set(indent, { kind: hit.kind, next: hit.n + 1 });
		const digits = String(hit.n);
		// Keep the text where it was, so lines under the item stay inside it.
		const spaces = Math.min(4, Math.max(1, m[3].length + m[2].length - digits.length));
		// `tag`: each item's text starts with LIST_TAG and the kind's letter, for cards to read back.
		const mark = tag ? `${LIST_TAG}${KIND_LETTER[hit.kind]}` : "";
		lines[i] = `${m[1]}${digits}.${" ".repeat(spaces)}${mark}${line.slice(m[0].length)}`;
		kinds.set(i, hit.kind);
	}
	return { text: lines.join("\n"), kinds };
}

// Cards (utils/markdown.js) render with marked, which keeps no line numbers:
// a private-use character and a letter at the start of each item say how its
// list counts, and are taken out once it's HTML.
export const LIST_TAG = "\uE000";
const KIND_LETTER = { "lower-alpha": "a", "upper-alpha": "A", "lower-roman": "i", "upper-roman": "I" };
export const LIST_TAG_RE = /^\uE000([aAiI])/;
