// The search's suggestions: under the box while it's in use, the kinds of card
// there are (Images, Articles, Notes…, each with its icon) and then the tags,
// as one row of chips to search by (controllers/search-suggestions.js).
import { filterChip } from "../../models/search-filters.js";
import { TYPE_LABEL, typeIcon, typeNamed } from "../../models/card-types.js";
import { $ } from "../dom.js";
import { stagger } from "../../utils/motion.js";

export const suggestPanel = $("#search-suggest");

// The kinds of card as a shelf would name them: plural.
const PLURAL = { wikipedia: "Wikipedia", listing: "Real Estate", tv: "TV Shows", ted: "TED", hn: "Hacker News", stack: "Stack Exchange", code: "Code", job: "Job Posts", "ai-chat": "AI Chats", reddit: "Reddit Threads", "substack-note": "Substack Notes", music: "Music", movies: "Movies", repo: "Repositories", gallery: "Galleries", audio: "Audio", pdf: "Documents", checklist: "Checklists", canvas: "Canvases" };
export const typePlural = (t) => PLURAL[t] || `${TYPE_LABEL[t]}s`;

// The mood meter's colors, as dots on the chips (config/emotions.js: MOODS).
const MOOD_DOT = { yellow: "#e0a800", green: "#4f9d69", blue: "#3f78c8", red: "#d0553f" };

function chip(cls, label, iconHTML, data) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = `suggest-chip ${cls}`;
	b.innerHTML = `${iconHTML}<span></span>`;
	b.lastElementChild.textContent = label;
	Object.assign(b.dataset, data);
	return b;
}

// The finer filters, said in words ("on:last-week" reads "Last week").
const OP_WORDS = { is: { done: "Done", unread: "Not done yet", pinned: "Pinned", link: "Links", mine: "Written by you", untagged: "No tags", unlisted: "In no Index", unboxed: "In no Index", main: "No nested cards", nested: "Nested cards", lost: "Lost cards" } };
const spoken = (s) => s.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

/**
 * A search made before, as a chip that reads the way it looks in the box:
 * "type:article #travel rome" shows the Articles icon and word, the tag with
 * its hash, then the words typed. Never the raw "type:article".
 */
function recentChip(q) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "suggest-chip suggest-chip--recent";
	b.dataset.suggestRecent = q;
	b.setAttribute("aria-label", `Search again: ${q}`);
	const part = (html, text, cls = "") => {
		const s = document.createElement("span");
		s.className = `suggest-chip__part ${cls}`.trim();
		s.innerHTML = `${html}<span></span>`;
		s.lastElementChild.textContent = text;
		b.append(s);
	};
	const words = [];
	const flush = () => {
		if (words.length) part("", short(words.join(" ")), "suggest-chip__part--words");
		words.length = 0;
	};
	let rich = false;
	for (const w of q.split(/\s+/).filter(Boolean)) {
		const op = /^([a-z]+):(.+)$/i.exec(w);
		const type = op && op[1].toLowerCase() === "type" ? typeNamed(op[2]) : "";
		if (type) {
			flush();
			part(typeIcon(type, "suggest-chip__icon"), typePlural(type));
		} else if (/^#[^\s#]+$/.test(w)) {
			flush();
			part(`<span class="suggest-chip__hash" aria-hidden="true">#</span>`, w.slice(1));
		} else if (op && op[1].toLowerCase() === "mood") {
			flush();
			part(MOOD_DOT[op[2].toLowerCase()] ? dot(MOOD_DOT[op[2].toLowerCase()]) : "", `Feeling ${op[2].replace(/-/g, " ")}`);
		} else if (op && /^(on|date|saved|when|before|after|since|until|color|colour|is|in|index|box|shelf|from|site|source|has)$/i.test(op[1])) {
			flush();
			const k = op[1].toLowerCase();
			const v = op[2].toLowerCase();
			const text = k === "is" ? OP_WORDS.is[v] || spoken(v) : k === "has" ? `Has a ${v}` : ["from", "site", "source"].includes(k) ? `From ${spoken(v)}` : ["in", "index", "box", "shelf"].includes(k) ? `In ${spoken(v)}` : ["before", "after", "since", "until"].includes(k) ? `${spoken(k)} ${spoken(v).toLowerCase()}` : spoken(v);
			part("", text);
		} else if (op && filterChip(w)) {
			flush();
			part("", filterChip(w).label);
		} else {
			words.push(w);
			continue;
		}
		rich = true;
	}
	flush();
	// Plain words alone keep the clock that says "searched before".
	if (!rich) b.insertAdjacentHTML("afterbegin", icon("i-history"));
	return b;
}

function row(label, chips) {
	const box = document.createElement("div");
	box.className = "search-suggest__row";
	box.setAttribute("role", "group");
	box.setAttribute("aria-label", label);
	box.append(...chips);
	return box;
}

const icon = (id) => `<svg class="icon icon--16 suggest-chip__icon" aria-hidden="true"><use href="#${id}"/></svg>`;
const dot = (css) => `<span class="suggest-chip__dot" aria-hidden="true" style="background:${css}"></span>`;
const short = (s, n = 30) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Shows the chips under the search box; hides the panel when there are none.
 * `types` (card types), `tags` and `moods` ({ value, label, color }) as
 * before; `pages`: the app's own tools ({ label, icon, page | action });
 * and in `more`:
 *   recents  searches made before, to run again
 *   cards    { id, label, type }: cards whose name is being typed, to open
 *   values   { fill, label, color? }: what can follow "on:", "color:", "is:"…
 *   filters  { insert, label }: the finer ways to search, to start one
 *   panel    where the row goes: Home's by default
 */
export function fillSuggestions(types, tags, pages = [], moods = [], more = {}) {
	const { recents = [], cards = [], values = [], filters = [], panel = suggestPanel } = more;
	const rows = [];
	if (pages.length) rows.push(row("Open a page", pages.map((p) => chip("suggest-chip--page", p.label, icon(p.icon), p.action ? { suggestAction: p.action } : { suggestPage: p.page }))));
	if (values.length) rows.push(row("Choices", values.map((v) => chip("suggest-chip--value", v.label, v.color ? dot(v.color) : "", { suggestFill: v.fill }))));
	if (recents.length) rows.push(row("Recent searches", recents.map(recentChip)));
	if (cards.length) rows.push(row("Cards", cards.map((c) => chip("suggest-chip--card", short(c.label, 34), typeIcon(c.type, "suggest-chip__icon"), { suggestCard: c.id }))));
	if (types.length) rows.push(row("Kinds of card", types.map((t) => chip("suggest-chip--type", typePlural(t), typeIcon(t, "suggest-chip__icon"), { suggestType: t }))));
	if (tags.length) rows.push(row("Tags", tags.map((t) => chip("suggest-chip--tag", t, `<span class="suggest-chip__hash" aria-hidden="true">#</span>`, { suggestTag: t }))));
	if (moods.length) rows.push(row("Moods", moods.map((m) => chip("suggest-chip--mood", m.label, m.color ? `<span class="suggest-chip__dot" aria-hidden="true" style="background:${MOOD_DOT[m.color]}"></span>` : "", { suggestMood: m.value }))));
	if (filters.length) rows.push(row("Search by", filters.map((f) => chip("suggest-chip--filter", f.label, "", { suggestInsert: f.insert }))));
	const opening = panel.hidden;
	panel.replaceChildren(...rows);
	panel.scrollLeft = 0;
	panel.hidden = !rows.length;
	if (opening && rows.length) stagger(panel);
}

export function hideSuggestions() {
	suggestPanel.hidden = true;
}
