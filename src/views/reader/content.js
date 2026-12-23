// The card in the reader: its text, its files and its metadata.
import * as attView from "../attachments.js";
import { applyHighlights } from "./highlights.js";
import { backlinks } from "../../models/note-links.js";
import { childNumber, parentOf } from "../../models/child-cards.js";
import { backLabel } from "../../models/come-back.js";
import { state } from "../../models/state.js";
import { fillChildCards } from "./child-cards.js";
import { fillSameDay } from "./same-day.js";
import { wordCount } from "../../models/note-text.js";
import { activityDay, articleDetails, cardType, conversationMessages, isArticle, isCanvas, isChecklist, isConversation, isDocument, isFileCard, isPostCard, isReadOnly, isVideo, isWebArticle, pdfFile, substackNoteSlides, substackNoteText, webArticleText } from "../../models/note.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { cardLink } from "../../services/link-cards/links.js";
import { dayLabel } from "../../utils/dates.js";
import { fullDate, readingTime } from "../../utils/format.js";
import { markdownToCardHTML, parseImageNote, parseQuoteNote, quoteNoteToCardHTML } from "../../utils/markdown.js";
import { colorName, inkOn, parsePaletteNote } from "../../utils/palette.js";
import { addPictureColors, framePictures } from "./pictures.js";
import { markLongToScroll } from "../long-picture.js";
import { labelCheckbox } from "../cards/card.js";
import { carouselViewerEl } from "../cards/carousel.js";
import { addCodeCopy } from "../code-copy.js";
import { $, $$ } from "../dom.js";
import { resolveWikilinks } from "../note-links.js";
import { fillArticleParts } from "./article.js";
import { paintBookmarks } from "./bookmarks.js";
import { paintComments, renderComments } from "./comments.js";
import { conversationEl } from "./conversation.js";
import { reader, readerAtts, readerHead, readerBody, readerEyebrowText, readerMeta, readerOld, readerReadtime, readerPageNumsBtn, readerSortBtn, readerTextBtn, readerTitle } from "./elements.js";
import { describePictures } from "../image-viewer.js";
import { fillExtras } from "./extras.js";
import { fontViewerEl } from "./font-specimen.js";
import { pdfPagesEl } from "./pdf.js";
import { notePdfPages, pdfTextEl } from "./pdf-text.js";
import { paintPins } from "./pins.js";
import { paintAiQuick } from "./ai-quick.js";
import { feelingsEl } from "./feelings.js";
import { articleMetaRows, cardLinks, fromLink, idChip, indexLinks, sourceLinkEl } from "./metadata.js";
import { indexesWith } from "../../models/index-rules.js";
import { musicViewerEl } from "./music.js";
import { canvasViewerEl } from "../canvas/viewer.js";
import { fillSummary, fillTags } from "./tags.js";
import { buildToc } from "./toc.js";

