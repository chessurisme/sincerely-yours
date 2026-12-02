// Smart tables: a table whose columns each have a type (text, number, file,
// select, multi-select, date, checkbox, URL, email, phone), with a Calculate
// row under it and sorting. Plain rules and data, no DOM: the editor
// (views/editor/smart-table.js) and the card renderer (utils/markdown.js,
// views/smart-cells.js) both read them, and so does the API, with no page.
//
// The cells keep plain words, so the Markdown still reads anywhere:
//   number    `1007.5`             select     `Done`
//   date      `2026-12-02`         multi      `Red, Blue`
//   checkbox  `[x]` or `[ ]`       file       `![a.png](data:…)` or `[a.pdf](#file-<id>)`
// What the columns are is kept on the table's `{: …}` line, after its other
// options, as `smart=<code>`: the JSON of { icons, cols: [{ type, format,
// currency, decimals, calc, options: [{ name, color }] }] }, in base64 that
// uses only letters, digits, `-` and `.` (so Markdown never reads it as
// emphasis or a link).

/** The column types, in the order the Type menu lists them. */
export const SMART_TYPES = [
	{ id: "text", label: "Text" },
	{ id: "number", label: "Number" },
	{ id: "file", label: "File" },
	{ id: "select", label: "Select" },
	{ id: "multi", label: "Multi-select" },
	{ id: "date", label: "Date" },
	{ id: "checkbox", label: "Checkbox" },
	{ id: "url", label: "URL" },
	{ id: "email", label: "Email" },
	{ id: "phone", label: "Phone" },
];
const TYPE_IDS = SMART_TYPES.map((t) => t.id);

/** Types whose cell is picked from a menu, not typed: the words stay hidden behind what they show. */
export const PICKED_TYPES = ["file", "select", "multi", "date", "checkbox"];
export const LINK_TYPES = ["url", "email", "phone"];

/** The colors a select option can be (the same names as table cell colors). */
export const OPTION_COLORS = ["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];

/** Number formats: plain, with thousands commas, percent, or a currency. */
export const NUMBER_FORMATS = [
	{ id: "plain", label: "Number" },
	{ id: "commas", label: "Number with commas" },
	{ id: "percent", label: "Percent" },
	{ id: "currency", label: "Currency" },
];

/** Decimal places a number column can show; null is its own (no limit). */
export const DECIMALS = [null, 1, 2, 3, 4, 5];

// A few currencies first, in case the browser can't list them all.
const SOME_CURRENCIES = ["USD", "EUR", "GBP", "JPY", "CNY", "INR", "PHP", "KRW", "AUD", "CAD", "CHF", "SGD", "HKD", "MXN", "BRL", "IDR", "THB", "VND", "MYR", "NZD", "ZAR", "AED", "SAR", "SEK", "NOK", "DKK", "PLN", "TRY", "RUB"];

/** Every currency code the browser knows (ISO 4217), the common ones first. */
export function currencies() {
	let all = [];
	try {
		all = Intl.supportedValuesOf("currency");
	} catch (_) {
		/* an older browser: the short list */
	}
	return [...new Set([...SOME_CURRENCIES, ...all])];
}

/** A currency's name in the person's language ("US Dollar"), or its code. */
export function currencyName(code) {
	try {
		return new Intl.DisplayNames(undefined, { type: "currency" }).of(code) || code;
	} catch (_) {
		return code;
	}
}

// ── The column setup ───────────────────────────────────────────────────────

/** A column's setup with anything unknown taken out. */
export function cleanColumn(col) {
	const c = col && typeof col === "object" ? col : {};
	const type = TYPE_IDS.includes(c.type) ? c.type : "text";
	const out = { type };
	if (type === "number") {
		if (NUMBER_FORMATS.some((f) => f.id === c.format) && c.format !== "plain") out.format = c.format;
		if (out.format === "currency") out.currency = /^[A-Z]{3}$/.test(c.currency) ? c.currency : "USD";
		if (DECIMALS.includes(c.decimals) && c.decimals != null) out.decimals = c.decimals;
	}
	if (type === "select" || type === "multi") {
		const seen = new Set();
		out.options = (Array.isArray(c.options) ? c.options : [])
			.map((o) => ({ name: optionName(o && o.name), color: OPTION_COLORS.includes(o && o.color) ? o.color : "default" }))
			.filter((o) => o.name && !seen.has(o.name.toLowerCase()) && seen.add(o.name.toLowerCase()));
	}
	if (c.calc && calcsFor(type).some((k) => k.id === c.calc)) out.calc = c.calc;
	const icon = cleanIcon(c.icon);
	if (icon) out.icon = icon;
	return out;
}

/**
 * A column's own icon in place of its type's: a Lucide name ("wallet") or
 * an emoji, or "" when it has none (or what it has can't be one).
 */
export function cleanIcon(icon) {
	const s = String(icon ?? "").trim();
	if (/^[a-z0-9-]{1,40}$/.test(s)) return s;
	return s && s.length <= 16 && /\p{Extended_Pictographic}/u.test(s) && !/[\s,|]/.test(s) ? s : "";
}

/** An option's name: one line, no commas (multi-select keeps its picks apart with them) or bars. */
export function optionName(name) {
	return String(name ?? "")
		.replace(/[,|\n\r]+/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 80);
}

/** The next color for a new option: the one used least so far. */
export function nextOptionColor(options) {
	const colors = OPTION_COLORS.slice(1);
	const used = new Map(colors.map((c) => [c, 0]));
	for (const o of options || []) if (used.has(o.color)) used.set(o.color, used.get(o.color) + 1);
	return colors.reduce((best, c) => (used.get(c) < used.get(best) ? c : best), colors[0]);
}

// Base64 in letters, digits, `-` and `.`, over the JSON's UTF-8.
function toCode(text) {
	const bytes = new TextEncoder().encode(text);
	let bin = "";
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, ".").replace(/=+$/, "");
}
function fromCode(code) {
	const bin = atob(code.replace(/-/g, "+").replace(/\./g, "/"));
	return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}

