// The finer parts of a search (models/search.js): when a card was saved, and what
// color it is. No DOM and no app state. The forms it takes: docs/wiki/search.md.
import { dayKey } from "../utils/dates.js";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** The month a word names ("nov", "november"), 0–11, or -1. */
function monthNamed(word) {
	if (word.length < 3) return -1;
	return MONTHS.findIndex((m) => m === word || (word.length === 3 && m.startsWith(word)) || (word === "sept" && m === "september"));
}

const day = (d) => dayKey(d);
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Monday of the week `d` is in. */
function weekStart(d) {
	const back = (d.getDay() + 6) % 7;
	return addDays(d, -back);
}

/**
 * The days a word asks for, as { from, to } (day keys, both included), or
 * { month, date? } for a month (or a day of it) of any year; null when the word names no date.
 * @param {string} word Lowercase, dashes or spaces between its parts.
 * @param {Date} [now]
 */
export function parseWhen(word, now = new Date()) {
	const w = (word || "").trim().toLowerCase().replace(/\s+/g, "-");
	if (!w) return null;
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
	let m;
	if (w === "today") return { from: day(today), to: day(today) };
	if (w === "yesterday") return { from: day(addDays(today, -1)), to: day(addDays(today, -1)) };
	if ((m = /^(this|last)-(week|month|year)$/.exec(w))) {
		const back = m[1] === "last" ? 1 : 0;
		if (m[2] === "week") {
			const start = addDays(weekStart(today), -7 * back);
			return { from: day(start), to: day(addDays(start, 6)) };
		}
		if (m[2] === "month") {
			const start = new Date(today.getFullYear(), today.getMonth() - back, 1);
			return { from: day(start), to: day(new Date(start.getFullYear(), start.getMonth() + 1, 0)) };
		}
		const y = today.getFullYear() - back;
		return { from: `${y}-01-01`, to: `${y}-12-31` };
	}
	// The last N days, weeks, months or years, up to today.
	if ((m = /^(\d{1,3})(d|w|m|y)$/.exec(w))) {
		const n = Number(m[1]);
		const start = m[2] === "d" ? addDays(today, -n) : m[2] === "w" ? addDays(today, -7 * n) : m[2] === "m" ? new Date(today.getFullYear(), today.getMonth() - n, today.getDate()) : new Date(today.getFullYear() - n, today.getMonth(), today.getDate());
		return { from: day(start), to: day(today) };
	}
	if ((m = /^(\d{4})$/.exec(w))) return { from: `${m[1]}-01-01`, to: `${m[1]}-12-31` };
	if ((m = /^(\d{4})-(\d{1,2})$/.exec(w))) {
		const mo = Number(m[2]);
		if (mo < 1 || mo > 12) return null;
		return { from: `${m[1]}-${String(mo).padStart(2, "0")}-01`, to: day(new Date(Number(m[1]), mo, 0)) };
	}
	if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(w))) {
		const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
		if (Number.isNaN(d.getTime()) || d.getMonth() !== Number(m[2]) - 1) return null;
		return { from: day(d), to: day(d) };
	}
	// "may-19", "may-19th": that day of any year; "may-19-2026" of one.
	if ((m = /^([a-z]+)-(\d{1,2})(?:st|nd|rd|th)?(?:,?-(\d{4}))?$/.exec(w))) {
		const mo = monthNamed(m[1]);
		const date = Number(m[2]);
		const d = new Date(m[3] ? Number(m[3]) : 2024, mo, date); // 2024: a leap year, so February 29th is a day
		if (mo < 0 || !date || d.getMonth() !== mo) return null;
		return m[3] ? { from: day(d), to: day(d) } : { month: mo, date };
	}
	// "november", "nov-2025", "2025-nov".
	if ((m = /^([a-z]+)(?:-(\d{4}))?$/.exec(w)) || ((m = /^(\d{4})-([a-z]+)$/.exec(w)) && (m = [m[0], m[2], m[1]]))) {
		const mo = monthNamed(m[1]);
		if (mo < 0) return null;
		if (!m[2]) return { month: mo };
		return { from: `${m[2]}-${String(mo + 1).padStart(2, "0")}-01`, to: day(new Date(Number(m[2]), mo + 1, 0)) };
	}
	return null;
}

