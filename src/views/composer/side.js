// The card beside the Notepad (split): drawn to read, never to open. Its face
// (a cover, a video, a canvas…) shows as on the cards, with nothing in it to
// tap, then its words: a web page's text, or what is written in the card.
import { linkName, noteLabel } from "../../models/note-links.js";
import { activityDay, byActivity, cardType, isWebArticle, webArticleText } from "../../models/note.js";
import { TYPE_LABEL } from "../../models/card-types.js";
import { cardLink } from "../../services/link-cards/links.js";
import { dayLabel } from "../../utils/dates.js";
import { markdownToCardHTML } from "../../utils/markdown.js";
import { labelCheckbox, tileEl } from "../cards/card.js";
import { resolveWikilinks } from "../note-links.js";

// Kinds of card kept in the app (not a link) whose face is what they are; a
// link card always shows its face. Plain notes show their words only.
const FACE = ["canvas", "video", "audio", "pdf", "image", "gallery", "quote"];
// Kinds whose words are all on the face already.
const FACE_ONLY = ["canvas", "image", "gallery", "quote", "pdf", "audio"];

const card = () => document.getElementById("editor-side-card");

/** The words the pane reads out under the face, as markdown ("" for none). */
function textOf(n, type) {
	if (isWebArticle(n)) return webArticleText(n);
	if (FACE_ONLY.includes(type) || !n.body || cardLink(n.body)) return "";
	return n.body;
}

/** Draws `n` in the pane; `null` says no card is chosen yet. */
export function drawSideCard(n) {
	const root = card();
	if (!n) {
		const empty = document.createElement("p");
		empty.className = "editor__side-empty";
		empty.textContent = "Choose a card to read while you write.";
		root.replaceChildren(empty);
		root.removeAttribute("data-id");
		return;
	}
	const type = cardType(n) || "note";
	const parts = [];
	const head = document.createElement("header");
	head.className = "editor__side-card-head";
	const when = document.createElement("p");
	when.className = "editor__side-when";
	when.textContent = [TYPE_LABEL[type] && type !== "note" ? TYPE_LABEL[type] : "", dayLabel(activityDay(n))].filter(Boolean).join(" · ");
	const title = document.createElement("h2");
	title.className = "editor__side-title";
	title.textContent = n.title || (n.article && n.article.title) || "";
	head.append(when);
	if (title.textContent) head.append(title);
	parts.push(head);
	if (n.article || FACE.includes(type)) {
		// Seen, not used: nothing in the face answers a tap (it never opens the card).
		const face = document.createElement("div");
		face.className = "editor__side-face";
		face.inert = true;
		face.append(tileEl(n));
		parts.push(face);
	}
	const md = textOf(n, type);
	if (md) {
		const body = document.createElement("div");
		body.className = "card__body reader__body editor__side-body";
		body.innerHTML = markdownToCardHTML(md);
		body.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
			cb.disabled = true;
			labelCheckbox(cb);
		});
		body.querySelectorAll("img").forEach((img) => (img.draggable = false));
		resolveWikilinks(body);
		// A canvas kept in the note is drawn in place of its code, as in the reader.
		if (body.querySelector("pre > code.language-mermaid")) import("../canvas/inline-canvas.js").then((m) => m.drawCanvasBlocks(body)).catch(() => {});
		parts.push(body);
	}
	root.replaceChildren(...parts);
	if (root.dataset.id !== n.id) root.scrollTop = 0;
	root.dataset.id = n.id;
}

/** The cards to choose from: the ones `found` holds, at most `max`, the latest first. */
export function drawSideResults(found, shownId, max = 40) {
	const list = document.getElementById("editor-side-results");
	const cards = found.slice().sort(byActivity).slice(0, max);
	if (!cards.length) {
		const li = document.createElement("li");
		li.className = "editor__side-none";
		li.textContent = "No cards match";
		list.replaceChildren(li);
		return;
	}
	list.replaceChildren(
		...cards.map((n) => {
			const li = document.createElement("li");
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "editor__side-result";
			btn.dataset.sideId = n.id;
			if (n.id === shownId) btn.setAttribute("aria-current", "true");
			const name = document.createElement("span");
			name.className = "editor__side-result-name";
			name.textContent = noteLabel(n) || linkName(n);
			const meta = document.createElement("span");
			meta.className = "editor__side-result-meta";
			const type = cardType(n);
			meta.textContent = [TYPE_LABEL[type] && type !== "note" ? TYPE_LABEL[type] : "", dayLabel(activityDay(n))].filter(Boolean).join(" · ");
			btn.append(name, meta);
			li.append(btn);
			return li;
		}),
	);
}