/** A smart table's setup as the code kept on its `{: …}` line. */
export function encodeSmart({ icons = true, cols = [] } = {}) {
	const data = { cols: cols.map(cleanColumn) };
	if (!icons) data.icons = false;
	return toCode(JSON.stringify(data));
}

/** The setup back from its code: { icons, cols }, or null when it can't be read. */
export function decodeSmart(code) {
	try {
		const data = JSON.parse(fromCode(String(code || "")));
		if (!data || !Array.isArray(data.cols)) return null;
		return { icons: data.icons !== false, cols: data.cols.map(cleanColumn) };
	} catch (_) {
		return null;
	}
}

// ── Values ─────────────────────────────────────────────────────────────────

/**
 * A number typed in a cell: commas, spaces, a percent sign and any currency
 * sign or code before or after it ($, ₱, €, ₿, ৳, "PHP", "12 USD") are let go.
 * NaN when it isn't one.
 */
export function readNumber(text) {
	let t = String(text ?? "").replace(/[,\s\u00a0\u202f]/g, "");
	const sign = /^[-+]/.exec(t)?.[0] || "";
	t = t
		.slice(sign.length)
		.replace(/^(\p{Sc}+|[A-Z]{3}(?=[\d.]))/u, "")
		.replace(/(\p{Sc}+|(?<=[\d.])[A-Z]{3})?%?$/u, "");
	t = sign + t;
	if (!t || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return NaN;
	return Number(t);
}

const CHECKED_RE = /^(\[[xX✓]\]|x|yes|true|✓|✔|done)$/i;
/** Whether a checkbox cell is ticked. */
export const isChecked = (text) => CHECKED_RE.test(String(text ?? "").trim());
/** A checkbox cell's words. */
export const checkboxText = (on) => (on ? "[x]" : "[ ]");

/** A multi-select cell's picks, each once. */
export function readPicks(text) {
	const seen = new Set();
	return String(text ?? "")
		.split(",")
		.map((s) => s.trim())
		.filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
}

/** A date cell as "YYYY-MM-DD", or "" when it isn't one. */
export function readDate(text) {
	const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(text ?? "").trim());
	if (!m) return "";
	const [y, mo, d] = [+m[1], +m[2], +m[3]];
	const date = new Date(Date.UTC(y, mo - 1, d));
	if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return "";
	return `${m[1]}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const isoOf = (y, m, d) => readDate(`${y}-${m}-${d}`);

/**
 * A date typed by hand, as "YYYY-MM-DD", or "" when it can't be read:
 * "2026-12-25", "12/25/2026", "12/25" (this year), "25/12", "Dec 25", "25 Dec 2026",
 * "December 25, 2026", "today", "tomorrow", "yesterday". `now` is today.
 */
export function readTypedDate(text, now = new Date()) {
	const t = String(text ?? "").trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
	if (!t) return "";
	const day = (shift) => {
		const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + shift);
		return isoOf(d.getFullYear(), d.getMonth() + 1, d.getDate());
	};
	if (t === "today") return day(0);
	if (t === "tomorrow") return day(1);
	if (t === "yesterday") return day(-1);
	let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
	if (m) return isoOf(m[1], m[2], m[3]);
	m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(t);
	if (m) {
		const year = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : now.getFullYear();
		// Month first, unless the first number can't be a month (25/12).
		return +m[1] > 12 ? isoOf(year, m[2], m[1]) : isoOf(year, m[1], m[2]);
	}
	const month = (word) => MONTHS.indexOf(word.slice(0, 3)) + 1;
	m = /^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/.exec(t);
	if (m && month(m[1])) return isoOf(m[3] || now.getFullYear(), month(m[1]), m[2]);
	m = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,9})\.?(?: (\d{4}))?$/.exec(t);
	if (m && month(m[2])) return isoOf(m[3] || now.getFullYear(), month(m[2]), m[1]);
	return "";
}

/** "Dec 2, 2026" for "2026-12-02". */
export function dateLabel(iso) {
	const day = readDate(iso);
	if (!day) return String(iso ?? "");
	const [y, m, d] = day.split("-").map(Number);
	return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export const isEmail = (t) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(t ?? "").trim());
export const isPhone = (t) => /^\+?[\d\s().-]{5,}$/.test(String(t ?? "").trim()) && /\d{3}/.test(String(t).replace(/\D/g, ""));
export const isUrl = (t) => /^(https?:\/\/|www\.)\S+$/i.test(String(t ?? "").trim()) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(String(t ?? "").trim());

/** A URL cell's address to open (a bare "example.com" gets https://). */
export function urlHref(text) {
	const t = String(text ?? "").trim();
	return /^https?:\/\//i.test(t) ? t : `https://${t.replace(/^\/+/, "")}`;
}

