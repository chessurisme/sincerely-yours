// The card in the reader: its text, its files and its metadata.
import * as att from "../../models/attachments.js";
import { applyHighlights } from "../../models/highlights.js";
import { backlinkCount } from "../../models/note-links.js";
import { wordCount } from "../../models/note-text.js";
import { activityDay, articleDetails, conversationMessages, isArticle, isChecklist, isConversation, isFileCard, isVideo, isWebArticle, webArticleText } from "../../models/note.js";
import { session } from "../../models/reader-session.js";
import { cardLink } from "../../services/link-cards/links.js";
import { dayLabel } from "../../utils/dates.js";
import { fullDate, readingTime } from "../../utils/format.js";
import { markdownToCardHTML, parseImageNote, parseQuoteNote, quoteNoteToCardHTML } from "../../utils/markdown.js";
import { colorName, imageColors, inkOn, parsePaletteNote } from "../../utils/palette.js";
import { labelCheckbox } from "../cards/card.js";
import { carouselViewerEl } from "../cards/carousel.js";
import { $, $$ } from "../dom.js";
import { resolveWikilinks } from "../note-links.js";
import { fillArticleParts } from "./article.js";
import { paintBookmarks } from "./bookmarks.js";
import { paintComments, renderComments } from "./comments.js";
import { conversationEl } from "./conversation.js";
import { reader, readerAtts, readerBody, readerEditBody, readerEyebrowText, readerMeta, readerOld, readerReadtime, readerSortBtn, readerTitle, readerTitleInput } from "./elements.js";
import { fontViewerEl } from "./font-specimen.js";
import { hideHlBar } from "./highlight-bar.js";
import { articleMetaRows, fromLink, idChip, sourceLinkEl } from "./metadata.js";
import { musicViewerEl } from "./music.js";
import { fillSummary, fillTags } from "./tags.js";
import { buildToc } from "./toc.js";

export function renderReaderContent(title, body, day) {
	readerEyebrowText.textContent = dayLabel(day);
	readerTitle.textContent = title || "";
	const palette = parsePaletteNote(body);
	const quote = palette ? null : parseQuoteNote(body);
	readerBody.classList.toggle("card__body--quote", !!quote);
	const pictures = !palette && !quote && !!parseImageNote(body);
	readerBody.classList.toggle("reader__body--pictures", pictures);
	if (palette) {
		readerBody.replaceChildren(swatchesEl(palette));
		buildToc();
		renderComments();
		return;
	}
	readerBody.innerHTML = quote ? quoteNoteToCardHTML(quote) : markdownToCardHTML(body);
	readerBody.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
		cb.disabled = true;
		labelCheckbox(cb);
	});
	readerBody.querySelectorAll("img").forEach((img) => (img.draggable = false));
	if (pictures) readerBody.querySelectorAll("img").forEach(addPictureColors);
	resolveWikilinks(readerBody);
	buildToc();
	if (session.preview < 0) paintComments();
}

// A picture card's main colors, as overlapping circles in the picture's
// corner. Pointing at the picture fans them out; a tap copies one, and a
// right-click (or long press) offers a palette card, a copy or a share
// (controllers/reader/picture-colors.js).
function addPictureColors(img) {
	const wrap = document.createElement("span");
	wrap.className = "pic";
	img.replaceWith(wrap);
	wrap.append(img);
	const fill = () => {
		const colors = imageColors(img, 5);
		if (colors.length < 2) return;
		const row = document.createElement("div");
		row.className = "pic-colors";
		row.setAttribute("role", "group");
		row.setAttribute("aria-label", "Colors in this picture");
		row.dataset.colors = colors.join(",");
		colors.forEach((c, i) => {
			const dot = document.createElement("button");
			dot.type = "button";
			dot.className = "pic-colors__dot";
			dot.style.setProperty("--c", c);
			dot.style.setProperty("--i", String(i));
			dot.dataset.color = c;
			dot.title = `Copy ${c}`;
			dot.setAttribute("aria-label", `Copy ${c}`);
			colorName(c)
				.then((name) => {
					dot.title = `${name} · ${c}`;
					dot.setAttribute("aria-label", `Copy ${name}, ${c}`);
				})
				.catch(() => {});
			row.append(dot);
		});
		wrap.append(row);
	};
	if (img.complete && img.naturalWidth) fill();
	else img.addEventListener("load", fill, { once: true });
}

/** Big stripes for a palette note; each names itself and offers a copy drop on hover / tap. */
function swatchesEl(colors) {
	const wrap = document.createElement("div");
	wrap.className = "swatches";
	for (const c of colors) {
		const sw = document.createElement("div");
		sw.className = "swatch";
		sw.tabIndex = 0;
		sw.setAttribute("role", "group");
		sw.setAttribute("aria-label", c.text);
		sw.style.setProperty("--c", c.css);
		sw.style.setProperty("--ink-on", inkOn(c.css));
		sw.innerHTML = `<div class="swatch__info"><span class="swatch__name"></span><span class="swatch__value"></span><button class="swatch__copy" type="button"><svg class="icon icon--16"><use href="#i-droplet" /></svg></button></div>`;
		const name = sw.querySelector(".swatch__name");
		sw.querySelector(".swatch__value").textContent = c.text;
		const copy = sw.querySelector(".swatch__copy");
		copy.dataset.color = c.text;
		copy.setAttribute("aria-label", `Copy ${c.text}`);
		copy.title = `Copy ${c.text}`;
		colorName(c.css)
			.then((n) => {
				name.textContent = n;
				sw.setAttribute("aria-label", `${n}, ${c.text}`);
			})
			.catch(() => {});
		wrap.append(sw);
	}
	return wrap;
}

