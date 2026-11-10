// A link card's face: its cover, title and source.
import { hasCover } from "../../models/note.js";
import { logo } from "../icons/logos.js";
import { imageEl } from "./media.js";

/**
 * The title and where it's from. A web article with a cover shows the whole
 * cover at its own shape, the title on a panel under it (never over the
 * picture); Wikipedia and GitHub cards are the title alone (their pictures
 * are inside).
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
	// Only where it's from: a recipe's time is inside, with its ingredients.
	source.textContent = n.article.source;
	// GitHub's mark for a repository there (and a gist), Bitbucket's for its own; GitLab goes by name.
	const host = n.article.repo && n.article.repo.host;
	if (host && host !== "GitLab") source.insertAdjacentHTML("afterbegin", logo(host === "Bitbucket" ? "bitbucket" : "github", "card__article-logo"));
	// A Wikipedia entry's picture, small in the corner of its card.
	if (n.article.kind === "wikipedia" && /^https:\/\//.test(n.article.image || "")) panel.append(imageEl({ src: n.article.image, alt: "" }, "card__wiki-thumb"));
	panel.append(title);
	// Why it's worth opening, in a line (the AI's, for links saved since it began writing them).
	// Not on a Wikipedia card: an encyclopedia entry is its name alone.
	if (n.article.hook && n.article.kind !== "wikipedia") {
		const hook = document.createElement("p");
		hook.className = "card__article-hook";
		hook.textContent = n.article.hook;
		panel.append(hook);
	}
	panel.append(source);
	frag.append(panel);
	return frag;
}
