// What kind of note a note is, and facts about it the views need.
import { splitByline, trimLeftovers } from "../utils/article-text.js";
import { dayKey } from "../utils/dates.js";
import { isChecklistMarkdown, isEmptyMarkdown, parseImageNote, parseQuoteNote } from "../utils/markdown.js";
import { parsePaletteNote } from "../utils/palette.js";
import { parseCodeNote, parseContactNote, parseCountdownNote, parseTableNote } from "../utils/note-kinds.js";
import { bareSrc } from "../utils/picture-width.js";
import { withoutDataImages } from "../utils/data-images.js";
import { aroundPictures } from "../utils/held-pictures.js";
import { noteType, textType } from "./card-types.js";
import { isSocialPost, SOCIAL_TYPES } from "./social.js";

// Pasted images live in the markdown as base64 data URLs. They are pulled
// out of copied/shared text (they would be megabytes of gibberish) and shared
// as real image files instead.
// A layout or size mark right after one (`{: .left width=40%}`, models/picture-layout.js) goes with it.
export const DATA_IMAGE_RE = /!\[[^\]]*\]\((data:image\/[^)\s]+)(?:\s+"[^"]*")?\)(?:\{:[^}\n]{1,40}\})?/g;

export function noteText(n) {
	const body = aroundPictures(n.body, (text) => text.replace(DATA_IMAGE_RE, "").replace(/\n{3,}/g, "\n\n").trim());
	let text = n.title ? `${n.title}\n\n${body}` : body;
	if (hasAttachments(n)) text = [text, `Attached: ${n.attachments.map((a) => a.name).join(", ")}`].filter(Boolean).join("\n\n");
	return n.article ? `${text}\n\n${articleCredit(n)}` : text;
}

/** A video card: YouTube, Vimeo, Dailymotion, TikTok, a TED talk, or a video file. */
export function isVideo(n) {
	return !!(n && n.article && (n.article.kind === "youtube" || n.article.type === "video" || n.article.type === "ted"));
}

