// A link card's parts in the reader: the source, description, cover, facts and video.
import * as attFiles from "../../services/attachments.js";
import { articleDetails, isPostCard, isShopProduct, isShort, isVideo, isWebArticle } from "../../models/note.js";
import { nowPlaying } from "../../models/now-playing.js";
import { isSocialPost, SOCIAL } from "../../models/social.js";
import { state } from "../../models/state.js";
import { carouselViewerEl } from "../cards/carousel.js";
import { cdEl } from "../cards/media-cards.js";
import { imageEl, playBadge, videoPlayerEl } from "../cards/media.js";
import { toast } from "../components/sheet.js";
import { $ } from "../dom.js";
import { readerDesc, readerFacts, readerLead, readerSource, readerVideo } from "./elements.js";
import { articleFacts, sourceLinkParts } from "./metadata.js";
import { hasMusicPlayer } from "./music.js";
import { framePictures } from "./pictures.js";

// The video card showing in the reader, for seekReaderVideo.
let videoCard = null;

export function fillArticleParts(n) {
	const a = n.article;
	const video = isVideo(n);
	videoCard = video ? a : null;
	readerSource.hidden = !a;
	readerFacts.hidden = true;
	// Only an article has a subheading (its standfirst). Other cards' descriptions
	// repeat what's on them (a chat's first message, a song's artist), or are in
	// the summary and metadata below.
	const snote = isPostCard(n);
	// A social post's video: its thumbnail, which plays the video on its own site.
	const siteVideo = isSocialPost(n) && n.article.post.video && typeof n.article.post.video === "object" ? n.article.post.video : null;
	// (Wikipedia's is a dictionary-style label, not a standfirst: left out.)
	readerDesc.hidden = !(a && a.description) || a.type !== "article" || a.kind === "wikipedia";
	// A web article or product leaves its cover on the card when the page's
	// pictures (or a product's options) are in it already; with none, the cover
	// shows here too, at its own shape.
	// A Wikipedia article's main picture is in its text already, with its caption.
	const pictured = isWebArticle(n) || a?.kind === "wikipedia" ? /!\[[^\]]*\]\(/.test(n.body || "") : a && a.type === "product" ? Array.isArray(a.slides) && a.slides.length > 0 : false;
	// A Substack Note's pictures are its carousel, so its cover isn't shown again.
	readerLead.hidden = !(a && a.image) || video || pictured || snote;
	// A book or a film shows its whole cover, drawn as on its card (styles/reader/article.css).
	readerLead.parentElement.dataset.shape = a && (a.type === "book" || a.type === "movies" || a.type === "tv") ? (a.type === "tv" ? "movies" : a.type) : "";
	// Music is a CD, as on its card: the cover printed on the disc (silver with none).
	const box = readerLead.parentElement;
	box.querySelector(".cd")?.remove();
	if (a && a.type === "music") {
		readerLead.hidden = true;
		box.dataset.shape = "cd";
		const cd = cdEl(a.image);
		// With a player, the disc is its play button: a tap plays (or stops) the
		// song in the app's music player, and it turns while that plays.
		if (hasMusicPlayer(a)) {
			cd.classList.add("cd--playable");
			cd.dataset.musicId = n.id;
			cd.classList.toggle("cd--playing", nowPlaying.id === n.id);
			cd.setAttribute("role", "button");
			cd.tabIndex = 0;
			cd.setAttribute("aria-label", `Play or stop ${a.title || "this song"}`);
			const toggle = () => document.dispatchEvent(new CustomEvent("music:toggle", { detail: { id: n.id } }));
			cd.addEventListener("click", toggle);
			cd.addEventListener("keydown", (e) => {
				if (e.key !== "Enter" && e.key !== " ") return;
				e.preventDefault();
				toggle();
			});
		}
		box.append(cd);
	}
	readerVideo.hidden = !video && !siteVideo;
	fillSavedPagePanel(a);
	fillOptions(n);
	readerVideo.classList.toggle("reader__video--short", isShort(n) || !!(siteVideo && siteVideo.height > siteVideo.width));
	readerVideo.replaceChildren();
	if (video) readerVideo.append(videoFacade(a));
	else if (siteVideo) readerVideo.append(siteVideoLink(a, siteVideo));
	if (!a) return;
	readerSource.replaceChildren(...sourceLinkParts(a));
	readerSource.href = a.url;
	readerSource.setAttribute("aria-label", `Open the original on ${a.source}`);
	readerDesc.textContent = a.description || "";
	// The last card's caption goes with it (views/image-viewer.js: describePicture).
	readerLead.alt = "";
	delete readerLead.dataset.captioned;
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
	framePictures(box);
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
		if (state.offline) return toast("Go online to play this");
		const player = videoPlayerEl(a, "reader__video-frame");
		if (player) readerVideo.replaceChildren(player);
	});
	return btn;
}

/**
 * A social post's video: its thumbnail and a play button that opens the post
 * on its own site, where it plays. The video itself isn't kept in the note.
 */
function siteVideoLink(a, v) {
	const site = (SOCIAL[a.post.platform] || {}).name || a.source;
	const link = document.createElement("a");
	link.className = "reader__video-play";
	link.href = a.url;
	link.target = "_blank";
	link.rel = "noopener noreferrer";
	link.setAttribute("aria-label", `Play it on ${site}`);
	link.title = `Play it on ${site}`;
	if (typeof v.fileId === "string" && v.fileId) {
		const img = imageEl({ src: "", alt: "" }, "reader__video-thumb");
		img.removeAttribute("src");
		attFiles.urlFor(v.fileId).then((url) => url && (img.src = url));
		link.append(img);
	}
	link.append(playBadge());
	const label = document.createElement("span");
	label.className = "reader__video-site";
	label.textContent = `Play on ${site}`;
	link.append(label);
	return link;
}

/**
 * Moves the reader's video to `seconds` (a time written in a note). A video
 * that isn't playing yet starts at that time. True when it moved; false for a
 * video the app can't steer (Vimeo, Dailymotion, TikTok, TED) or none here.
 */
export function seekReaderVideo(seconds) {
	const a = videoCard;
	if (!a || readerVideo.hidden) return false;
	const isFile = !!(a.media && a.media.provider === "file");
	if (!isFile && !a.videoId) return false;
	if (state.offline) {
		toast("Go online to play this");
		return true;
	}
	const current = readerVideo.querySelector("video, iframe");
	if (current && current.tagName === "VIDEO") {
		current.currentTime = seconds;
		current.play().catch(() => {});
		return true;
	}
	if (current) {
		// The YouTube player takes its commands as messages (enablejsapi=1 in its link).
		const command = (func, args = []) => current.contentWindow && current.contentWindow.postMessage(JSON.stringify({ event: "command", func, args }), "https://www.youtube-nocookie.com");
		command("seekTo", [seconds, true]);
		command("playVideo");
		return true;
	}
	// Still a picture with a play button: the player starts at that time.
	const player = videoPlayerEl(a, "reader__video-frame", seconds);
	if (!player) return false;
	// A video file can't be given a start time in its link: it jumps once its length is known.
	if (player.tagName === "VIDEO") player.addEventListener("loadedmetadata", () => (player.currentTime = seconds), { once: true });
	readerVideo.replaceChildren(player);
	return true;
}