/** The day before / after a day key. */
const shift = (key, n) => day(addDays(new Date(`${key}T12:00:00`), n));

/**
 * One date part of a search: `op` is on | before | after | since.
 * Returns { from, to } (either may be "" for open), { month }, or null.
 */
export function whenRange(op, word, now = new Date()) {
	const r = parseWhen(word, now);
	if (!r) return null;
	if (op === "on" || "month" in r) return r;
	if (op === "before") return { from: "", to: shift(r.from, -1) };
	if (op === "after") return { from: shift(r.to, 1), to: "" };
	return { from: r.from, to: "" }; // since
}

/** Whether a day (a day key) is in a range made by whenRange. */
export function inRange(key, r) {
	if (!key) return false;
	if ("month" in r) return Number(key.slice(5, 7)) - 1 === r.month && (!r.date || Number(key.slice(8, 10)) === r.date);
	return (!r.from || key >= r.from) && (!r.to || key <= r.to);
}

// Dates written plainly inside a search, found before it's split into words.
export const PLAIN_WHEN = /(?<![\w:#-])(today|yesterday|(?:this|last)\s+(?:week|month|year)|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)(?![\w-])/g;

/**
 * Takes plain dates ("last week") out of a search. Returns the search
 * without them and, for each, { range, words }: the days it asks for, and
 * the words as typed (a card that says "last week" matches too).
 */
export function pullPlainDates(q, now = new Date()) {
	const found = [];
	const rest = q.replace(PLAIN_WHEN, (all) => {
		const range = parseWhen(all, now);
		if (!range) return all;
		found.push({ range, words: all.replace(/\s+/g, " ") });
		return " ";
	});
	return { rest, found };
}

// ── Colors ─────────────────────────────────────────────────────────────────

/** The colors "color:" knows by name, as [hue in degrees | null, how to tell]. */
export const COLOR_NAMES = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "brown", "black", "white", "gray"];
const COLOR_ALIASES = { grey: "gray", cream: "white", rose: "pink", peach: "orange" };
// The common HTML color names beyond those, each as its own color: "navy"
// finds navy, not every blue.
const HTML_COLORS = { navy: "000080", aqua: "00ffff", cyan: "00ffff", turquoise: "40e0d0", skyblue: "87ceeb", royalblue: "4169e1", indigo: "4b0082", violet: "ee82ee", lavender: "e6e6fa", magenta: "ff00ff", fuchsia: "ff00ff", plum: "dda0dd", orchid: "da70d6", hotpink: "ff69b4", crimson: "dc143c", maroon: "800000", coral: "ff7f50", salmon: "fa8072", tomato: "ff6347", gold: "ffd700", khaki: "f0e68c", beige: "f5f5dc", ivory: "fffff0", tan: "d2b48c", chocolate: "d2691e", sienna: "a0522d", olive: "808000", lime: "00ff00", forestgreen: "228b22", seagreen: "2e8b57", silver: "c0c0c0" };
// Color names that are everyday words first: typed alone they're only looked
// for as words ("color:salmon" still finds the color).
const EVERYDAY = new Set(["salmon", "tomato", "chocolate", "plum", "olive", "lime", "tan", "gold", "silver", "coral", "orchid", "ivory", "khaki", "sienna"]);

/** [r, g, b] (0–255) of a hex or rgb()/hsl() color, or null. */
export function rgbOf(css) {
	const c = (css || "").trim().toLowerCase();
	let m = /^#([0-9a-f]{3,4})$/.exec(c);
	if (m) return m[1].slice(0, 3).split("").map((x) => parseInt(x + x, 16));
	m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(c);
	if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
	m = /^rgba?\(([^)]+)\)$/.exec(c);
	if (m) {
		const p = m[1].split(/[\s,/]+/).filter(Boolean);
		if (p.length < 3) return null;
		return p.slice(0, 3).map((v) => Math.round(Math.min(255, Math.max(0, v.endsWith("%") ? parseFloat(v) * 2.55 : parseFloat(v)))));
	}
	m = /^hsla?\(([^)]+)\)$/.exec(c);
	if (m) {
		const p = m[1].split(/[\s,/]+/).filter(Boolean);
		if (p.length < 3) return null;
		const h = (((parseFloat(p[0]) % 360) + 360) % 360) / 360;
		const s = Math.min(1, Math.max(0, parseFloat(p[1]) / 100));
		const l = Math.min(1, Math.max(0, parseFloat(p[2]) / 100));
		const f = (n) => {
			const k = (n + h * 12) % 12;
			return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
		};
		return [f(0), f(8), f(4)];
	}
	return null;
}

