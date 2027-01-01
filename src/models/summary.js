// A card's summary: one short sentence, then (when there is more worth keeping)
// a small heading and a list, kept as light Markdown in one string:
//
//   This recipe makes pour-over coffee with fresh grounds and a slow pour.
//
//   ### Brew Steps
//   1. Heat water to 94 °C
//
// The server builds it from the AI's answer (api/summarize.js); the person may
// write over any of it. No DOM here: the server uses this file too.
import { TYPE_LABEL } from "./card-types.js";

export const MAX_SUMMARY = 4000; // characters kept on a card
const MAX_POINTS = 12;
const MAX_POINT = 240;

// A card type said in a sentence ("This article shows…"); any other is its name in small letters.
const SAID = { "ai-chat": "AI chat", ted: "TED talk", reddit: "Reddit post", hn: "Hacker News post", stack: "question", tv: "TV show", music: "song", link: "link" };

/** The word for a card in "This ___": "article", "recipe", "image". */
export function kindWord(type) {
	const t = typeof type === "string" ? type : "";
	if (SAID[t]) return SAID[t];
	const label = TYPE_LABEL[t];
	if (!label) return "card";
	// A site's name keeps its capital: "X post", "LinkedIn post".
	return / (?:Post|Note)$/.test(label) ? label.replace(/ \w+$/, (w) => w.toLowerCase()) : label.toLowerCase();
}

const KINDS = "card|page|web ?page|website|site|note|entry|article|essay|blog post|post|thread|book|novel|film|movie|song|track|album|playlist|recipe|quote|video|podcast|episode|picture|image|photo|photograph|paper|study|document|canvas|board|diagram|checklist|list|conversation|guide|tutorial|piece|story|text";
const VERBS = "explains|describes|discusses|covers|explores|details|outlines|presents|highlights|lists|examines|argues|says|states|shows|tells|gives|talks about|focuses on|is";
const OPENING = new RegExp(`^(?:the|an?)\\s+(?:${KINDS})(?=\\s+(?:${VERBS})\\b)`, "i");

/** The sentence opening with "This ___", where it opened with "The article explains…"; any other opening stays as it came. */
export const openWithKind = (text, type) => String(text || "").trim().replace(OPENING, `This ${kindWord(type)}`);

// One line of the AI's words: its own list marks and heading marks off, and a tag
// written as text (<div>) kept as text.
const line = (v, max) =>
	(typeof v === "string" ? v : "")
		.replace(/\s+/g, " ")
		.trim()
		.replace(/^(?:(?:[-*+•]|\d{1,2}[.)]|#{1,6})\s+)+/, "")
		.replace(/^\[[ xX]?\]\s*/, "")
		.slice(0, max)
		.trim()
		.replace(/<(?=[a-z/!])/gi, "\\<");

/** The AI's sentence and points ({ heading, style, items }) as one summary, for a card of `type`. */
export function buildSummary(sentence, points, type) {
	const first = line(openWithKind(sentence, type), 600);
	if (!first) return "";
	const p = points && typeof points === "object" ? points : {};
	const items = [...new Set((Array.isArray(p.items) ? p.items : []).map((t) => line(t, MAX_POINT)).filter(Boolean))].slice(0, MAX_POINTS);
	if (!items.length) return first;
	const heading = line(p.heading, 60).replace(/[:.]+$/, "");
	const mark = (i) => (p.style === "numbers" ? `${i + 1}.` : p.style === "checkboxes" ? "- [ ]" : "-");
	return [first, "", ...(heading ? [`### ${heading}`] : []), ...items.map((t, i) => `${mark(i)} ${t}`)].join("\n").slice(0, MAX_SUMMARY);
}

/**
 * A summary's words with no list or heading marks, on one line, for what reads
 * it as plain text. One with a single line comes back as it is, so what was
 * worked out from an older summary still matches it.
 */
export function summaryWords(summary) {
	const text = typeof summary === "string" ? summary : "";
	if (!text.includes("\n")) return text;
	return text
		.split("\n")
		.map((l) => l.replace(/^\s*(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/, "").replace(/\\</g, "<").trim())
		.filter(Boolean)
		.join(" ");
}

// ── Writing lists by hand ─────────────────────────────────────────────────

const ITEM_RE = /^(\s*)(?:([-*+])|(\d+)([.)]))\s+(\[[ xX]\]\s+)?/;
const kindOf = (l) => {
	const m = ITEM_RE.exec(l);
	return !m ? "" : m[5] ? "checkboxes" : m[3] ? "numbers" : "bullets";
};

/** The lines turned into a list of `kind` ("bullets", "numbers", "checkboxes"), or back to plain lines when they all are one. */
export function listLines(text, kind) {
	const lines = text.split("\n");
	const full = lines.filter((l) => l.trim());
	const off = full.length > 0 && full.every((l) => kindOf(l) === kind);
	let n = 0;
	return lines
		.map((l) => {
			if (!l.trim() && lines.length > 1) return l;
			const bare = l.replace(ITEM_RE, "$1");
			if (off) return bare;
			n++;
			const indent = /^\s*/.exec(bare)[0];
			return `${indent}${kind === "numbers" ? `${n}.` : kind === "checkboxes" ? "- [ ]" : "-"} ${bare.slice(indent.length)}`;
		})
		.join("\n");
}

/**
 * What Enter does at the end of a list's line: { insert } the next item's mark,
 * { clear: true } when the item is empty (the list ends), or null for a plain Enter.
 */
export function nextItem(lineBefore) {
	const m = ITEM_RE.exec(lineBefore);
	if (!m) return null;
	if (!lineBefore.slice(m[0].length).trim()) return { clear: true };
	return { insert: `\n${m[1]}${m[2] || `${Number(m[3]) + 1}${m[4]}`} ${m[5] ? "[ ] " : ""}` };
}
