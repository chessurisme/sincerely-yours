// How a card looks through the Extensions API (an "object"), and finding
// cards by a query. Shared by api/v1.js and api/mcp.js. Pure: it is handed
// the cards and returns plain data.
import { boxHas, cleanTag } from "../src/models/api-ops.js";
import { cardType } from "../src/models/note.js";
import { withoutDataImages } from "../src/utils/data-images.js";

const EXCERPT = 280;

// A card's words without pasted pictures' pixels, worked out once per card
// (an unchanged card is the same object from one request to the next).
const texts = new WeakMap();
function textOf(n) {
	let t = texts.get(n);
	if (!t) {
		const a = n.article || {};
		const body = withoutDataImages(n.body || "");
		const title = n.title || a.title || "";
		t = {
			body,
			title,
			lowTitle: title.toLowerCase(),
			low: [title, body, a.url || "", a.description || "", a.summary || "", a.source || "", (n.tags || []).join(" ")].join("\n").toLowerCase(),
		};
		texts.set(n, t);
	}
	return t;
}

function titleOf(n) {
	const t = textOf(n);
	if (t.title) return t.title;
	const line = t.body.split("\n").find((l) => l.trim()) || "";
	return line.replace(/^#+\s*/, "").trim().slice(0, 120);
}

const domainOf = (url) => {
	try {
		return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
	} catch (_) {
		return "";
	}
};

/**
 * A card as the API gives it.
 * @param {object} n The note.
 * @param {object[]} boxes Every box, to say which spaces hold it.
 * @param {{ content?: boolean, deleted?: string }} [opts]
 */
export function toObject(n, boxes, { content = false, deleted = "" } = {}) {
	const t = textOf(n);
	const a = n.article;
	const summary = a ? a.summary || a.description || "" : "";
	return {
		id: n.id,
		type: cardType(n),
		title: titleOf(n),
		...(summary ? { summary } : {}),
		excerpt: t.body.replace(/\s+/g, " ").trim().slice(0, EXCERPT),
		...(content ? { content: { type: "text/markdown", body: t.body } } : {}),
		...(a && a.url ? { source: { url: a.url } } : {}),
		tags: (n.tags || []).map((name) => ({ name })),
		spaces: boxes.filter((b) => boxHas(b, n)).map((b) => ({ id: b.id })),
		completed: !!n.doneAt,
		...(n.pinnedAt ? { pinned: n.pinnedAt } : {}),
		created: n.createdAt,
		modified: n.updatedAt || n.createdAt,
		...(deleted ? { deleted } : {}),
	};
}

/** A box as the API gives it (a "space"); `notes` to list what's in it. */
export function toSpace(b, notes) {
	return {
		id: b.id,
		name: b.name,
		...(b.tag ? { tag: b.tag } : {}),
		created: b.createdAt,
		modified: b.updatedAt,
		...(notes ? { objects: notes.filter((n) => boxHas(b, n)).map((n) => ({ id: n.id })) } : {}),
	};
}

/** Every tag in use: [{ name, count, modified }], the most recently used first. */
export function tagList(notes) {
	const tags = new Map();
	for (const n of notes) {
		for (const name of n.tags || []) {
			const cur = tags.get(name) || { name, count: 0, modified: "" };
			cur.count++;
			if ((n.updatedAt || "") > cur.modified) cur.modified = n.updatedAt || "";
			tags.set(name, cur);
		}
	}
	return [...tags.values()].sort((a, b) => (a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : a.name.localeCompare(b.name)));
}

/* ---- the query language ------------------------------------------------------
   Words, "exact phrases", -not, field:value, and || between choices (the docs'
   Search page). A query is a list of choices; a card matches when every part
   of any one choice does. */

const FIELDS = ["tag", "type", "title", "domain", "completed", "pinned", "space", "created", "modified"];

/** "2026", "2026-03", "2026-03-01" or "2026-03-01T04:15:00Z/P7D" as [from, to) in ISO; null when it isn't one. */
export function dateRange(value) {
	const period = /^(.+)\/P(\d{1,4})D$/i.exec(value);
	if (period) {
		const start = Date.parse(period[1]);
		if (isNaN(start)) return null;
		return [new Date(start).toISOString(), new Date(start + Number(period[2]) * 86400000).toISOString()];
	}
	const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(value);
	if (!m) return null;
	const y = Number(m[1]);
	const mo = m[2] ? Number(m[2]) - 1 : 0;
	const d = m[3] ? Number(m[3]) : 1;
	const from = Date.UTC(y, mo, d);
	const to = m[3] ? Date.UTC(y, mo, d + 1) : m[2] ? Date.UTC(y, mo + 1, 1) : Date.UTC(y + 1, 0, 1);
	if (isNaN(from) || isNaN(to)) return null;
	return [new Date(from).toISOString(), new Date(to).toISOString()];
}

/** A query as choices of parts: [[{ not, field, value }]]. */
export function parseQuery(q) {
	const choices = [[]];
	const re = /\s*(\|\||&&|(-)?(?:([a-z]+):)?(?:"([^"]*)"|(\S+)))/gi;
	let m;
	while ((m = re.exec(String(q || "").slice(0, 1000)))) {
		if (m[1] === "||") {
			choices.push([]);
			continue;
		}
		if (m[1] === "&&") continue;
		let field = (m[3] || "").toLowerCase();
		let value = m[4] !== undefined ? m[4] : m[5];
		// "http://…" and other words with a colon are words, not fields.
		if (field && !FIELDS.includes(field)) {
			value = `${m[3]}:${value}`;
			field = "";
		}
		value = value.toLowerCase();
		// A prefix (des*) matches as the word does: parts of words always match.
		if (!field && m[4] === undefined) value = value.replace(/\*+$/, "");
		if (value) choices[choices.length - 1].push({ not: !!m[2], field, value });
	}
	return choices.filter((c) => c.length);
}

function partScore(n, boxes, { field, value }) {
	const t = textOf(n);
	switch (field) {
		case "tag":
			return (n.tags || []).includes(cleanTag(value)) ? 2 : 0;
		case "type":
			return cardType(n) === value ? 1 : 0;
		case "title":
			return t.lowTitle.includes(value) ? 3 : 0;
		case "domain": {
			const d = n.article ? domainOf(n.article.url) : "";
			return d && (d === value || d.endsWith(`.${value}`)) ? 1 : 0;
		}
		case "completed":
			return String(!!n.doneAt) === value ? 1 : 0;
		case "pinned":
			return String(!!n.pinnedAt) === value ? 1 : 0;
		case "space":
			return boxes.some((b) => (b.id.toLowerCase() === value || b.name.toLowerCase() === value) && boxHas(b, n)) ? 1 : 0;
		case "created":
		case "modified": {
			const range = dateRange(value.toUpperCase());
			const at = field === "created" ? n.createdAt : n.updatedAt || n.createdAt;
			return range && at >= range[0] && at < range[1] ? 1 : 0;
		}
		default:
			if (!t.low.includes(value)) return 0;
			return 1 + (t.lowTitle.includes(value) ? 3 : 0) + ((n.tags || []).includes(value) ? 2 : 0);
	}
}

/**
 * The cards a query finds, best first: [{ note, score }] with scores from 0 to 1.
 * An empty query finds nothing.
 */
export function search(notes, boxes, q) {
	const choices = parseQuery(q);
	if (!choices.length) return [];
	const out = [];
	for (const n of notes) {
		let best = 0;
		for (const parts of choices) {
			let score = 0;
			let ok = true;
			for (const p of parts) {
				const s = partScore(n, boxes, p);
				if (p.not ? s > 0 : s === 0) {
					ok = false;
					break;
				}
				if (!p.not) score += s;
			}
			// A choice made only of "not" parts still matches, weakly.
			if (ok) best = Math.max(best, score || 0.5);
		}
		if (best) out.push({ note: n, score: best });
	}
	const top = out.reduce((m, r) => Math.max(m, r.score), 0) || 1;
	// Equal scores: the newest first.
	return out
		.map((r) => ({ note: r.note, score: Math.round((r.score / top) * 100) / 100 }))
		.sort((a, b) => b.score - a.score || (a.note.createdAt < b.note.createdAt ? 1 : -1));
}

/** The address of a link saved before, so saving it again finds the same card. */
export function sameLink(notes, url) {
	const key = (u) => String(u || "").replace(/^https?:\/\/(www\.)?/i, "").replace(/[/#?]+$/, "").toLowerCase();
	const want = key(url);
	if (!want) return null;
	return notes.find((n) => (n.article && (key(n.article.url) === want || key(n.article.link) === want)) || (!n.article && key(n.body.trim()) === want)) || null;
}
