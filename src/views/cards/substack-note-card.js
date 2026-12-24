// A post's card: a Substack Note, or a social post (models/social.js) drawn
// the same way. A colored rule along the top (Substack's orange, or the
// site's own color), the post's words, its pictures (one wide, or two to a
// row), and "by" its author at the foot. A video shows its thumbnail with a
// play badge; it plays on its own site. Its name sits under the card, like a video's.
import * as attFiles from "../../services/attachments.js";
import * as attView from "../attachments.js";
import { SOCIAL } from "../../models/social.js";
import { cardText } from "../../utils/format.js";
import { markdownToCardHTML } from "../../utils/markdown.js";
import { imageEl, playBadge } from "./media.js";
import { nameLink } from "./name-link.js";
import { cardPicture } from "../../services/card-thumbs.js";

// At most this many pictures on the card; the rest are in the reader.
const MAX_PICTURES = 4;

/** A picture kept in the note, shown from its file (it may still be on its way from another device). */
function filePicture(fileId, cls, files = []) {
	const img = imageEl({ src: "", alt: "" }, cls);
	img.removeAttribute("src");
	const show = (url) => cardPicture(img, url, files.find((f) => f.id === fileId));
	attFiles.urlFor(fileId).then((url) => {
		if (url) show(url);
		else attView.whenHere(fileId, img, (later) => later && show(later));
	});
	return img;
}

export function substackNoteCardEl(n) {
	const a = n.article;
	const p = a.post || {};
	const site = SOCIAL[p.platform] && SOCIAL[p.platform].type === a.type ? SOCIAL[p.platform] : null;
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
			nameLink(link);
		});
		wrap.append(text);
	}

	// A video: its thumbnail, with a play badge (it plays on its own site, from the reader).
	if (site && p.video && typeof p.video === "object") {
		const media = document.createElement("div");
		media.className = "card__snote-video";
		if (typeof p.video.fileId === "string" && p.video.fileId) media.append(filePicture(p.video.fileId, "card__snote-pic", n.attachments));
		else media.append(Object.assign(document.createElement("div"), { className: "card__snote-pic card__video-blank" }));
		media.append(playBadge());
		wrap.append(media);
	}

	const pics = (Array.isArray(p.images) ? p.images : []).filter((x) => x && ((site && typeof x.fileId === "string") || /^(?:https:\/\/|data:image\/)/i.test(x.src || "")));
	if (pics.length) {
		const grid = document.createElement("div");
		grid.className = `card__snote-pics${pics.length === 1 ? " card__snote-pics--one" : ""}`;
		// The lead picture kept in the note (offline) stands in for the first one.
		const first = /^data:image\//.test(a.image || "") ? a.image : "";
		pics.slice(0, MAX_PICTURES).forEach((x, i) => {
			if (typeof x.fileId === "string") return grid.append(filePicture(x.fileId, "card__snote-pic", n.attachments));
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

	const who = cardText(p.author) || cardText(a.byline) || (cardText(p.handle) ? `@${cardText(p.handle)}` : "");
	if (who || site) {
		const by = document.createElement("p");
		by.className = "card__snote-by";
		by.textContent = who ? `by ${who}` : "";
		// A social post says which site it's from, in the site's color.
		if (site) {
			const from = document.createElement("span");
			from.className = who ? "card__snote-site card__snote-site--after" : "card__snote-site";
			from.textContent = site.name;
			by.append(from);
		}
		wrap.append(by);
	}
	return wrap;
}