/**
 * Money written with its sign wherever the currency has one (₱, ₩, ฿, $),
 * not its code: "narrowSymbol". A currency with no sign of its own (CHF)
 * keeps its letters. An older browser without it falls back to "symbol".
 */
function moneyFormat(currency = "USD", digits = {}) {
	try {
		return new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "narrowSymbol", ...digits });
	} catch (_) {
		return new Intl.NumberFormat(undefined, { style: "currency", currency, ...digits });
	}
}

/** A currency's sign ("₱" for PHP), or "" when it has none but its letters. */
export function currencySymbol(code) {
	try {
		const sign = moneyFormat(code).formatToParts(0).find((p) => p.type === "currency")?.value || "";
		return sign && sign !== code ? sign : "";
	} catch (_) {
		return "";
	}
}

/** A number as its column shows it: "$1,007.00", "50%", "1,234.5". */
export function formatNumber(n, col = {}) {
	if (!Number.isFinite(n)) return "";
	const decimals = col.decimals ?? null;
	const digits = decimals == null ? { maximumFractionDigits: 20 } : { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
	try {
		if (col.format === "currency") {
			const fixed = decimals == null ? {} : digits;
			return moneyFormat(col.currency, fixed).format(n);
		}
		const text = new Intl.NumberFormat(undefined, { useGrouping: col.format === "commas" || col.format === "percent", ...digits }).format(n);
		return col.format === "percent" ? `${text}%` : text;
	} catch (_) {
		return String(n);
	}
}

/**
 * A money value in two pieces, so a column can line its signs up like a
 * ledger: { sign: "€", amount: "-31,413.00", first: true }. `first` is where
 * the person's language writes the sign (before the number, or after it).
 * Null for a number that isn't money.
 */
export function moneyParts(n, col = {}) {
	if (col.format !== "currency" || !Number.isFinite(n)) return null;
	const decimals = col.decimals ?? null;
	const fixed = decimals == null ? {} : { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
	try {
		const parts = moneyFormat(col.currency, fixed).formatToParts(n);
		const at = parts.findIndex((p) => p.type === "currency");
		if (at < 0) return null;
		const firstDigit = parts.findIndex((p) => p.type === "integer");
		// The amount keeps its minus sign, never the space beside the currency sign.
		const amount = parts
			.filter((p) => p.type !== "currency")
			.map((p) => p.value)
			.join("")
			.trim();
		return { sign: parts[at].value, amount, first: at < firstDigit };
	} catch (_) {
		return null;
	}
}

/** Whether a cell counts as empty for its type. */
export function isEmptyValue(type, text) {
	const t = String(text ?? "").trim();
	if (type === "checkbox") return !isChecked(t);
	if (type === "multi") return !readPicks(t).length;
	return !t;
}

// ── Calculate ──────────────────────────────────────────────────────────────

const COUNTS = [
	{ id: "count", group: "count", label: "Count all", short: "COUNT", example: "4", help: "How many rows the table has." },
	{ id: "values", group: "count", label: "Count values", short: "VALUES", example: "3", help: "How many values there are. A cell with three picks counts three." },
	{ id: "unique", group: "count", label: "Count unique values", short: "UNIQUE", example: "2", help: "How many different values there are. The same value twice counts once." },
	{ id: "empty", group: "count", label: "Count empty", short: "EMPTY", example: "1", help: "How many cells have nothing in them." },
	{ id: "filled", group: "count", label: "Count not empty", short: "NOT EMPTY", example: "3", help: "How many cells have something in them." },
	{ id: "empty_pct", group: "percent", label: "Percent empty", short: "EMPTY", pct: true, example: "25%", help: "The share of cells with nothing in them." },
	{ id: "filled_pct", group: "percent", label: "Percent not empty", short: "NOT EMPTY", pct: true, example: "75%", help: "The share of cells with something in them." },
];
const NUMBERS = [
	{ id: "sum", group: "more", label: "Sum", short: "SUM", example: "330.00", help: "All the numbers added up." },
	{ id: "average", group: "more", label: "Average", short: "AVERAGE", example: "82.50", help: "The numbers added up, then shared out evenly: the sum divided by how many there are." },
	{ id: "median", group: "more", label: "Median", short: "MEDIAN", example: "80.00", help: "The middle number once they are put in order." },
	{ id: "min", group: "more", label: "Min", short: "MIN", example: "12.00", help: "The smallest number." },
	{ id: "max", group: "more", label: "Max", short: "MAX", example: "189.00", help: "The biggest number." },
	{ id: "range", group: "more", label: "Range", short: "RANGE", example: "177.00", help: "How far apart the biggest and smallest numbers are." },
];
const CHECKS = [
	{ id: "checked", group: "count", label: "Checked", short: "CHECKED", example: "3", help: "How many boxes are ticked." },
	{ id: "unchecked", group: "count", label: "Unchecked", short: "UNCHECKED", example: "1", help: "How many boxes are not ticked." },
	{ id: "checked_pct", group: "percent", label: "Percent checked", short: "CHECKED", pct: true, example: "75%", help: "The share of boxes that are ticked." },
	{ id: "unchecked_pct", group: "percent", label: "Percent unchecked", short: "UNCHECKED", pct: true, example: "25%", help: "The share of boxes that are not ticked." },
];
const DATES = [
	{ id: "earliest", group: "more", label: "Earliest date", short: "EARLIEST", example: "Dec 1, 2026", help: "The first date, the one longest ago." },
	{ id: "latest", group: "more", label: "Latest date", short: "LATEST", example: "Dec 9, 2026", help: "The last date, the one furthest ahead." },
	{ id: "date_range", group: "more", label: "Date range", short: "RANGE", example: "8 days", help: "How many days lie between the earliest and the latest date." },
];

/** What a column of `type` can calculate: counts for every type, then its own. */
export function calcsFor(type) {
	const counts = type === "checkbox" ? COUNTS.filter((c) => c.id === "count") : COUNTS;
	if (type === "number") return [...counts, ...NUMBERS];
	if (type === "checkbox") return [...counts, ...CHECKS];
	if (type === "date") return [...counts, ...DATES];
	return counts;
}

/** The Calculate menu's groups for a column of `type`: Count, Percent and More options (empty ones left out). */
export function calcGroups(type) {
	const all = calcsFor(type);
	return [
		{ id: "count", label: "Count" },
		{ id: "percent", label: "Percent" },
		{ id: "more", label: "More options" },
	]
		.map((g) => ({ ...g, items: all.filter((k) => k.group === g.id) }))
		.filter((g) => g.items.length);
}

const pct = (part, whole) => `${whole ? Math.round((part / whole) * 1000) / 10 : 0}%`;

/**
 * A column's calculation over its cells' words: { short, value } to show as
 * "SUM 330.00", or null when nothing is picked (or it can't be worked out).
 */
export function calculate(col, texts) {
	const kind = calcsFor(col.type).find((k) => k.id === col.calc);
	if (!kind) return null;
	const all = texts.length;
	const empty = texts.filter((t) => isEmptyValue(col.type, t)).length;
	const value = (() => {
		switch (kind.id) {
			case "count":
				return String(all);
			case "values":
				return String(texts.reduce((n, t) => n + (col.type === "multi" ? readPicks(t).length : isEmptyValue(col.type, t) ? 0 : 1), 0));
			case "unique": {
				const seen = new Set();
				for (const t of texts) for (const v of col.type === "multi" ? readPicks(t) : isEmptyValue(col.type, t) ? [] : [String(t).trim()]) seen.add(v.toLowerCase());
				return String(seen.size);
			}
			case "empty":
				return String(empty);
			case "filled":
				return String(all - empty);
			case "empty_pct":
				return pct(empty, all);
			case "filled_pct":
				return pct(all - empty, all);
			case "checked":
				return String(all - empty);
			case "unchecked":
				return String(empty);
			case "checked_pct":
				return pct(all - empty, all);
			case "unchecked_pct":
				return pct(empty, all);
		}
		if (NUMBERS.includes(kind)) {
			const nums = texts.map(readNumber).filter(Number.isFinite);
			if (!nums.length) return "";
			const sorted = [...nums].sort((a, b) => a - b);
			const sum = nums.reduce((a, b) => a + b, 0);
			const mid = sorted.length >> 1;
			const n = {
				sum,
				average: sum / nums.length,
				median: sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
				min: sorted[0],
				max: sorted[sorted.length - 1],
				range: sorted[sorted.length - 1] - sorted[0],
			}[kind.id];
			// Written the column's own way; at two places ("SUM 330.00") when it has none set.
			const shown = col.decimals == null && col.format !== "currency" ? { ...col, decimals: 2 } : col;
			return formatNumber(Math.round(n * 1e9) / 1e9, shown);
		}
		const days = texts.map(readDate).filter(Boolean).sort();
		if (!days.length) return "";
		if (kind.id === "earliest") return dateLabel(days[0]);
		if (kind.id === "latest") return dateLabel(days[days.length - 1]);
		const span = Math.round((Date.parse(days[days.length - 1]) - Date.parse(days[0])) / 86400000);
		return `${span} day${span === 1 ? "" : "s"}`;
	})();
	return value === "" ? null : { short: kind.short, value };
}

// ── Sorting ────────────────────────────────────────────────────────────────

const collator = typeof Intl !== "undefined" ? new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }) : null;
const textOrder = (a, b) => (collator ? collator.compare(a, b) : a < b ? -1 : a > b ? 1 : 0);

