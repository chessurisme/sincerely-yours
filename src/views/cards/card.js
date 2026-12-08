// A note's card on the home thread: every kind of card starts here.
import * as attView from "../attachments.js";
import { TYPE_LABEL } from "../../models/card-types.js";
import { articleInFlight } from "../../models/link-fetches.js";
import { attachmentNote, doneLabel, hasAttachments, hasCover, imageNote, isAppCard, isCanvas, isConversation, isDocument, isFactCard, isFileCard, isLocalAudio, isLocalVideo, isPostCard, isShort, isShowcase, isTextPage, isVideo, noteText, soloFile } from "../../models/note.js";
import { cardLabel } from "../../models/card-label.js";
import { isPrivate } from "../../models/private-cards.js";
import { childNumber, parentOf } from "../../models/child-cards.js";
import { state } from "../../models/state.js";
import { shortName } from "../../models/on-this-day.js";
import { privateChip } from "../private-chip.js";
import { parseCodeNote, parseContactNote, parseCountdownNote, parseTableNote } from "../../utils/note-kinds.js";
import { appCardEl, factCardEl } from "./fact-card.js";
import { codeCardEl, contactCardEl, countdownCardEl, tableCardEl } from "./note-kind-cards.js";
import { platformOfType, SOCIAL } from "../../models/social.js";
import { showsUnsynced } from "../../models/sync-status.js";
import { cardLink } from "../../services/link-cards/links.js";
import { priceLabel } from "../../utils/format.js";
import { escapeHTML } from "../../utils/html.js";
import { cardMarkdown, hasSmartTableOptions, markdownToCardHTML, parseQuoteNote, quoteNoteToCardHTML } from "../../utils/markdown.js";
import { parsePaletteNote } from "../../utils/palette.js";
import { resolveWikilinks } from "../note-links.js";
import { articleCardEl } from "./article-card.js";
import { carouselCardEl } from "./carousel.js";
import { conversationCardEl } from "./conversation-card.js";
import { fontCardEl } from "./font-card.js";
import { captionedImage, galleryTiles, imageEl, playBadge } from "./media.js";
import { cdEl, documentCardEl, localVideoEl, textPageEl } from "./media-cards.js";
import { paletteStrip } from "./palette.js";
import { showcaseCaption, showcaseCardEl } from "./showcase-card.js";
import { substackNoteCardEl } from "./substack-note-card.js";
import { canvasCardEl } from "../canvas/card-face.js";

function imageCardClass(images) {
	if (!images) return "";
	return images.length > 1 ? "card--gallery" : "card--image";
}

export function cardHTML(n) {
	const cls = `card ${imageCardClass(imageNote(n))}`.trim();
	return `<article class="${cls}" data-id="${escapeHTML(String(n.id))}" tabindex="0"><div class="card__body"></div></article>`;
}

/** A card plus its title underneath — the unit the masonry places. */
export function tileEl(n) {
	const tile = document.createElement("div");
	tile.className = "tile";
	tile.dataset.id = n.id;
	tile.innerHTML = cardHTML(n);
	fillCard(tile.firstElementChild, n);
	if (articleInFlight.has(n.id)) tile.dataset.fetching = articleInFlight.get(n.id);
	if (showsUnsynced(n)) tile.classList.add("tile--unsynced");
	// Videos, books, films, products and records have their name under the card, not on it.
	// So do a video or recording kept in the note, a Substack Note and a social post.
	const solo = soloFile(n);
	const tileTitle = isVideo(n) || isPostCard(n) || isAppCard(n)
		? n.title || n.article.title
		: isShowcase(n)
			? showcaseCaption(n)
			: isLocalVideo(n) || isLocalAudio(n)
				? n.title || solo.name
				: n.article
					? ""
					: n.title;
	if (tileTitle) {
		const t = document.createElement("p");
		t.className = "tile__title";
		t.textContent = tileTitle;
		t.title = tileTitle;
		// The card's own name says it already (asOneItem).
		t.setAttribute("aria-hidden", "true");
		tile.append(t);
	}
	// A note on a card, found by a search: which card it sits on (models/child-cards.js).
	const parent = parentOf(state.notes, n);
	if (parent) {
		const on = document.createElement("p");
		on.className = "tile__on";
		// The arrow (CSS) says "on"; a tap opens that card (controllers/thread.js).
		on.textContent = shortName(parent);
		on.dataset.openParent = parent.id;
		on.title = `Card #${childNumber(state.notes, n)} on ${shortName(parent)}`;
		tile.append(on);
	}
	return tile;
}

