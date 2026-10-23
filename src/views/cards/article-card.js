// A link card's face: its cover, title and source.
import { hasCover } from "../../models/note.js";
import { logo } from "../icons/logos.js";
import { imageEl } from "./media.js";

/**
 * The title and where it's from. A web article with a cover shows the cover
 * filling the card, the title on a frosted panel over its foot; Wikipedia and
 * GitHub cards are the title alone (their pictures are inside).
 */
export function articleCardEl(n) {
	const frag = document.createDocumentFragment();
	if (hasCover(n)) {
		const media = document.createElement("div");
		media.className = "card__article-media";
		media.append(imageEl({ src: n.article.image, alt: "" }, "card__article-image"));
		frag.append(media);
	}
	const panel = document.createElement("div");
	panel.className = "card__article-panel";
	const title = document.createElement("h3");
	title.className = "card__article-title";
	title.textContent = n.title || n.article.title;
	title.title = title.textContent; // the whole title, when it's cut short
	const source = document.createElement("p");
	source.className = "card__article-source";
	const r = n.article.recipe;
	// A recipe says how long it takes, next to where it's from.
	const time = r && (r.totalTime || [r.prepTime, r.cookTime].filter(Boolean).join(" + "));
	source.textContent = time ? `${n.article.source} · ${time}` : n.article.source;
	if (n.article.repo) source.insertAdjacentHTML("afterbegin", logo(n.article.repo.host === "Bitbucket" ? "bitbucket" : "github", "card__article-logo"));
	panel.append(title, source);
	frag.append(panel);
	return frag;
}
