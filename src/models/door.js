// The doorway: what home says over its search box, and the themes found in
// what's saved. No DOM, so it can be tested on its own. (Surprise Me's picks
// are in models/surprise.js.)

// ── The phrase over the search box ─────────────────────────────────────────
//
// One per visit (a session), picked for the time of day. "{name}" is the
// person's first name; phrases that need it are left out when there's none.
const ALWAYS = ["Sincerely Yours", "Sincerely, {name}", "Dear {name},", "Yours, as ever"];
const BY_TIME = {
	// 5–11
	morning: ["Coffee & {name}", "Good morning, {name}", "A fresh page", "Morning pages", "First light, first line"],
	// 11–14
	noon: ["Lunch & a line", "Midday, {name}", "A note between things", "Pause & {name}"],
	// 14–18
	afternoon: ["Tea & {name}", "A slow afternoon", "Afternoon, {name}", "Something worth keeping"],
	// 18–22
	evening: ["Good evening, {name}", "Dusk & {name}", "How was today?", "The day, in a line"],
	// 22–5
	night: ["Moonlight & {name}", "Still up, {name}?", "Night thoughts", "Before you sleep", "Quiet hours"],
};

/** The part of the day an hour (0–23) is in. */
export function partOfDay(hour) {
	if (hour >= 5 && hour < 11) return "morning";
	if (hour >= 11 && hour < 14) return "noon";
	if (hour >= 14 && hour < 18) return "afternoon";
	if (hour >= 18 && hour < 22) return "evening";
	return "night";
}

/** The first word of a name, for a greeting. */
const firstName = (name) => ((name || "").trim().split(/\s+/)[0] || "").slice(0, 24);

/**
 * A phrase for now. `rand` (0–1) picks it, so a session can keep its own.
 * @param {{ name?: string, hour?: number, rand?: number }} [o]
 */
export function doorPhrase({ name = "", hour = new Date().getHours(), rand = Math.random() } = {}) {
	const who = firstName(name);
	const pool = [...BY_TIME[partOfDay(hour)], ...ALWAYS].filter((p) => who || !p.includes("{name}"));
	const pick = pool[Math.min(pool.length - 1, Math.floor(rand * pool.length))];
	return pick.replace("{name}", who);
}

// ── Themes ─────────────────────────────────────────────────────────────────
//
// Groups worth a look, found in what's saved: a tag many cards share, a kind
// of card, a feeling, a month, a place links come from. Shown on the thread
// once there are THEME_MIN_CARDS cards (views/thread/themes.js); a tap
// searches for the group, and from there it can be made a box on the shelf.

export const THEME_MIN_CARDS = 50;
/** A group needs this many cards to be offered. */
const THEME_MIN = 4;
const THEMES_SHOWN = 6;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * @param {object[]} notes
 * @param {{ rand?: () => number, typeOf?: (n: object) => string, typeLabel?: (t: string) => string, emotionsOf?: (n: object) => string[], coverOf?: (n: object) => string, taken?: Set<string> }} [o]
 *   `taken`: names of boxes there already are (lowercase), left out.
 * @returns {{ key: string, label: string, query: string, count: number, cover: string, ids: string[] }[]}
 */
export function findThemes(notes, { rand = Math.random, typeOf = () => "", typeLabel = (t) => t, emotionsOf = () => [], coverOf = () => "", taken = new Set() } = {}) {
	if (notes.length < THEME_MIN_CARDS) return [];
	const groups = new Map();
	const add = (key, label, query, n) => {
		let g = groups.get(key);
		if (!g) groups.set(key, (g = { key, label, query, notes: [] }));
		g.notes.push(n);
	};
	for (const n of notes) {
		for (const t of n.tags || []) add(`tag:${t}`, cap(t), `#${t.replace(/\s+/g, "-")}`, n);
		const type = typeOf(n);
		if (type && type !== "note") add(`type:${type}`, typeLabel(type), `type:${type}`, n);
		for (const e of emotionsOf(n).slice(0, 1)) add(`mood:${e}`, `Feeling ${e}`, `mood:${e.replace(/\s+/g, "-")}`, n);
		if (n.article && n.article.source && n.article.kind === "web") add(`from:${n.article.source}`, `From ${n.article.source}`, `from:${n.article.source.toLowerCase().split(/\s+/)[0]}`, n);
		if (typeof n.dayKey === "string") {
			const [y, m] = n.dayKey.split("-");
			add(`on:${y}-${m}`, `${MONTHS[Number(m) - 1]} ${y}`, `on:${y}-${m}`, n);
		}
	}
	// Big enough to be a group, small enough to be a theme (not "everything").
	const ok = [...groups.values()].filter((g) => g.notes.length >= THEME_MIN && g.notes.length <= notes.length * 0.6 && !taken.has(g.label.toLowerCase()));
	// A mix: no more than two of one sort (two tags, two months…), picked at random.
	const out = [];
	const sorts = new Map();
	const hat = ok.slice();
	while (hat.length && out.length < THEMES_SHOWN) {
		const g = hat.splice(Math.floor(rand() * hat.length), 1)[0];
		const sort = g.key.split(":")[0];
		if ((sorts.get(sort) || 0) >= 2) continue;
		sorts.set(sort, (sorts.get(sort) || 0) + 1);
		const withCover = g.notes.find((n) => coverOf(n));
		out.push({ key: g.key, label: g.label, query: g.query, count: g.notes.length, cover: withCover ? coverOf(withCover) : "", ids: g.notes.map((n) => n.id) });
	}
	return out;
}

