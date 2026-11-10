// Conversations.
//
// A Reddit thread reads as bubbles: the post on the right, the comments on
// the left beside the logo. An AI chat reads like Claude's: the questions in
// bubbles on the right, the answers as plain text under the chatbot's logo,
// all of it shown. In a Reddit thread the first few show and the rest are a
// tap away, and a long comment folds until it's opened.
import { conversationMessages } from "../../models/note.js";
import { escapeHTML } from "../../utils/html.js";
import { markdownToCardHTML } from "../../utils/markdown.js";
import { conversationLogo } from "../cards/conversation-card.js";

const CONVO_FIRST = 6;

export function conversationEl(n) {
	const a = n.article;
	const msgs = conversationMessages(n);
	// An AI chat reads like Claude's: only what was asked is a bubble; the
	// answers are plain text across the page, under the chatbot's logo, and
	// the whole chat shows, nothing folded.
	const ai = a.type === "ai-chat";
	const wrap = document.createElement("div");
	wrap.className = `convo${ai ? " convo--ai" : ""}`;
	const rows = msgs.map((m, i) => {
		const mine = m.role === "user" || m.role === "op";
		const row = document.createElement("div");
		row.className = `convo__row convo__row--${mine ? "mine" : "theirs"}`;
		row.hidden = !ai && i >= CONVO_FIRST;
		if (!mine) {
			const face = document.createElement("span");
			face.className = "convo__face";
			face.innerHTML = conversationLogo(a, "convo__logo");
			row.append(face);
		}
		const col = document.createElement("div");
		col.className = "convo__col";
		if (m.author && ["reddit", "hn", "stack"].includes(a.type)) {
			const who = document.createElement("p");
			who.className = "convo__who";
			who.textContent = `${a.type === "reddit" ? "u/" : ""}${m.author}${m.role === "op" ? (a.type === "stack" ? " · Question" : " · Original post") : m.note ? ` · ${m.note}` : ""}`;
			col.append(who);
		}
		const bubble = document.createElement("div");
		bubble.className = "convo__bubble";
		const content = document.createElement("div");
		content.className = "convo__text";
		content.innerHTML = m.text.trim() ? markdownToCardHTML(m.text) : `<p>${escapeHTML(a.title)}</p>`;
		content.querySelectorAll("img").forEach((img) => (img.draggable = false));
		bubble.append(content);
		col.append(bubble);
		row.append(col);
		return row;
	});
	wrap.append(...rows);
	if (ai) return wrap;
	if (msgs.length > CONVO_FIRST) {
		const more = document.createElement("button");
		more.type = "button";
		more.className = "convo__all";
		more.textContent = `Show all ${msgs.length} messages`;
		more.addEventListener("click", () => {
			rows.forEach((r) => (r.hidden = false));
			more.remove();
			requestAnimationFrame(() => foldLong(wrap));
		});
		wrap.append(more);
	}
	requestAnimationFrame(() => foldLong(wrap));
	return wrap;
}

/** Long messages fold to a few lines, with "More" to open them. */
function foldLong(wrap) {
	wrap.querySelectorAll(".convo__row:not([hidden]) .convo__bubble:not([data-folded])").forEach((b) => {
		b.dataset.folded = "";
		const text = b.querySelector(".convo__text");
		if (text.scrollHeight <= 360) return;
		b.classList.add("convo__bubble--folded");
		const more = document.createElement("button");
		more.type = "button";
		more.className = "convo__more";
		more.textContent = "More";
		more.setAttribute("aria-expanded", "false");
		more.addEventListener("click", () => {
			const open = b.classList.toggle("convo__bubble--folded") === false;
			more.textContent = open ? "Less" : "More";
			more.setAttribute("aria-expanded", String(open));
		});
		b.append(more);
	});
}