/** The name ("red", "teal", "gray"…) a color is closest to. */
export function colorFamily([r, g, b]) {
	const max = Math.max(r, g, b) / 255;
	const min = Math.min(r, g, b) / 255;
	const l = (max + min) / 2;
	const d = max - min;
	const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
	if (l < 0.1) return "black";
	if (l > 0.93 && s < 0.5) return "white";
	if (s < 0.12) return l < 0.2 ? "black" : l > 0.88 ? "white" : "gray";
	let h;
	const [R, G, B] = [r / 255, g / 255, b / 255];
	if (max === R) h = ((G - B) / d) % 6;
	else if (max === G) h = (B - R) / d + 2;
	else h = (R - G) / d + 4;
	h = (h * 60 + 360) % 360;
	// Dark, muted oranges and yellows read as brown.
	if (h >= 12 && h < 50 && (l < 0.3 || (s < 0.5 && l < 0.6))) return "brown";
	if (h < 12 || h >= 345) return "red";
	if (h < 40) return "orange";
	if (h < 68) return "yellow";
	if (h < 160) return "green";
	if (h < 195) return "teal";
	if (h < 255) return "blue";
	if (h < 295) return "purple";
	return "pink";
}

/**
 * What a "color:" word asks for: { name } (a family of colors), { rgb } (one
 * color, for "color:#cc5500"), or null when it names no color.
 */
export function colorNamed(word) {
	const w = (word || "").trim().toLowerCase();
	if (!w) return null;
	if (w.startsWith("#") || /^[0-9a-f]{6}$/.test(w) || /^[0-9a-f]{3}$/.test(w)) {
		const rgb = rgbOf(w.startsWith("#") ? w : `#${w}`);
		return rgb ? { rgb } : null;
	}
	const name = COLOR_ALIASES[w] || w;
	if (COLOR_NAMES.includes(name)) return { name };
	return HTML_COLORS[w] ? { rgb: rgbOf(`#${HTML_COLORS[w]}`) } : null;
}

/**
 * A word typed on its own that also names a color ("blue", "navy",
 * "crimson"): what it asks of a picture's colors, or null. Such a word finds
 * the cards that say it and the pictures of that color.
 */
export function plainColor(word) {
	const w = (word || "").toLowerCase();
	return /^[a-z]+$/.test(w) && !EVERYDAY.has(w) ? colorNamed(w) : null;
}

/** Whether any of a card's colors ([r, g, b] each) answers a "color:". */
export function hasColor(colors, want) {
	if (!colors || !colors.length) return false;
	if (want.name) return colors.some((c) => colorFamily(c) === want.name);
	// One color: close enough to it (a plain distance; 60 of 441 is "the same color, a shade off").
	return colors.some((c) => Math.hypot(c[0] - want.rgb[0], c[1] - want.rgb[1], c[2] - want.rgb[2]) <= 60);
}
