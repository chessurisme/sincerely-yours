// Conversations.
//
// An AI chat or a Reddit thread reads as bubbles: what was asked (or the
// post) on the right, the answers and comments on the left beside the
// service's logo. The first few show; the rest are a tap away. A long
// message folds until it's opened.
import { conversationMessages } from "../../models/note.js";
import { escapeHTML } from "../../utils/html.js";
import { markdownToCardHTML } from "../../utils/markdown.js";
import { conversationLogo } from "../cards/conversation-card.js";

const CONVO_FIRST = 6;

export function conversationEl(n) {
	const a = n.article;
	const msgs = conversationMessages(n);
	const wrap = document.createElement("div");
	wrap.className = "convo";
	const rows = msgs.map((m, i) => {
		const mine = m.role === "user" || m.role === "op";
		const row = document.createElement("div");
		row.className = `convo__row convo__row--${mine ? "mine" : "theirs"}`;
		row.hidden = i >= CONVO_FIRST;
		if (!mine) {
			const face = document.createElement("span");
			face.className = "convo__face";
			face.innerHTML = conversationLogo(a, "convo__logo");
			row.append(face);
		}
		const col = document.createElement("div");
		col.className = "convo__col";
		if (m.author && a.type === "reddit") {
			const who = document.createElement("p");
			who.className = "convo__who";
			who.textContent = `u/${m.author}${m.role === "op" ? " · Original post" : ""}`;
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
