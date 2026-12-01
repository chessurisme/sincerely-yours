// Comments on passages: marking them in the card, and the list beside it.
import { isAppComment } from "../../models/duplicates.js";
import { isPin, pinNumber, pinPlace } from "../../models/pins.js";
import { currentReaderNote } from "../../models/reader-session.js";
import { clockTime, shortDate } from "../../utils/format.js";
import { commentLinkHTML } from "../../utils/markdown.js";
import { $, $$, autosize } from "../dom.js";
import { resolveWikilinks } from "../note-links.js";
import { readerBody, readerComments } from "./elements.js";
import { setNotesHint } from "./notes-pane.js";
import { locate, markPassage } from "./passages.js";
import { pinSurface } from "./pins.js";

export const foundComments = new Set(); // ids whose passage is in the card as it reads now

/** Mark every comment's passage in the card, then list them. */
export function paintComments() {
	foundComments.clear();
	const n = currentReaderNote();
	// Pins sit on their pictures (views/reader/pins.js), not on a passage.
	const comments = ((n && n.comments) || []).filter((c) => !isAppComment(c) && !isPin(c));
	if (comments.length) {
		const full = readerBody.textContent;
		const placed = comments.map((c) => ({ c, at: locate(full, c) })).filter((x) => x.at >= 0);
		// Later passages first, so marking one doesn't move the ones before it.
		placed.sort((a, b) => b.at - a.at);
		for (const { c, at } of placed) if (markPassage(at, at + c.quote.length, c.id)) foundComments.add(c.id);
	}
	renderComments();
}

export function commentOrder(n) {
	const comments = (n && n.comments) || [];
	const marks = $$(".comment-mark", readerBody).map((m) => m.dataset.comment);
	const pos = (c) => {
		if (isAppComment(c)) return Infinity;
		const i = marks.indexOf(c.id);
		return i < 0 ? Infinity : i;
	};
	return comments.slice().sort((a, b) => pos(a) - pos(b) || (a.createdAt < b.createdAt ? -1 : 1));
}

function renderCommentLinks(preview, text) {
	if (/[[@:]|www\./i.test(text)) {
		preview.innerHTML = commentLinkHTML(text);
		if (preview.querySelector("a[href]")) {
			resolveWikilinks(preview);
			return true;
		}
	}
	preview.replaceChildren();
	return false;
}

/** Keep the text field for plain comments, and give links a clickable view between edits. */
export function showCommentLinks(text) {
	const row = text.closest(".comment");
	const preview = row.querySelector(".comment__preview");
	const linked = renderCommentLinks(preview, text.value);
	preview.hidden = !linked;
	text.hidden = linked;
	row.querySelector(".comment__edit").hidden = !linked;
}

export function renderComments() {
	const n = currentReaderNote();
	const list = commentOrder(n);
	$("#reader-comments-empty").hidden = list.length > 0;
	readerComments.replaceChildren(
		...list.map((c) => {
			const li = document.createElement("li");
			li.dataset.comment = c.id;
			if (isAppComment(c)) {
				// A note from the app (a bump): its words and when, nothing to edit.
				li.className = "comment comment--app";
				const from = document.createElement("p");
				from.className = "comment__from";
				from.textContent = "Sincerely Yours";
				const text = document.createElement("p");
				text.className = "comment__app-text";
				if (!renderCommentLinks(text, c.text)) text.textContent = c.text;
				const foot = document.createElement("div");
				foot.className = "comment__foot";
				const when = document.createElement("span");
				when.className = "comment__when";
				when.textContent = `${shortDate(c.createdAt)}, ${clockTime(c.createdAt)}`;
				const del = document.createElement("button");
				del.type = "button";
				del.className = "comment__delete";
				del.setAttribute("aria-label", "Delete comment");
				del.title = "Delete comment";
				del.innerHTML = `<svg class="icon icon--16"><use href="#i-trash" /></svg>`;
				foot.append(when, del);
				li.append(from, text, foot);
				return li;
			}
			// A pin's comment says which pin and where, in place of a passage.
			const pinned = isPin(c);
			const found = pinned ? !!pinSurface(c.pin.target) : foundComments.has(c.id);
			li.className = "comment" + (pinned ? " comment--pin" : "") + (found ? "" : " comment--lost");
			const quote = document.createElement("button");
			quote.type = "button";
			quote.className = pinned ? "comment__quote comment__pin" : "comment__quote";
			if (pinned) {
				const num = pinNumber(n, c.id);
				quote.innerHTML = `<span class="comment__pin-num"></span><span></span>`;
				quote.firstElementChild.dataset.num = String(num);
				quote.lastElementChild.textContent = `Pin ${num} · on ${pinPlace(c.pin)}`;
				quote.title = found ? "Show the pin" : "This picture isn't in the card any more";
			} else {
				quote.textContent = c.quote;
				quote.title = found ? "Show the passage" : "This passage isn't in the card any more";
			}
			const text = document.createElement("textarea");
			text.className = "comment__text";
			text.rows = 1;
			text.placeholder = "Write a comment";
			text.value = c.text || "";
			text.setAttribute("aria-label", pinned ? `Comment on pin ${pinNumber(n, c.id)}` : `Comment on “${c.quote.slice(0, 60)}”`);
			const preview = document.createElement("p");
			preview.className = "comment__preview";
			const foot = document.createElement("div");
			foot.className = "comment__foot";
			const when = document.createElement("span");
			when.className = "comment__when";
			when.textContent = `${shortDate(c.updatedAt || c.createdAt)}, ${clockTime(c.updatedAt || c.createdAt)}`;
			const del = document.createElement("button");
			del.type = "button";
			del.className = "comment__delete";
			del.setAttribute("aria-label", "Delete comment");
			del.title = "Delete comment";
			del.innerHTML = `<svg class="icon icon--16"><use href="#i-trash" /></svg>`;
			const edit = document.createElement("button");
			edit.type = "button";
			edit.className = "comment__edit";
			edit.setAttribute("aria-label", "Edit comment");
			edit.title = "Edit comment";
			edit.innerHTML = '<svg class="icon icon--16" aria-hidden="true"><use href="#i-pencil" /></svg>';
			foot.append(when, edit, del);
			li.append(quote, text, preview, foot);
			showCommentLinks(text);
			return li;
		}),
	);
	readerComments.querySelectorAll(".comment__text:not([hidden])").forEach(autosize);
	setNotesHint();
}