/**
 * Compares two cells' words for sorting a column (`dir` 1 up, -1 down).
 * Empty cells go last either way; select options keep the order of their list.
 */
export function compareCells(col, a, b, dir = 1) {
	const type = col.type || "text";
	const ea = isEmptyValue(type === "checkbox" ? "text" : type, a);
	const eb = isEmptyValue(type === "checkbox" ? "text" : type, b);
	if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
	let d;
	if (type === "number") {
		const [x, y] = [readNumber(a), readNumber(b)];
		d = Number.isFinite(x) && Number.isFinite(y) ? x - y : Number.isFinite(x) ? -1 : Number.isFinite(y) ? 1 : textOrder(a, b);
	} else if (type === "checkbox") d = Number(isChecked(a)) - Number(isChecked(b));
	else if (type === "date") d = textOrder(readDate(a) || a, readDate(b) || b);
	else if (type === "select" || type === "multi") {
		const names = (col.options || []).map((o) => o.name.toLowerCase());
		const rank = (t) => {
			const first = (type === "multi" ? readPicks(t)[0] : String(t).trim()) || "";
			const i = names.indexOf(first.toLowerCase());
			return i < 0 ? names.length : i;
		};
		d = rank(a) - rank(b) || textOrder(a, b);
	} else d = textOrder(String(a).trim(), String(b).trim());
	return d * dir;
}

