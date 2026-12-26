// A card drawn to read in a pane out of focus (views/panes.js): its face (a
// cover, a video, a canvas…) as on the cards, with nothing in it to tap, then
// its words: a web page's text, or what is written in the card. A click on
// the pane puts it in focus, where the card opens as usual.
import { noted } from "../models/problems.js";
import { activityDay, cardType, isArticle, isWebArticle, webArticleText } from "../models/note.js";
import { TYPE_LABEL } from "../models/card-types.js";
import { cardLink } from "../services/link-cards/links.js";
import { dayLabel } from "../utils/dates.js";
import { markdownToCardHTML } from "../utils/markdown.js";
import { labelCheckbox, tileEl } from "./cards/card.js";
import { resolveWikilinks } from "./note-links.js";

// Kinds of card kept in the app (not a link) whose face is what they are; a
// link card always shows its face. Plain notes show their words only.
const FACE = ["canvas", "video", "audio", "pdf", "image", "gallery", "quote"];
// Kinds whose words are all on the face already.
const FACE_ONLY = ["canvas", "image", "gallery", "quote", "pdf", "audio"];

/** The words read out under the face, as markdown ("" for none). */
function textOf(n, type) {
	if (isWebArticle(n)) return webArticleText(n);
	if (FACE_ONLY.includes(type) || !n.body || cardLink(n.body)) return "";
	return n.body;
}

// Kinds the reader gives a big title (views/reader/content.js: BIG_TITLE); the rest get a small one.
const BIG_TITLE = ["note", "checklist", "article", "wikipedia", "webpage", "recipe"];

/** Draws card `n` into `root` to read. */
export function drawPaneCard(root, n) {
	const type = cardType(n) || "note";
	// The title as the reader sets it for this kind, so it doesn't change size in focus.
	root.classList.toggle("pane-card--small-title", !BIG_TITLE.includes(type));
	root.classList.toggle("pane-card--article", isArticle(n));
	root.classList.toggle("pane-card--picture", type === "image");
	const parts = [];
	const head = document.createElement("header");
	head.className = "pane-card__head";
	const when = document.createElement("p");
	when.className = "pane-card__when";
	when.textContent = [TYPE_LABEL[type] && type !== "note" ? TYPE_LABEL[type] : "", dayLabel(activityDay(n))].filter(Boolean).join(" · ");
	const title = document.createElement("h2");
	title.className = "pane-card__title";
	title.textContent = n.title || (n.article && n.article.title) || "";
	// The reader's date has a chevron (its versions); drawn here too, so nothing shifts in focus.
	when.insertAdjacentHTML("beforeend", '<svg class="icon" aria-hidden="true"><use href="#i-chevron-down"></use></svg>');
	head.append(when);
	if (title.textContent) head.append(title);
	parts.push(head);
	if (n.article || FACE.includes(type)) {
		// Seen, not used: nothing in the face answers a tap.
		const face = document.createElement("div");
		face.className = "pane-card__face";
		face.inert = true;
		face.append(tileEl(n));
		parts.push(face);
	}
	const md = textOf(n, type);
	if (md) {
		const body = document.createElement("div");
		body.className = "card__body reader__body pane-card__body";
		body.innerHTML = markdownToCardHTML(md);
		body.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
			cb.disabled = true;
			labelCheckbox(cb);
		});
		body.querySelectorAll("img").forEach((img) => (img.draggable = false));
		resolveWikilinks(body);
		// A canvas kept in the note is drawn in place of its code, as in the reader.
		if (body.querySelector("pre > code.language-mermaid")) import("./canvas/inline-canvas.js").then((m) => m.drawCanvasBlocks(body)).catch(noted("A canvas in a card could not be drawn", { part: "Canvas" }));
		parts.push(body);
	}
	root.replaceChildren(...parts);
	if (root.dataset.id !== n.id) root.scrollTop = 0;
	root.dataset.id = n.id;
}