/** A tall video, shown 9:16: a YouTube Short (a /shorts/ link) or a TikTok. */
export function isShort(n) {
	return isVideo(n) && (/\/shorts\//i.test(n.article.link || n.body || "") || !!(n.article.media && n.article.media.tall === true));
}

/** A fetched article (not a video): read-only, set like a book in the reader. */
export function isArticle(n) {
	return !!(n && n.article && !isVideo(n));
}

/** A card whose thing is a file saved in the note: a picture, a PDF, a carousel's slides. */
export function isFileCard(n) {
	return !!(n && n.article && ["image", "pdf", "carousel"].includes(n.article.type));
}

/** An article fetched from any page other than Wikipedia, YouTube or GitHub. */
export function isWebArticle(n) {
	return !!(n && n.article && n.article.kind === "web");
}

/**
 * A web article's text as the reader shows it. Articles saved before these
 * were tidied at fetch time show without their site's leftovers ("No posts")
 * and without the "By Jane Doe · March 3, 2024" line they open with, which
 * shows with the article's details instead (articleDetails).
 */
export function webArticleText(n) {
	return splitByline(trimLeftovers(n.body)).body;
}

/** A link card's details; a web article's author and date filled in from its opening line when the page gave none. */
export function articleDetails(n) {
	const a = n.article;
	if (!isWebArticle(n) || (a.byline && a.publishedAt)) return a;
	const lead = splitByline(trimLeftovers(n.body));
	return { ...a, byline: a.byline || lead.byline, publishedAt: a.publishedAt || lead.date };
}

// Cards a page says it is (an event, a place, a home…): one shape for all,
// with a line of the facts that matter (views/cards/fact-card.js). They're
// kept as web pages (kind "web"), so a version of the app from before them
// shows one as a plain web card instead of nothing.
export const FACT_TYPES = ["event", "place", "listing", "podcast", "app", "game", "course", "job", "paper", "design"];
/** An app with its icon: drawn as the icon on a card of its own, its name under it (views/cards/fact-card.js: appCardEl). */
export const isAppCard = (n) => !!(n && n.article && n.article.type === "app" && n.article.image);
export const isFactCard = (n) => !!(n && n.article && FACT_TYPES.includes(n.article.type));

/** A web article (or webpage, or recipe) whose card is its cover picture. */
export function hasCover(n) {
	return !!(n && n.article && (n.article.kind === "web" || n.article.type === "recipe") && n.article.image) && !isFactCard(n) && !isConversation(n);
}

// Cards that are a picture of the thing with its name under it, like a
// shelf: a book (drawn as a book), a film (its poster on film stock) and a
// product (with its price).
const SHOWCASE = ["book", "movies", "tv", "product", "music", "album", "playlist"];

export function isShowcase(n) {
	return !!(n && n.article && SHOWCASE.includes(n.article.type));
}

// ---- Article covers ---------------------------------------------------------------
//
// A web article's cover can be swapped for any picture in the article, its
// original cover, or a picture from the device. The site's own cover is kept
// (article.originalImage), so it stays on offer after a change.

/** Whether a card's cover can be changed: any card that shows a picture, but not videos or repositories. */
export function canChangeCover(n) {
	return !!(n && n.article && !["youtube", "github"].includes(n.article.kind) && !["repo", "font", "ai-chat", "reddit", "substack-note", ...SOCIAL_TYPES].includes(n.article.type));
}

/** Whether a card is a Shopee or Lazada product, which can be filled in from a saved page. */
export function isShopProduct(a) {
	return !!(a && a.type === "product" && (a.source === "Shopee" || a.source === "Lazada"));
}

/** The pictures a cover can be chosen from: the site's cover first, then the article's own, a product's options, then the page's, in order. */
export function coverCandidates(n) {
	const a = n.article;
	const srcs = [a.originalImage ?? a.image];
	for (const m of (n.body || "").matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g)) {
		const src = bareSrc(m[1].replace(/\\([!-/:-@[-`{-~])/g, "$1"));
		if (/^(?:https?:|data:image\/)/i.test(src)) srcs.push(src);
	}
	if (a.type === "product" && Array.isArray(a.slides)) srcs.push(...a.slides.map((s) => s && s.src).filter((s) => /^https:\/\//.test(s || "")));
	srcs.push(...(a.pictures || []));
	return [...new Set(srcs.filter(Boolean))];
}

export function articleCredit(n) {
	const license = n.article.license ? ` (${n.article.license})` : "";
	return `Source: ${n.article.source}, ${n.article.url}${license}`;
}

export function hasAttachments(n) {
	return !!(n && n.attachments && n.attachments.length);
}

/** Only files, no text: the attachment cards are the whole card. */
export function attachmentNote(n) {
	return hasAttachments(n) && isEmptyMarkdown(n.body) ? n.attachments : null;
}

/** The one file a note is, when it's only that file (no text, nothing else). */
export function soloFile(n) {
	const files = attachmentNote(n);
	return files && files.length === 1 ? files[0] : null;
}

const isPdfFile = (a) => !!a && (a.type === "application/pdf" || /\.pdf$/i.test(a.name || ""));

/** A video kept in the note (a file from the device): its own card. */
export function isLocalVideo(n) {
	const f = soloFile(n);
	return !!f && f.kind === "video";
}

/** A recording or song kept in the note: its own card, a CD. */
export function isLocalAudio(n) {
	const f = soloFile(n);
	return !!f && f.kind === "audio";
}

/** A song link: drawn as a CD, like a recording kept in the note. */
export function isSongLink(n) {
	return !!(n && n.article && n.article.type === "music");
}

/** A PDF, linked or kept in the note: a document card. */
export function isDocument(n) {
	return !!(n && ((n.article && n.article.type === "pdf") || isPdfFile(soloFile(n))));
}

/** The PDF a note keeps, if any (a document card's, or one attached). */
export function pdfFile(n) {
	return (n && (n.attachments || []).find(isPdfFile)) || null;
}

/** A canvas saved as a card: it opens in the Canvas tab (models/canvas.js). */
export function isCanvas(n) {
	return !!(n && !n.article && n.canvas && Array.isArray(n.canvas.pages));
}

/** Cards that can't be edited in the note editor: fetched articles, PDFs (linked or kept), and canvases (edited on the Canvas). */
export function isReadOnly(n) {
	return isArticle(n) || isDocument(n) || isCanvas(n);
}

/**
 * A card that is a page of its text: any article with no picture on its card
 * (Medium, Wikipedia, a web article without a cover, even with pictures
 * inside), and any other web page with neither a cover nor a picture inside.
 */
export function isTextPage(n) {
	const a = n && n.article;
	// (Wikipedia has a card of its own: views/cards/article-card.js.)
	if (!a || hasCover(n) || a.kind === "wikipedia" || a.type === "product" || isFactCard(n) || isConversation(n) || (n.body || "").trim().length <= 80) return false;
	if (a.type === "article") return true;
	return a.kind === "web" && !a.image && !/!\[[^\]]*\]\(/.test(n.body || "");
}

/**
 * The reader's call to action for a card, by what it is: what the button
 * says ("Already watched") and what it's marked once done ("Watched").
 * A product also gets a "Buy on Shopee" button (views/reader/extras.js).
 */
export function doneWords(n) {
	const type = cardType(n);
	if (["video", "ted", "movies", "tv"].includes(type)) return { ask: "Already watched", done: "Watched" };
	if (["music", "album", "playlist", "audio", "podcast"].includes(type)) return { ask: "Already listened", done: "Listened" };
	if (type === "product") return { ask: "Already bought", done: "Bought" };
	if (DONE_WORDS[type]) return { ask: `Already ${DONE_WORDS[type].toLowerCase()}`, done: DONE_WORDS[type] };
	return { ask: "Already read", done: "Read" };
}

// What "done" is called for the newer kinds: an event is gone to, a job applied for.
const DONE_WORDS = { event: "Went", place: "Visited", listing: "Toured", app: "Tried", game: "Played", course: "Finished", job: "Applied", design: "Seen" };

export function doneLabel(n) {
	const when = n.doneAt ? new Date(n.doneAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
	return `${doneWords(n).done}${when ? ` · ${when}` : ""}`;
}

/**
 * A card's type: a link card's own, or for a note written here "note" (any
 * text, plain or rich), "checklist" (mostly to-dos), "palette" (only colors),
 * "quote" (a quotation, maybe with who said it),
 * or with only pictures in it (in the text or attached) "image" for one and
 * "gallery" for several; a video, recording or PDF kept on its own is
 * "video", "audio" or "pdf". Other files on their own are none of these.
 */
// What kind of card a note is: asked about every card many times over (drawing,
// search's suggestions, Same Space, settings), and working it out reads the
// whole note. So it's remembered per note, for as long as its text, canvas,
// link card and files are the same ones.
const typeKnown = new WeakMap();

export function cardType(n) {
	if (!n || typeof n !== "object") return workOutCardType(n);
	const had = typeKnown.get(n);
	if (had && had.body === n.body && had.article === n.article && had.attachments === n.attachments && had.canvas === n.canvas) return had.type;
	const type = workOutCardType(n);
	typeKnown.set(n, { body: n.body, article: n.article, attachments: n.attachments, canvas: n.canvas, type });
	return type;
}

/**
 * How many cards there are of each kind, most first: [[type, count], …].
 * A note that fits no kind is counted as "note". The Debug page and its
 * report show it, since some kinds (covers, galleries) cost far more to
 * draw than others.
 */
export function cardTypeCounts(notes) {
	const counts = new Map();
	for (const n of notes) {
		const type = cardType(n) || "note";
		counts.set(type, (counts.get(type) || 0) + 1);
	}
	return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

function workOutCardType(n) {
	const type = noteType(n);
	if (type || !n) return type;
	if (isCanvas(n)) return "canvas";
	if (isLocalVideo(n)) return "video";
	if (isLocalAudio(n)) return "audio";
	if (isDocument(n)) return "pdf";
	const pictures = imageNote(n) || attachmentNote(n);
	if (pictures) {
		if (!pictures.every((p) => !p.kind || p.kind === "image")) return "";
		return pictures.length > 1 ? "gallery" : "image";
	}
	// A picture pasted into the words (hundreds of KB of its data in the text)
	// can't be part of a contact, a countdown, a palette or a quote, so those
	// aren't looked for: reading all that data for each of them was most of the
	// time spent sorting cards into kinds at start. (A table's cells can hold one.)
	const pasted = (n.body || "").length > 20000 && withoutDataImages(n.body) !== n.body;
	// A note that is one block of code, a table, a contact or a name and a date
	// is that kind of card (utils/note-kinds.js); anything more and it's a note.
	if (!hasAttachments(n)) {
		if (parseCodeNote(n.body)) return "code";
		if (parseTableNote(n.body)) return "table";
		if (!pasted && parseContactNote(n.body)) return "contact";
		if (!pasted && parseCountdownNote(n.body)) return "countdown";
	}
	// A note that is only colors is a palette card.
	if (!pasted && !hasAttachments(n) && parsePaletteNote(n.body)) return "palette";
	// A note that is only a quotation ("…" — someone) is a quote card.
	if (!pasted && !hasAttachments(n) && parseQuoteNote(n.body)) return "quote";
	return textType(n.body);
}

/**
 * A note whose body is only images (no text) shows as an image card: one
 * image fills the card, two or more make a gallery. A title doesn't change
 * that; it shows under the card like any other.
 */
export function imageNote(n) {
	return hasAttachments(n) ? null : parseImageNote(n.body);
}

// A content edit (not a date change) moves a card to the top of the thread:
// it sorts and groups by when it was last written, not only when it was made.
export function activityAt(n) {
	return n.editedAt && n.editedAt > n.createdAt ? n.editedAt : n.createdAt;
}
export function activityDay(n) {
	return activityAt(n) === n.createdAt ? n.dayKey : dayKey(new Date(n.editedAt));
}
export const byActivity = (a, b) => (activityAt(a) < activityAt(b) ? 1 : -1);

/** A Substack Note: its words and pictures on a card of their own. */
export function isSubstackNote(n) {
	return !!(n && n.article && n.article.type === "substack-note" && n.article.post && typeof n.article.post === "object");
}

/** A Substack Note's words for the reader: its pictures left out (they show as a carousel, substackNoteSlides). */
export function substackNoteText(n) {
	return (n.body || "").replace(/^[ \t]*!\[[^\]]*\]\([^)]*\)(?:\{:[^}\n]{1,40}\})?[ \t]*$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}

/** A post's card: a Substack Note, or a social post (models/social.js) drawn like one. */
export function isPostCard(n) {
	return isSubstackNote(n) || isSocialPost(n);
}

/** A post card's pictures as carousel slides ({ src } or { fileId }), or [] when it has none. */
export function substackNoteSlides(n) {
	const imgs = isPostCard(n) && Array.isArray(n.article.post.images) ? n.article.post.images : [];
	return imgs.filter((x) => x && (typeof x.fileId === "string" || /^https:\/\//i.test(x.src || ""))).map((x) => (typeof x.fileId === "string" ? { fileId: x.fileId, src: "" } : { src: x.src }));
}

// An AI chat, a Reddit thread, a Hacker News post or a Stack Exchange question: a card of messages.
const CONVERSATIONS = ["ai-chat", "reddit", "hn", "stack"];

/** Whether a card is a conversation (see CONVERSATIONS). */
export function isConversation(n) {
	return !!(n && n.article && CONVERSATIONS.includes(n.article.type));
}

export function conversationMessages(n) {
	const c = n.article.chat || n.article.thread;
	return (c && Array.isArray(c.messages) ? c.messages : []).filter((m) => m && typeof m.text === "string" && (m.text.trim() || m.role === "op"));
}

// ---- Checklists ------------------------------------------------------------------
//
// A checklist note opens ready to tick and type (edit mode), and can keep its
// ticked items below the rest ("checked last", saved on the note).

export const isChecklist = (n) => !!n && !n.article && isChecklistMarkdown(n.body);

// ---- A book's plot, or its details ----------------------------------------------
//
// A novel has a plot. A non-fiction book has none, so the same panel under it
// is named "Details". The AI says which a book is when it writes the summary
// (article.book.fiction); for books saved before that, the tags tell.
const FICTION_TAGS = /\b(fiction|novel|novella|fantasy|romance|thriller|mystery|sci-fi|science fiction|horror|dystopia|dystopian|fairy tale|short stories|graphic novel|manga|young adult|literary|magical realism|crime)\b/i;
const NONFICTION_TAGS = /\b(non-?fiction|self-help|business|psychology|history|biography|memoir|science|philosophy|productivity|economics|cooking|cookbook|guide|essays|design|programming|health|finance|politics|education|religion|spirituality|technology|leadership|marketing|writing|reference|textbook|habits|management)\b/i;

/** Whether a book card is non-fiction: by what the AI said, else by its tags (a film never is). */
export function isNonFiction(n) {
	const a = n && n.article;
	if (!a || a.type !== "book") return false;
	if (a.book && typeof a.book.fiction === "boolean") return !a.book.fiction;
	const words = [...(n.tags || []), ...((a.book && a.book.categories) || [])].join(" · ");
	// "non-fiction" has "fiction" in it: looked for first.
	if (/\bnon-?fiction\b/i.test(words)) return true;
	if (FICTION_TAGS.test(words)) return false;
	return NONFICTION_TAGS.test(words);
}

/** What the panel under a book or film is called: "Plot", or "Details" for a non-fiction book. */
export const plotLabel = (n) => (isNonFiction(n) ? "Details" : "Plot");
