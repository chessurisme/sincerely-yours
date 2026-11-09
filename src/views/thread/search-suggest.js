// The search's suggestions: under the box while it's in use, the kinds of card
// there are (Images, Articles, Notes…, each with its icon) and then the tags,
// as one row of chips to search by (controllers/search-suggestions.js).
import { TYPE_LABEL, typeIcon } from "../../models/card-types.js";
import { $ } from "../dom.js";
import { stagger } from "../../utils/motion.js";

export const suggestPanel = $("#search-suggest");

// The kinds of card as a shelf would name them: plural.
const PLURAL = { "ai-chat": "AI Chats", reddit: "Reddit Threads", "substack-note": "Substack Notes", music: "Music", movies: "Movies", repo: "Repositories", gallery: "Galleries", audio: "Audio", pdf: "Documents", checklist: "Checklists", canvas: "Canvases" };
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

function row(label, chips) {
	const box = document.createElement("div");
	box.className = "search-suggest__row";
	box.setAttribute("role", "group");
	box.setAttribute("aria-label", label);
	box.append(...chips);
	return box;
}

/** Shows `types` (card types), `tags` and `moods` ({ value, label, color }) as chips; hides the panel when there are none. */
export function fillSuggestions(types, tags, pages = [], moods = []) {
	const rows = [];
	if (pages.length) rows.push(row("Open a page", pages.map((p) => chip("suggest-chip--page", p.label, `<svg class="icon icon--16 suggest-chip__icon" aria-hidden="true"><use href="#${p.icon}"/></svg>`, { suggestPage: p.page }))));
	if (types.length) rows.push(row("Kinds of card", types.map((t) => chip("suggest-chip--type", typePlural(t), typeIcon(t, "suggest-chip__icon"), { suggestType: t }))));
	if (tags.length) rows.push(row("Tags", tags.map((t) => chip("suggest-chip--tag", t, `<span class="suggest-chip__hash" aria-hidden="true">#</span>`, { suggestTag: t }))));
	if (moods.length) rows.push(row("Moods", moods.map((m) => chip("suggest-chip--mood", m.label, m.color ? `<span class="suggest-chip__dot" aria-hidden="true" style="background:${MOOD_DOT[m.color]}"></span>` : "", { suggestMood: m.value }))));
	const opening = suggestPanel.hidden;
	suggestPanel.replaceChildren(...rows);
	suggestPanel.scrollLeft = 0;
	suggestPanel.hidden = !rows.length;
	if (opening && rows.length) stagger(suggestPanel);
}

export function hideSuggestions() {
	suggestPanel.hidden = true;
}