export function fillCard(el, n) {
	fillFace(el, n);
	// A link that couldn't be read: say so and why, with a way to try again
	// (controllers/link-cards.js listens for the button).
	el.querySelector(".card__linkfail")?.remove();
	if (!n.article && n.linkChecked && cardLink(n.body)) {
		const fail = document.createElement("div");
		fail.className = "card__linkfail";
		const why = document.createElement("span");
		why.className = "card__linkfail-text";
		why.textContent = n.linkReason || "This page couldn't be read";
		const retry = document.createElement("button");
		retry.type = "button";
		retry.className = "card__linkfail-btn";
		retry.dataset.linkRetry = n.id;
		retry.textContent = "Try again";
		fail.append(why, retry);
		el.append(fail);
	}
	// Read, watched, listened to or bought: a small tick in the corner.
	el.classList.toggle("card--done", !!n.doneAt);
	el.querySelector(".card__done")?.remove();
	if (n.doneAt) {
		const done = document.createElement("span");
		done.className = "card__done";
		// A plain <span> may not carry a label; as an image it can, and screen readers say it.
		done.setAttribute("role", "img");
		done.title = doneLabel(n);
		done.setAttribute("aria-label", doneLabel(n));
		done.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>`;
		el.append(done);
	}
	// Private (tagged private, nsfw or hidden): black, with a chip that says so.
	const secret = isPrivate(n);
	el.classList.toggle("card--private", secret);
	el.classList.toggle("incognito", secret);
	el.querySelector(".card__private")?.remove();
	if (secret) el.prepend(privateChip("card__private"));
	asOneItem(el, n);
}

/** The name of a note, checklist or picture card (models/card-label.js). */
function noteLabel(n) {
	const images = imageNote(n);
	return cardLabel({ title: n.title, body: n.body, text: noteText(n), pictures: images ? images.length : 0, quote: !!parseQuoteNote(n.body), done: !!n.doneAt });
}

/** A checklist ticked on the card: its name says the new count, the card isn't drawn again. */
export function relabelCard(el, n) {
	el.setAttribute("aria-label", noteLabel(n));
}

// What can be reached inside a card: its checkboxes, links, players and buttons.
const FOCUSABLE = "a[href], button, input, select, textarea, video, audio, iframe, [tabindex]";

/**
 * Among the cards, a card is one item: a screen reader says its one name
 * ("Groceries, a checklist, 2 of 5 done") and Tab goes card to card, instead
 * of stopping at each checkbox and link inside. They still work with a tap
 * or a click; opened in the reader, they are reached one by one. Kinds with
 * a name of their own keep it; notes, checklists and pictures get one here.
 */
function asOneItem(el, n) {
	let label = el.getAttribute("aria-label") || noteLabel(n);
	// A card filled again keeps its name, so its endings are taken off and put back.
	label = label.replace(/(, (done|private))+$/, "");
	if (n.doneAt) label += ", done";
	if (isPrivate(n)) label += ", private";
	el.setAttribute("aria-label", label);
	for (const part of el.children) part.setAttribute("aria-hidden", "true");
	for (const inner of el.querySelectorAll(FOCUSABLE)) inner.tabIndex = -1;
}

function fillFace(el, n) {
	const images = imageNote(n);
	el.classList.remove("card--image", "card--gallery", "card--palette", "card--article", "card--cover", "card--wikipedia", "card--attachments", "card--video", "card--short", "card--convo", "card--showcase", "card--carousel", "card--font", "card--doc", "card--page", "card--cd", "card--video-file", "card--snote", "card--canvas", "card--fact", "card--app", "card--code", "card--table", "card--contact", "card--countdown");
	delete el.dataset.social;
	if (isCanvas(n)) {
		el.classList.add("card--canvas");
		el.querySelector(".card__body").replaceChildren(canvasCardEl(n));
		el.setAttribute("aria-label", `${n.title || "Canvas"}, a canvas`);
		return;
	}
	if (n.article && n.article.type === "font" && n.article.font) {
		el.classList.add("card--font");
		el.querySelector(".card__body").replaceChildren(fontCardEl(n));
		el.setAttribute("aria-label", `${n.title || n.article.title}, a typeface`);
		return;
	}
	// An app: its icon on a card of its own, its name under the card (views/cards/fact-card.js).
	if (isAppCard(n)) {
		el.classList.add("card--app");
		el.querySelector(".card__body").replaceChildren(appCardEl(n));
		el.setAttribute("aria-label", `${n.title || n.article.title}, an app from ${n.article.source}`);
		return;
	}
	// What a page says it is: an event, a place, a home, a job… (views/cards/fact-card.js).
	if (isFactCard(n)) {
		el.classList.add("card--fact");
		el.querySelector(".card__body").replaceChildren(factCardEl(n));
		el.setAttribute("aria-label", `${n.title || n.article.title}, ${TYPE_LABEL[n.article.type]} from ${n.article.source}`);
		return;
	}
	if (isShowcase(n)) {
		el.classList.add("card--showcase");
		el.querySelector(".card__body").replaceChildren(showcaseCardEl(n));
		el.setAttribute("aria-label", `${n.title || n.article.title}, ${TYPE_LABEL[n.article.type]}${priceLabel(n.article.product) ? `, ${priceLabel(n.article.product)}` : ""}`);
		return;
	}
	if (isPostCard(n)) {
		el.classList.add("card--snote");
		// A social post's rule is its site's color (styles/cards/substack-note.css).
		const platform = platformOfType(n.article.type);
		if (platform) el.dataset.social = platform;
		el.querySelector(".card__body").replaceChildren(substackNoteCardEl(n));
		el.setAttribute("aria-label", `${n.title || n.article.title}, ${platform ? `a post on ${SOCIAL[platform].name}` : "a Substack Note"}${n.article.byline ? ` by ${n.article.byline}` : ""}`);
		return;
	}
	if (isConversation(n)) {
		el.classList.add("card--convo");
		el.querySelector(".card__body").replaceChildren(conversationCardEl(n));
		el.setAttribute("aria-label", `${n.title || n.article.title}, ${TYPE_LABEL[n.article.type]} from ${n.article.provider || n.article.source}`);
		return;
	}
	// A video is its thumbnail, like a photo card; its title sits under it.
	if (isVideo(n)) {
		el.classList.add("card--image", "card--video");
		el.classList.toggle("card--short", isShort(n));
		const media = document.createElement("div");
		media.className = "card__video";
		if (n.article.image) media.append(imageEl({ src: n.article.image, alt: "" }, "card__image"));
		else media.append(Object.assign(document.createElement("div"), { className: "card__image card__video-blank" }));
		media.append(playBadge());
		el.querySelector(".card__body").replaceChildren(media);
		el.setAttribute("aria-label", `${n.title || n.article.title}, video from ${n.article.description || n.article.source}`);
		return;
	}
	// A carousel: its first slide in front, the next ones peeking out behind.
	if (n.article && n.article.type === "carousel" && Array.isArray(n.article.slides) && n.article.slides.length) {
		el.classList.add("card--carousel");
		el.querySelector(".card__body").replaceChildren(carouselCardEl(n));
		el.setAttribute("aria-label", `${n.title || n.article.title}, ${n.article.slides.length} pictures from ${n.article.source}`);
		return;
	}
	// A PDF, linked or kept: a document.
	if (isDocument(n)) {
		el.classList.add("card--doc");
		el.querySelector(".card__body").replaceChildren(documentCardEl(n));
		el.setAttribute("aria-label", `${n.title || (n.article && n.article.title) || soloFile(n).name}, a document`);
		return;
	}
	// A video kept in the note: its first frame, like a video link's thumbnail.
	if (isLocalVideo(n)) {
		el.classList.add("card--image", "card--video", "card--video-file");
		el.querySelector(".card__body").replaceChildren(localVideoEl(n));
		el.setAttribute("aria-label", `${n.title || soloFile(n).name}, a video`);
		return;
	}
	// A recording kept in the note: a silver CD.
	if (isLocalAudio(n)) {
		el.classList.add("card--cd");
		el.querySelector(".card__body").replaceChildren(cdEl());
		el.setAttribute("aria-label", `${n.title || soloFile(n).name}, a recording`);
		return;
	}
	// A picture or PDF kept in the note: shown like the file it is.
	if (isFileCard(n) && hasAttachments(n)) {
		el.classList.add("card--attachments");
		el.querySelector(".card__body").replaceChildren(attView.attachmentsEl(n.attachments, "atts atts--stack", { preview: true }));
		el.setAttribute("aria-label", `${n.title || n.article.title}, ${TYPE_LABEL[n.article.type]}`);
		return;
	}
	// An article with no pictures at all: its text, as a picture of the page,
	// over the title and source, as on an article card.
	if (isTextPage(n)) {
		el.classList.add("card--article", "card--page");
		el.querySelector(".card__body").replaceChildren(textPageEl(n), articleCardEl(n));
		el.setAttribute("aria-label", `${n.title || n.article.title}, from ${n.article.source}`);
		return;
	}
	if (n.article) {
		el.classList.add("card--article");
		el.classList.toggle("card--cover", hasCover(n));
		// Wikipedia has a card of its own: an entry's name, no line under it.
		el.classList.toggle("card--wikipedia", n.article.kind === "wikipedia");
		el.querySelector(".card__body").replaceChildren(articleCardEl(n));
		el.setAttribute("aria-label", `${n.title || n.article.title}, from ${n.article.source}`);
		return;
	}
	const files = attachmentNote(n);
	if (files) {
		el.classList.add("card--attachments");
		el.querySelector(".card__body").replaceChildren(attView.attachmentsEl(files, "atts atts--stack"));
		el.setAttribute("aria-label", files.map((a) => a.name).join(", "));
		return;
	}
	// A note that is one particular thing: code, a table, a contact, a countdown (utils/note-kinds.js).
	if (!images && !hasAttachments(n)) {
		const kinds = [
			["code", parseCodeNote, codeCardEl, (k) => `Code${k.lang ? ` in ${k.lang}` : ""}`],
			["table", parseTableNote, tableCardEl, (k) => `A table: ${k.head.join(", ")}`],
			["contact", parseContactNote, contactCardEl, (k) => `Contact: ${k.name}`],
			["countdown", parseCountdownNote, countdownCardEl, (k) => `Countdown to ${k.name}`],
		];
		for (const [name, parse, draw, label] of kinds) {
			if (name === "table" && hasSmartTableOptions(n.body)) continue;
			const found = parse(n.body);
			if (!found) continue;
			el.classList.add(`card--${name}`);
			const body = el.querySelector(".card__body");
			body.replaceChildren(draw(found, n.body));
			body.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
				cb.disabled = true;
				labelCheckbox(cb);
			});
			el.setAttribute("aria-label", label(found));
			return;
		}
	}
	const palette = images || hasAttachments(n) ? null : parsePaletteNote(n.body);
	if (palette) {
		el.classList.add("card--palette");
		el.querySelector(".card__body").replaceChildren(paletteStrip(palette));
		el.setAttribute("aria-label", `Color palette: ${palette.map((c) => c.text).join(", ")}`);
		return;
	}
	el.removeAttribute("aria-label");
	if (images) {
		el.classList.add(imageCardClass(images));
		const body = el.querySelector(".card__body");
		if (images.length === 1) body.replaceChildren(captionedImage(images[0]));
		else {
			const grid = document.createElement("div");
			grid.className = "gallery";
			grid.append(...galleryTiles(images));
			body.replaceChildren(grid);
		}
		return;
	}
	const t = el.querySelector(".card__title");
	if (t) t.textContent = n.title;
	const body = el.querySelector(".card__body");
	const quoteNote = parseQuoteNote(n.body);
	body.classList.toggle("card__body--quote", !!quoteNote);
	body.innerHTML = quoteNote ? quoteNoteToCardHTML(quoteNote) : markdownToCardHTML(cardMarkdown(n.body));
	let taskIndex = 0;
	body.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
		cb.disabled = !!cb.closest("table");
		if (!cb.disabled) cb.dataset.checkboxIndex = String(taskIndex++);
		labelCheckbox(cb);
	});
	resolveWikilinks(body);
	body.querySelectorAll("a[href]").forEach((a) => {
		a.target = "_blank";
		a.rel = "noopener noreferrer";
		nameLink(a);
	});
	body.querySelectorAll("img").forEach((img) => {
		img.draggable = false;
	});
	if (hasAttachments(n)) body.prepend(attView.attachmentsEl(n.attachments, "atts atts--stack card__atts"));
}

/**
 * A link with nothing to read out (an empty [](url), or a picture with no
 * alt text) is named after where it goes, so a screen reader doesn't just say "link".
 */
export function nameLink(a) {
	if (a.textContent.trim() || a.getAttribute("aria-label") || a.querySelector("img[alt]:not([alt=''])")) return;
	let where = a.getAttribute("href") || "";
	try {
		where = new URL(where, location.href).hostname.replace(/^www\./, "") || where;
	} catch {
		/* not a full address: keep it as written */
	}
	a.setAttribute("aria-label", where ? `Link to ${where}` : "Link");
}

/** A checklist box says what it's for (the item's text) to screen readers. */
export function labelCheckbox(cb) {
	const li = cb.closest("li");
	const text = li?.querySelector(":scope > .task-text, :scope > p")?.textContent || li?.textContent || "";
	cb.setAttribute("aria-label", text.replace(/\s+/g, " ").trim() || "Checklist item");
}
