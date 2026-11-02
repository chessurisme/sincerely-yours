// A Substack Note's card: an orange rule along the top, the note's words,
// its pictures (one wide, or two to a row), and "by" its author at the foot.
// Its name sits under the card, like a video's.
import { cardText } from "../../utils/format.js";
import { markdownToCardHTML } from "../../utils/markdown.js";
import { imageEl } from "./media.js";

// At most this many pictures on the card; the rest are in the reader.
const MAX_PICTURES = 6;

export function substackNoteCardEl(n) {
	const a = n.article;
	const p = a.post || {};
	const wrap = document.createElement("div");
	wrap.className = "card__snote";

	const md = cardText(p.text);
	if (md) {
		const text = document.createElement("div");
		text.className = "card__snote-text";
		text.innerHTML = markdownToCardHTML(md);
		text.querySelectorAll("a[href]").forEach((link) => {
			link.target = "_blank";
			link.rel = "noopener noreferrer";
		});
		wrap.append(text);
	}

	const pics = (Array.isArray(p.images) ? p.images : []).filter((x) => x && /^(?:https:\/\/|data:image\/)/i.test(x.src || ""));
	if (pics.length) {
		const grid = document.createElement("div");
		grid.className = `card__snote-pics${pics.length === 1 ? " card__snote-pics--one" : ""}`;
		// The lead picture kept in the note (offline) stands in for the first one.
		const first = /^data:image\//.test(a.image || "") ? a.image : "";
		pics.slice(0, MAX_PICTURES).forEach((x, i) => {
			const src = i === 0 && first ? first : x.src.replace(/\/w_\d+,/, "/w_600,");
			grid.append(imageEl({ src, alt: "" }, "card__snote-pic"));
		});
		if (pics.length > MAX_PICTURES) {
			const more = document.createElement("span");
			more.className = "card__snote-more";
			more.textContent = `+${pics.length - MAX_PICTURES}`;
			grid.lastElementChild.after(more);
		}
		wrap.append(grid);
	}

	const who = cardText(p.author) || cardText(a.byline);
	if (who) {
		const by = document.createElement("p");
		by.className = "card__snote-by";
		by.textContent = `by ${who}`;
		wrap.append(by);
	}
	return wrap;
}