export function renderReaderContent(title, body, day) {
	session.checkboxBody = null;
	readerEyebrowText.textContent = dayLabel(day);
	// A title being typed in Details is never written over by a redraw.
	if (document.activeElement !== readerTitle) readerTitle.textContent = title || "";
	syncTitleEdit();
	syncDocHead();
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
	// The card's own boxes are ticked right here (controllers/reader/checklist.js); an
	// earlier version's, or a fetched page's, only show.
	const cur = currentReaderNote();
	const tickable = session.preview < 0 && !!cur && !isReadOnly(cur) && body === cur.body;
	if (tickable) session.checkboxBody = body;
	readerBody.innerHTML = quote ? quoteNoteToCardHTML(quote) : markdownToCardHTML(body, { smartCheckboxes: tickable });
	let taskIndex = 0;
	readerBody.querySelectorAll('input[type="checkbox"]:not([data-smart-checkbox])').forEach((cb) => {
		const editable = tickable && !cb.closest("table");
		cb.disabled = !editable;
		if (editable) cb.dataset.checkboxIndex = String(taskIndex++);
		labelCheckbox(cb);
	});
	readerBody.querySelectorAll("img").forEach((img) => (img.draggable = false));
	addCodeCopy(readerBody);
	// A canvas kept in the note as Mermaid is drawn in place of its code (loaded the first time).
	if (readerBody.querySelector("pre > code.language-mermaid")) {
		const body = readerBody;
		import("../canvas/inline-canvas.js")
			.then((m) => {
				m.drawCanvasBlocks(body);
				buildToc();
			})
			.catch(() => {});
	}
	if (pictures) readerBody.querySelectorAll("img").forEach(addPictureColors);
	resolveWikilinks(readerBody);
	buildToc();
	if (session.preview < 0) paintComments();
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
	// A canvas card: its board to look around, and a button to change it on the Canvas.
	if (isCanvas(n)) {
		renderReaderContent(n.title, "", activityDay(n));
		readerBody.replaceChildren(canvasViewerEl(n));
		renderComments();
		return;
	}
	renderReaderContent(n.title, isWebArticle(n) ? webArticleText(n) : isPostCard(n) ? substackNoteText(n) : n.body, activityDay(n));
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
	// A PDF read as plain text: its words page by page, scanned pages by OCR.
	else if (isDocument(n) && session.plainText === n.id) {
		const text = pdfTextEl(n, () => {
			const cur = currentReaderNote();
			if (!cur || cur.id !== n.id || !readerBody.contains(text)) return;
			applyHighlights(readerBody, cur.highlights);
			paintComments();
			paintBookmarks();
			// The outline: the headings Marker found.
			buildToc();
		});
		readerBody.replaceChildren(text);
		buildToc();
		return;
	}
	// A PDF reads right here, its pages one under another, like an article. Its
	// words arrive a moment later; its marks and pins go on once they're in.
	else if (isDocument(n)) {
		const pages = pdfPagesEl(n, () => {
			const cur = currentReaderNote();
			if (!cur || cur.id !== n.id || !readerBody.contains(pages)) return;
			applyHighlights(readerBody, cur.highlights);
			paintComments();
			paintBookmarks();
			paintPins(cur);
		});
		readerBody.replaceChildren(pages);
		return;
	}
	// A picture or PDF kept in the note shows as its file below; the link itself says nothing more.
	else if (isFileCard(n) && cardLink(n.body)) readerBody.replaceChildren();
	// Nor does any other link card (a book, a film, a product…) whose text is
	// only its own link: the card shows what it is, and Source in its
	// metadata opens the page.
	else if (n.article && cardLink(n.body)) readerBody.replaceChildren();
	else if (!parsePaletteNote(n.body)) applyHighlights(readerBody, n.highlights);
	// A Substack Note's (or social post's) pictures: under its words, to swipe through like a carousel's.
	const slides = substackNoteSlides(n);
	if (slides.length) readerBody.append(carouselViewerEl({ article: { title: n.article.title, slides } }));
	framePictures(readerBody);
	paintBookmarks();
	paintPins(n);
	// The comments list again, now the pictures its pins are on are in.
	renderComments();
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

/** The "Read as text" button: on a PDF, pressed while its Markdown is shown instead of its pages. */
export function syncTextButton(n) {
	readerTextBtn.hidden = !isDocument(n) || session.preview >= 0;
	const on = session.plainText === n.id;
	readerTextBtn.setAttribute("aria-pressed", String(on));
	const label = on ? "Show the pages" : "Read as text";
	readerTextBtn.setAttribute("aria-label", label);
	readerTextBtn.title = label;
	syncPageNumsButton(n);
}

/** The page-number button: only while a PDF is read as text; pressed while the numbers show at the side. */
export function syncPageNumsButton(n) {
	const on = !!n && session.plainText === n.id;
	readerPageNumsBtn.hidden = !on || session.preview >= 0;
	readerPageNumsBtn.setAttribute("aria-pressed", String(session.pageNums));
	const label = session.pageNums ? "Hide page numbers" : "Show page numbers";
	readerPageNumsBtn.setAttribute("aria-label", label);
	readerPageNumsBtn.title = label;
	readerBody.classList.toggle("reader__body--page-nums", on && session.pageNums);
}

/** Whether a card opens as text: a PDF whose Markdown Marker has read and the note keeps. */
export const opensAsText = (n) => isDocument(n) && !!notePdfPages(n);

export function syncSortButton(n) {
	readerSortBtn.hidden = !isChecklist(n) || session.preview >= 0;
	readerSortBtn.setAttribute("aria-pressed", String(!!n.sortChecked));
}

// The kinds of card whose title is big in the reader; the rest have a small one.
const BIG_TITLE = ["", "note", "checklist", "article", "wikipedia", "webpage", "recipe"];

// The kinds of card that are mainly something to see, play or flip through
// (or a quote, set large on its own):
// it opens whole, and the date, source, title and facts wait under it (above
// the buttons and metadata). Articles and other cards to read keep them on top.
const MEDIA_FIRST = ["canvas", "quote", "video", "ted", "carousel", "image", "gallery", "music", "album", "playlist", "font", "book", "movies", "tv", "product", "pdf", "audio"];

// With room for the panel beside the card, the card's title, date, summary and
// buttons live in the panel's Details tab, and the card itself has the page to
// its own. On a phone, or in a narrow pane, they stay with the card, as before
// (the panel is only a drawer there). Each part leaves a marker where it began.
const roomForPanel = window.matchMedia("(min-width: 900px)");
const homes = new Map();
const HEAD_PARTS = ["#reader-head"];
const QUICK_PARTS = ["#reader-space", "#reader-toc-btn", "#reader-bookmarks-btn", "#reader-text-btn", "#reader-page-nums-btn", "#reader-sort-btn", "#reader-ai-btn", "#reader-edit", "#reader-more"];
const OTHER_PARTS = ["#reader-saved-page", "#reader-summary", "#reader-plot", "#reader-cta"];

function inPanel() {
	return roomForPanel.matches && !document.documentElement.classList.contains("panes-narrow");
}

function moveParts(toPanel) {
	const where = [[HEAD_PARTS, "#details-head"], [QUICK_PARTS, "#details-quick"], [OTHER_PARTS, "#details-parts"]];
	for (const [ids, target] of where) {
		for (const id of ids) {
			const el = $(id);
			if (!el) continue;
			if (!homes.has(id)) {
				const marker = document.createComment(id);
				el.before(marker);
				homes.set(id, marker);
			}
			if (toPanel) $(target).append(el);
			else if (id !== "#reader-head" && el.previousSibling !== homes.get(id)) homes.get(id).after(el);
		}
	}
}

/**
 * Puts the reader's head (date, source, title, facts) and its buttons in the
 * panel's Details tab when there's room; otherwise above the card, or under
 * it for a card that is MEDIA_FIRST.
 */
export function placeReaderHead(n) {
	const below = !!n && MEDIA_FIRST.includes(cardType(n));
	reader.classList.toggle("reader--media-first", below);
	const toPanel = inPanel();
	reader.classList.toggle("reader--details-panel", toPanel);
	moveParts(toPanel);
	syncTitleEdit();
	syncDocHead(n);
	if (toPanel) return;
	// Under the stage (the card's own content), which then fills the first screen.
	const stage = $("#reader-stage");
	if (below) {
		if (readerHead.previousElementSibling !== stage) stage.after(readerHead);
	} else if (readerHead.nextElementSibling !== stage) stage.before(readerHead);
}

const docHead = $("#reader-doc-head");
const docSource = $("#reader-doc-source");
const docTitle = $("#reader-doc-title");

/**
 * With the head in Details, a note or an article to read still shows its source
 * and title over its words (the date stays in Details, where it opens the
 * versions): without them the page felt like it had lost its name.
 */
export function syncDocHead(n = session.note) {
	const show = inPanel() && !!n && BIG_TITLE.includes(cardType(n) || "");
	docHead.hidden = !show;
	if (!show) return;
	docTitle.textContent = readerTitle.textContent;
	const source = $("#reader-source");
	docSource.hidden = source.hidden;
	docSource.replaceChildren(...[...source.childNodes].map((c) => c.cloneNode(true)));
	for (const a of ["href", "target", "rel", "aria-label"]) {
		if (source.hasAttribute(a)) docSource.setAttribute(a, source.getAttribute(a));
		else docSource.removeAttribute(a);
	}
}
// A title typed in Details shows over the words as it is typed.
readerTitle.addEventListener("input", () => {
	if (!docHead.hidden) docTitle.textContent = readerTitle.textContent;
});

/**
 * In Details (a computer's panel) the title is a place to type: a click puts
 * the cursor in it, and Enter or leaving saves it (controllers/reader/title-edit.js).
 * Not on an earlier version, and not on a phone, where the title is over the card.
 */
export function syncTitleEdit() {
	const on = inPanel() && session.preview < 0 && !!currentReaderNote();
	if (on) {
		readerTitle.contentEditable = "plaintext-only";
		readerTitle.spellcheck = false;
		readerTitle.setAttribute("role", "textbox");
		readerTitle.setAttribute("aria-label", "Title");
		readerTitle.dataset.placeholder = "Add a title";
		readerTitle.title = "Click to rename";
	} else if (readerTitle.isContentEditable) {
		readerTitle.blur();
		readerTitle.removeAttribute("contenteditable");
		for (const a of ["role", "aria-label", "data-placeholder", "title", "spellcheck"]) readerTitle.removeAttribute(a);
	}
	reader.classList.toggle("reader--title-edit", on);
}

/** The room changed (a window resize, a pane split): the parts go where they belong now. */
export function watchReaderRoom() {
	let last = inPanel();
	const check = () => {
		if (inPanel() === last) return;
		last = inPanel();
		placeReaderHead(session.note);
	};
	roomForPanel.addEventListener("change", check);
	new MutationObserver(check).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
}

/** "1 file · 46.1 MB", or "3 files · 2.4 MB". */
function filesLabel(list) {
	const bytes = list.reduce((sum, a) => sum + (a.size || 0), 0);
	return [`${list.length} file${list.length === 1 ? "" : "s"}`, attView.sizeLabel(bytes)].filter(Boolean).join(" · ");
}

export function fillReader(n) {
	placeReaderHead(n);
	fillArticleParts(n);
	syncDocHead(n);
	session.preview = -1;
	delete reader.dataset.preview;
	readerOld.hidden = true;
	renderReaderBody(n);
	// A carousel's slides (a product's options too) are shown already: not again
	// as files below. Nor is a PDF card's own PDF: its pages are the card, and
	// the Download button under the metadata saves it.
	const slideIds = n.article && Array.isArray(n.article.slides) ? new Set(n.article.slides.map((s) => s && s.fileId)) : null;
	const ownPdf = isDocument(n) ? pdfFile(n) : null;
	const files = (n.attachments || []).filter((a) => !(slideIds && slideIds.has(a.id)) && a !== ownPdf);
	readerAtts.replaceChildren(
		// A picture shows whole at its own shape (styles/components/attachments.css).
		...files.map((meta) => attView.attachmentEl(meta)),
	);
	files.forEach((meta, i) => {
		// A wide picture's own card is what scrolls (styles/reader/long-pictures.css).
		const card = readerAtts.children[i];
		if (meta.kind === "image") markLongToScroll(card.querySelector("img"), card, card, meta);
	});
	readerAtts.hidden = !files.length;
	// A fetched article reads like a book (serif text, hyphenated in its own
	// language) and is read-only: the read/edit switch goes away.
	const article = isArticle(n);
	reader.classList.toggle("reader--article", article);
	// A canvas fills the reader's whole side, its notes beside it (styles/pages/canvas.css).
	reader.classList.toggle("reader--canvas", isCanvas(n));
	// Only articles and notes keep the big title; anything else gets a small one.
	reader.classList.toggle("reader--small-title", !BIG_TITLE.includes(cardType(n)));
	// A PDF is read-only too.
	$("#reader-edit").hidden = isReadOnly(n);
	describePictures(n);
	syncSortButton(n);
	syncTextButton(n);
	if (article && n.article.lang) readerBody.lang = n.article.lang;
	else readerBody.removeAttribute("lang");
	const words = wordCount(n);
	readerReadtime.textContent = readingTime(words);
	readerReadtime.hidden = !(article || words >= 3 * 230);
	// Edited shows only when it says something new: a card never changed was
	// edited the day it was added. Words and reading time share a row.
	const added = fullDate(n.createdAt);
	const edited = fullDate(n.updatedAt || n.createdAt);
	const rows = [
		["Added", added],
		...(edited !== added ? [["Edited", edited]] : []),
		// A card of files and no words says how much it holds, not "0 words".
		!words && n.attachments?.length ? ["Files", filesLabel(n.attachments)] : ["Length", words ? `${words.toLocaleString()} word${words === 1 ? "" : "s"} · ${readingTime(words)}` : "No words"],
	];
	if (n.article) {
		rows.push(["Source", sourceLinkEl(n.article)], ...articleMetaRows(articleDetails(n)), ["Fetched", fullDate(n.article.fetchedAt)]);
	}
	fillSummary(n);
	fillTags(n);
	fillChildCards(n);
	fillSameDay(n);
	fillExtras(n);
	// The words read off a card's pictures stay for search, not for About this card.
	$("#reader-feelings").replaceChildren(feelingsEl(n));
	if (n.backOn) rows.push(["Comes back", backLabel(n.backOn)]);
	rows.push(["ID", idChip(n)]);
	// The AI is a quick button now, not a metadata row (views/reader/ai-quick.js).
	paintAiQuick(n);
	if (n.from) rows.push(["From", fromLink(n.from)]);
	// A note on a card says which card, and its place there (models/child-cards.js).
	const parent = parentOf(state.notes, n);
	if (parent) rows.push([`Card #${childNumber(state.notes, n)} on`, cardLinks([parent])]);
	// Backlinks: every card whose [[links]] point here, each one a tap away.
	const linked = backlinks(n);
	if (linked.length) rows.push(["Linked From", cardLinks(linked)]);
	// The Index entries that point to this card, each a tap away.
	const indexed = indexesWith(state.indexes, "note", n.id);
	if (indexed.length) rows.push(["In Index", indexLinks(indexed)]);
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
