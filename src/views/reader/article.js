// A link card's parts in the reader: the source, description, cover, facts and video.
import { articleDetails, canChangeCover, isConversation, isShopProduct, isShort, isVideo, isWebArticle } from "../../models/note.js";
import { carouselViewerEl } from "../cards/carousel.js";
import { imageEl, playBadge } from "../cards/media.js";
import { $ } from "../dom.js";
import { readerDesc, readerFacts, readerLead, readerSource, readerVideo } from "./elements.js";
import { articleFacts, sourceLinkParts } from "./metadata.js";

export function fillArticleParts(n) {
	const a = n.article;
	const video = isVideo(n);
	readerSource.hidden = !a;
	readerFacts.hidden = true;
	$("#reader-cover-btn").hidden = !canChangeCover(n);
	// A conversation's description is its first message, which opens the bubbles anyway.
	readerDesc.hidden = !(a && a.description) || isConversation(n);
	// A web article or product leaves its cover on the card: the page's pictures are in the text already.
	readerLead.hidden = !(a && a.image) || video || isWebArticle(n) || a.type === "product";
	// A book or a film shows its whole cover, drawn as on its card (styles/reader/article.css).
	readerLead.parentElement.dataset.shape = a && (a.type === "book" || a.type === "movies") ? a.type : "";
	readerVideo.hidden = !video;
	fillSavedPagePanel(a);
	fillOptions(n);
	readerVideo.classList.toggle("reader__video--short", isShort(n));
	readerVideo.replaceChildren();
	if (video) readerVideo.append(videoFacade(a));
	if (!a) return;
	readerSource.replaceChildren(...sourceLinkParts(a));
	readerSource.href = a.url;
	readerSource.setAttribute("aria-label", `Open the original on ${a.source}`);
	readerDesc.textContent = a.description || "";
	if (a.image) readerLead.src = a.image;
	else readerLead.removeAttribute("src");
	readerFacts.replaceChildren(...articleFacts(articleDetails(n)).map((t) => Object.assign(document.createElement("li"), { textContent: t })));
	readerFacts.hidden = !readerFacts.children.length;
}

/** A product's options (colors, sizes, packs) as a carousel under its cover, each with its name. */
function fillOptions(n) {
	const box = $("#reader-options");
	const slides = n.article && n.article.type === "product" && Array.isArray(n.article.slides) ? n.article.slides : [];
	box.querySelector(".carousel")?.remove();
	box.hidden = !slides.length;
	if (!slides.length) return;
	const label = slides.length === 1 ? "1 option" : `${slides.length} options`;
	$("#reader-options-label").textContent = label;
	box.append(carouselViewerEl(n, label));
}

/**
 * Shopee and Lazada won't let the app read their pages, so their cards ask
 * for the page saved from the user's own browser instead.
 */
function fillSavedPagePanel(a) {
	const panel = $("#reader-saved-page");
	panel.hidden = !isShopProduct(a);
	if (panel.hidden) return;
	$("#reader-saved-text").textContent =
		a.via === "saved-page"
			? `Prices change. To bring this card up to date, save the ${a.source} page again and choose the new file.`
			: `${a.source} doesn't let apps read its pages, so this card only knows what its link says. Open the product in Chrome or Edge and save it as one file: on a computer, press Ctrl+S (⌘S on a Mac) and pick "Webpage, Single File"; on an Android phone, tap ⋮ then Download. Then choose that file here.`;
}

/**
 * The video's thumbnail with a play button. YouTube's player only loads when
 * it's pressed (from youtube-nocookie.com), so opening a card doesn't reach
 * YouTube at all.
 */
function videoFacade(a) {
	const btn = document.createElement("button");
	btn.type = "button";
	btn.className = "reader__video-play";
	btn.setAttribute("aria-label", `Play ${a.title}`);
	if (a.image) btn.append(imageEl({ src: a.image, alt: "" }, "reader__video-thumb"));
	btn.append(playBadge());
	btn.addEventListener("click", () => {
		const m = a.media || {};
		// A video file plays as it is, in the browser's own player.
		if (m.provider === "file" && /^https?:\/\//.test(m.src || "")) {
			const v = document.createElement("video");
			v.className = "reader__video-frame";
			v.src = m.src;
			v.controls = true;
			v.autoplay = true;
			v.playsInline = true;
			readerVideo.replaceChildren(v);
			return;
		}
		const frame = document.createElement("iframe");
		frame.className = "reader__video-frame";
		// YouTube from youtube-nocookie.com; Vimeo, Dailymotion and TikTok from their own players.
		const embed = /^https:\/\/(?:player\.vimeo\.com|www\.dailymotion\.com\/embed|www\.tiktok\.com\/embed)\//.test(m.embed || "") ? m.embed : "";
		frame.src = a.videoId ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(a.videoId)}?autoplay=1&rel=0` : embed;
		if (!frame.src) return;
		frame.title = a.title;
		frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
		frame.allowFullscreen = true;
		frame.referrerPolicy = "strict-origin-when-cross-origin";
		readerVideo.replaceChildren(frame);
	});
	return btn;
}