/** The card's current text, with its highlights marked. */
export function renderReaderBody(n) {
	renderReaderContent(n.title, isWebArticle(n) ? webArticleText(n) : n.body, activityDay(n));
	if (isConversation(n) && conversationMessages(n).length) {
		readerBody.replaceChildren(conversationEl(n));
		resolveWikilinks(readerBody);
		buildToc();
	}
	if (isArticle(n)) unwrapImageLinks(readerBody);
	if (isVideo(n) && cardLink(n.body)) readerBody.replaceChildren();
	else if (n.article && n.article.type === "carousel" && Array.isArray(n.article.slides) && n.article.slides.length) readerBody.replaceChildren(carouselViewerEl(n));
	else if (n.article && ["music", "album", "playlist"].includes(n.article.type) && n.article.music) readerBody.replaceChildren(musicViewerEl(n));
	else if (n.article && n.article.type === "font" && n.article.font) readerBody.replaceChildren(fontViewerEl(n));
	// A picture or PDF kept in the note shows as its file below; the link itself says nothing more.
	else if (isFileCard(n) && cardLink(n.body)) readerBody.replaceChildren();
	else if (!parsePaletteNote(n.body)) applyHighlights(readerBody, n.highlights);
	paintBookmarks();
}

/**
 * A fetched article's pictures that the site wrapped in a link (Substack links
 * each to its full-size file) become plain pictures, so a tap opens them in
 * the viewer like any other. Cards fetched before this still have the links.
 */
function unwrapImageLinks(root) {
	$$("a[href]", root).forEach((a) => {
		if (!a.querySelector("img") || a.textContent.replace(a.querySelector("figcaption")?.textContent || "", "").trim()) return;
		const p = a.parentElement;
		a.replaceWith(...a.childNodes);
		// A captioned picture alone in its paragraph stands as its own figure.
		if (p && p.tagName === "P" && p.children.length === 1 && p.firstElementChild.tagName === "FIGURE" && !p.textContent.replace(p.firstElementChild.textContent, "").trim()) {
			p.replaceWith(p.firstElementChild);
		}
	});
}

export function syncSortButton(n) {
	readerSortBtn.hidden = !isChecklist(n) || session.preview >= 0;
	readerSortBtn.setAttribute("aria-pressed", String(!!n.sortChecked));
}

export function fillReader(n) {
	fillArticleParts(n);
	session.preview = -1;
	delete reader.dataset.preview;
	readerOld.hidden = true;
	renderReaderBody(n);
	// A carousel's slides are its viewer already: they aren't shown again as files below it.
	const slideIds = n.article && n.article.type === "carousel" && Array.isArray(n.article.slides) ? new Set(n.article.slides.map((s) => s && s.fileId)) : null;
	const files = (n.attachments || []).filter((a) => !(slideIds && slideIds.has(a.id)));
	readerAtts.replaceChildren(...files.map(att.attachmentEl));
	readerAtts.hidden = !files.length;
	// A fetched article reads like a book (serif text, hyphenated in its own
	// language) and is read-only: the read/edit switch goes away.
	const article = isArticle(n);
	reader.classList.toggle("reader--article", article);
	$("#reader-modes").hidden = article;
	syncSortButton(n);
	if (article && n.article.lang) readerBody.lang = n.article.lang;
	else readerBody.removeAttribute("lang");
	const words = wordCount(n);
	readerReadtime.textContent = readingTime(words);
	readerReadtime.hidden = !(article || words >= 3 * 230);
	const rows = [
		["Date Added", fullDate(n.createdAt)],
		["Last Edited", fullDate(n.updatedAt || n.createdAt)],
		["Words", words.toLocaleString()],
		["Reading Time", readingTime(words)],
	];
	if (n.article) {
		rows.push(["Source", sourceLinkEl(n.article)], ...articleMetaRows(articleDetails(n)), ["Fetched", fullDate(n.article.fetchedAt)]);
	}
	fillSummary(n);
	fillTags(n);
	rows.push(["ID", idChip(n)]);
	if (n.from) rows.push(["From", fromLink(n.from)]);
	const linked = backlinkCount(n);
	if (linked) rows.push(["Linked From", `${linked} note${linked === 1 ? "" : "s"}`]);
	readerMeta.replaceChildren(
		...rows.flatMap(([k, v]) => {
			const dt = document.createElement("dt");
			const dd = document.createElement("dd");
			dt.textContent = k;
			if (v instanceof Node) dd.append(v);
			else dd.textContent = v;
			return [dt, dd];
		}),
	);
}

// ---- Read / edit -------------------------------------------------------------

export function setModeButtons(mode) {
	session.mode = mode;
	reader.dataset.mode = mode;
	$$("#reader-modes [data-mode]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.mode === mode)));
	const editing = mode === "edit";
	readerTitle.hidden = editing;
	readerBody.hidden = editing;
	readerTitleInput.hidden = !editing;
	readerEditBody.hidden = !editing;
	if (editing) {
		hideHlBar();
		buildToc();
	}
}
