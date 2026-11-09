// A callout's look: its icon (a Lucide name or an emoji) and its color. Both
// are saved in the quote's first line, `> [!icon]` or `> [!icon|color]`, so
// a callout with no color stays written the way it always was.
//
// Presets are ready-made pairs (Info is a blue "info", Alert an orange
// triangle, and so on). Callouts from GitHub and Obsidian (`> [!NOTE]`,
// `> [!warning] Title`) become the matching preset, so a Markdown file made
// in another app looks right here.

/** The colors a callout can have; "" is the app's own teal on sand. */
export const CALLOUT_COLORS = [
	{ id: "", label: "Default" },
	{ id: "gray", label: "Gray" },
	{ id: "brown", label: "Brown" },
	{ id: "orange", label: "Orange" },
	{ id: "yellow", label: "Yellow" },
	{ id: "green", label: "Green" },
	{ id: "blue", label: "Blue" },
	{ id: "purple", label: "Purple" },
	{ id: "pink", label: "Pink" },
	{ id: "red", label: "Red" },
];
const COLOR_IDS = new Set(CALLOUT_COLORS.map((c) => c.id).filter(Boolean));
const HEX = /^#[0-9a-f]{6}$/i;

/** Whether `color` is a color a person picked themself (`#rrggbb`), not one of the named ones. */
export const isCustomColor = (color) => HEX.test(color || "");

/** Whether a callout can be saved with this color: a named one or `#rrggbb`. */
const validColor = (color) => COLOR_IDS.has(color) || isCustomColor(color);

/**
 * The inline style for a custom color: the icon in that color, the box a
 * soft tint of it that suits the theme. "" for named colors (the CSS has those).
 */
export function calloutColorStyle(color) {
	if (!isCustomColor(color)) return "";
	const c = color.toLowerCase();
	return `--co-ink: ${c}; --co-bg: color-mix(in srgb, ${c} 18%, var(--cream-light));`;
}

/** Ready-made icon and color pairs, in the order the picker shows them. */
export const CALLOUT_PRESETS = [
	{ id: "note", label: "Note", icon: "pencil", color: "" },
	{ id: "info", label: "Info", icon: "info", color: "blue" },
	{ id: "tip", label: "Tip", icon: "lightbulb", color: "green" },
	{ id: "success", label: "Success", icon: "circle-check", color: "green" },
	{ id: "alert", label: "Alert", icon: "triangle-alert", color: "orange" },
	{ id: "danger", label: "Danger", icon: "octagon-alert", color: "red" },
	{ id: "important", label: "Important", icon: "circle-alert", color: "purple" },
	{ id: "question", label: "Question", icon: "circle-question-mark", color: "yellow" },
	{ id: "idea", label: "Idea", icon: "sparkles", color: "pink" },
	{ id: "todo", label: "To do", icon: "list-checks", color: "blue" },
	{ id: "bug", label: "Bug", icon: "bug", color: "red" },
	{ id: "quote", label: "Quote", icon: "quote", color: "gray" },
];
const PRESET = Object.fromEntries(CALLOUT_PRESETS.map((p) => [p.id, p]));

// GitHub's alerts and Obsidian's callout types, and what each one is here.
const ALIASES = {
	note: "info",
	info: "info",
	abstract: "info",
	summary: "info",
	tldr: "info",
	tip: "tip",
	hint: "tip",
	important: "important",
	success: "success",
	check: "success",
	done: "success",
	question: "question",
	help: "question",
	faq: "question",
	warning: "alert",
	caution: "danger",
	attention: "alert",
	alert: "alert",
	danger: "danger",
	error: "danger",
	failure: "danger",
	fail: "danger",
	missing: "danger",
	bug: "bug",
	example: "todo",
	todo: "todo",
	quote: "quote",
	cite: "quote",
};
// Lowercase names that are also Lucide icons stay that icon (a `[!info]` the
// app saved is the plain info icon). Only GitHub's and Obsidian's capitals
// (`[!INFO]`, `[!Info]`) turn these into a preset.
const LUCIDE_TOO = new Set(["info", "check", "bug", "quote", "summary"]);

const isLucideName = (s) => /^[a-z0-9-]+$/.test(s);

/**
 * What a callout's marker (the text between `[!` and `]`) says: its icon and
 * color. Unknown colors are dropped; GitHub and Obsidian names become presets.
 */
export function parseCalloutMarker(raw) {
	const text = String(raw || "").trim();
	const bar = text.lastIndexOf("|");
	let name = bar > 0 ? text.slice(0, bar) : text;
	let color = bar > 0 ? text.slice(bar + 1).toLowerCase() : "";
	if (!validColor(color)) color = "";
	const lower = name.toLowerCase();
	const alias = ALIASES[lower];
	if (alias && (name !== lower || !LUCIDE_TOO.has(lower))) {
		const p = PRESET[alias];
		return { icon: p.icon, color: color || p.color };
	}
	if (!name) name = "pencil";
	return { icon: name, color };
}

/** The text that goes between `[!` and `]`. */
export function calloutMarker(icon, color) {
	const i = icon || "pencil";
	return validColor(color) ? `${i}|${color.toLowerCase()}` : i;
}

/** Whether an icon is drawn from Lucide (else it's an emoji or other text). */
export const isLucideIcon = isLucideName;

/**
 * Turns GitHub's and Obsidian's callouts in a Markdown file into the app's:
 * `> [!WARNING] Careful` becomes `> [!triangle-alert|orange]` with **Careful**
 * as its first line, and the fold marks (`[!tip]-`) are dropped.
 */
export function normalizeCallouts(md) {
	return String(md || "").replace(/^([ \t]*>[ \t]?)\[!([^\]\s]{1,40})\]([+-]?)[ \t]*(.*)$/gm, (line, lead, marker, _fold, title) => {
		const { icon, color } = parseCalloutMarker(marker);
		const head = `${lead}[!${calloutMarker(icon, color)}]`;
		const t = title.trim();
		return t ? `${head}\n${lead.replace(/[ \t]$/, "")} **${t.replace(/^\*\*(.*)\*\*$/, "$1")}**` : head;
	});
}