// ── Guessing ───────────────────────────────────────────────────────────────

/** A type for a column from what its cells already say (text when nothing fits). */
export function guessType(texts) {
	const filled = texts.map((t) => String(t ?? "").trim()).filter(Boolean);
	if (!filled.length) return "text";
	const all = (test) => filled.every(test);
	if (all((t) => /^\[[ xX]\]$/.test(t))) return "checkbox";
	if (all((t) => Number.isFinite(readNumber(t)))) return "number";
	if (all((t) => readDate(t) && /^\d{4}-\d{1,2}-\d{1,2}$/.test(t))) return "date";
	if (all(isEmail)) return "email";
	if (all((t) => /^(https?:\/\/|www\.)\S+$/i.test(t))) return "url";
	if (all((t) => /^\+?[\d\s().-]{7,}$/.test(t))) return "phone";
	return "text";
}

/** Options for a select (or multi-select) column, from the words already in it. */
export function optionsFrom(texts, multi, keep = []) {
	const options = keep.map((o) => ({ ...o }));
	const known = new Set(options.map((o) => o.name.toLowerCase()));
	for (const t of texts) {
		for (const raw of multi ? readPicks(t) : [String(t ?? "").trim()]) {
			const name = optionName(raw);
			if (!name || known.has(name.toLowerCase())) continue;
			known.add(name.toLowerCase());
			options.push({ name, color: nextOptionColor(options) });
		}
	}
	return options;
}

/** A cell's words as another type will keep them (a select keeps one pick, a number its digits). */
export function convertText(text, from, to) {
	const t = String(text ?? "").trim();
	if (from === to || !t) return t;
	if (to === "checkbox") return checkboxText(isChecked(t));
	if (from === "checkbox") return isChecked(t) ? "Yes" : "";
	if (to === "number") {
		const n = readNumber(t);
		return Number.isFinite(n) ? String(n) : t;
	}
	if (to === "select") return optionName(from === "multi" ? readPicks(t)[0] || "" : t);
	if (to === "multi") return readPicks(t).map(optionName).filter(Boolean).join(", ");
	return t;
}
