// Sincerely Yours — main app module.
import "./style.css";
import { registerSW } from "virtual:pwa-register";
import { db, uid } from "./db.js";
import { dayKey, dayLabel, time12 } from "./dates.js";
import { QUESTIONS } from "./questions.js";
import { showSheet, hideSheet, isSheetOpen, toast } from "./sheet.js";
import { openPicker } from "./timepicker.js";
import { openDatePicker } from "./datepicker.js";
import * as drive from "./drive.js";
import { startGoogleSignIn, finishGoogleSignIn, signOutGoogle, hasRefreshToken, isSignedIn } from "./client-auth.js";
import * as rem from "./reminders.js";
import * as bio from "./biometric.js";
import { EXPORT_SIGNATURE, EXPORT_VERSION } from "./config.js";
import { createBodyEditor } from "./body-editor.js";
import { parsePaletteNote, paletteStrip, colorName, inkOn } from "./palette.js";
import { cardLink, youtubeLink, fetchCard, linkSourceName, imageAsDataURL, trimLeftovers, splitByline, mediumStory, ArticleError } from "./article.js";
import { CARD_TYPES, NOTE_TYPES, TYPE_LABEL, typeIcon, noteType, textType } from "./cards/types.js";
import { logo } from "./cards/logos.js";
import { loadCardFont } from "./cards/font.js";
import { firecrawlSince, mayUseFirecrawl, deviceUsage, accountUsage, cachedCard, cacheCard } from "./cards/firecrawl.js";
import { fileToDataURL, downloadImage, imageBlob } from "./image-compress.js";
import { zipFiles } from "./zip.js";
import { singleWord, lookUp, definitionEl } from "./dictionary.js";
import { setWikiProvider, wikiIcon } from "./wikilinks.js";
import * as att from "./attachments.js";
import { HIGHLIGHT_COLORS, applyHighlights, highlightFromRange, normalizeHighlights } from "./highlights.js";
import { bookAIcon, bookmarkIcon, copyIcon, filePlusIcon, messageSquareIcon, trashIcon } from "./lucide-icons.js";
import {
	markdownToCardHTML,
	setCheckboxInMarkdown,
	isEmptyMarkdown,
	parseImageNote,
	parseQuoteNote,
	quoteNoteToCardHTML,
	trimMarkdown,
	wikilinkTargets,
	isChecklistMarkdown,
	sortChecklistMarkdown,
} from "./markdown-preview.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// The database is upgrading (db.js) but another open copy of the app on the
// old version is holding it; nothing can load or save until that copy closes.
window.addEventListener("sy-db-blocked", () => {
	showSheet({
		title: "Close your other tabs",
		text: "Sincerely Yours is updating, and it is still open in another tab or window. Close the others, then reload this one.",
		actions: [{ label: "Reload", style: "white", onClick: () => location.reload() }],
	});
});

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
	notes: [], // newest first
	deleted: {}, // id -> deletedAt (ISO); lets a delete win over an older copy on another device
	query: "",
	name: "",
	driveBackup: false,
	pendingBackup: false,
	googleLinked: false, // true after a successful Google sign-in until log out / delete
	needsSignIn: false, // Google can no longer renew access quietly; show the sign-in button
	avatar: "", // Google profile picture (data URL) once signed in; empty shows the &
	biometricEnabled: false,
	bioSupported: false,
	theme: "system", // "system" | "light" | "dark"
	textSize: "1", // "1" | "1.2" | "1.3" | "1.4" | "1.5" (multiplier on base text)
	showDates: true, // false: no day labels, every card in one grid
	editing: null, // note being edited, or null for a new one
	draft: { title: "", body: "", files: [] }, // files: attachment metadata; the blobs are already in IndexedDB
	lastQuestion: -1,
	readerNotesHidden: false, // reader: the note pane / bar is tucked away
	wrap: false, // Display > Wrap tables and code (Alt+Z); off: they keep their lines and scroll sideways
	columns: 3, // Display > Columns on a computer (1024px and wider): 3, 4 or 5
};

const app = $("#app");
const home = $("#home");
const thread = $("#thread");
const threadInner = $("#thread-inner");
const searchWrap = $("#search-wrap");
const searchInput = $("#search");
const searchClear = $("#search-clear");
const avatarImg = $("#avatar-img");
const avatarLetter = $("#avatar-letter");

async function loadState() {
	state.notes = await db.allNotes();
	state.deleted = await db.getSetting("deleted", {});
	state.name = await db.getSetting("name", "");
	state.driveBackup = await db.getSetting("driveBackup", false);
	state.pendingBackup = await db.getSetting("pendingBackup", false);
	state.googleLinked = await db.getSetting("googleLinked", false);
	state.remoteSeen = await db.getSetting("remoteSeen", "");
	state.avatar = await db.getSetting("avatar", "");
	state.biometricEnabled = await db.getSetting("biometricEnabled", false);
	state.theme = await db.getSetting("theme", "system");
	state.textSize = normalizeTextSize(await db.getSetting("textSize", "1"));
	state.showDates = await db.getSetting("showDates", true);
	state.readerNotesHidden = await db.getSetting("readerNotesHidden", false);
	state.wrap = await db.getSetting("wrap", false);
	const columns = await db.getSetting("columns", 3);
	state.columns = [3, 4, 5].includes(columns) ? columns : 3;
	state.draft.files = att.normalizeAttachments(await db.getSetting("draftFiles", []));
	state.bioSupported = await bio.isSupported();
	await rem.loadReminders();
	applyTheme();
	applyTextSize();
	applyBlocks();
}

// The avatar shows the Google profile picture once signed in, otherwise an ampersand.
function setAvatar() {
	const has = !!state.avatar;
	avatarImg.hidden = !has;
	avatarLetter.hidden = has;
	if (has && avatarImg.src !== state.avatar) avatarImg.src = state.avatar;
}
avatarImg.addEventListener("error", () => {
	avatarImg.hidden = true;
	avatarLetter.hidden = false;
});

async function setAvatarSource(src) {
	state.avatar = src || "";
	await db.setSetting("avatar", state.avatar);
	setAvatar();
}

async function setGoogleLinked(on) {
	state.googleLinked = on;
	state.needsSignIn = false;
	await db.setSetting("googleLinked", on);
	if (!on) await setAvatarSource("");
	renderProfile();
	renderData();
}

// ---------------------------------------------------------------------------
// Home thread
// ---------------------------------------------------------------------------

// Pasted images live in the markdown as base64 data URLs. They are pulled
// out of copied/shared text (they would be megabytes of gibberish) and shared
// as real image files instead.
const DATA_IMAGE_RE = /!\[[^\]]*\]\((data:image\/[^)\s]+)(?:\s+"[^"]*")?\)/g;

function noteText(n) {
	const body = n.body.replace(DATA_IMAGE_RE, "").replace(/\n{3,}/g, "\n\n").trim();
	let text = n.title ? `${n.title}\n\n${body}` : body;
	if (hasAttachments(n)) text = [text, `Attached: ${n.attachments.map((a) => a.name).join(", ")}`].filter(Boolean).join("\n\n");
	return n.article ? `${text}\n\n${articleCredit(n)}` : text;
}

/** A video card: YouTube, Vimeo, Dailymotion, TikTok, or a video file. */
function isVideo(n) {
	return !!(n && n.article && (n.article.kind === "youtube" || n.article.type === "video"));
}

/** A tall video, shown 9:16: a YouTube Short (a /shorts/ link) or a TikTok. */
function isShort(n) {
	return isVideo(n) && (/\/shorts\//i.test(n.article.link || n.body || "") || !!(n.article.media && n.article.media.tall === true));
}

/** A fetched article (not a video): read-only, set like a book in the reader. */
function isArticle(n) {
	return !!(n && n.article && !isVideo(n));
}

/** A card whose thing is a file saved in the note: a picture, a PDF, a carousel's slides. */
function isFileCard(n) {
	return !!(n && n.article && ["image", "pdf", "carousel"].includes(n.article.type));
}

/** An article fetched from any page other than Wikipedia, YouTube or GitHub. */
function isWebArticle(n) {
	return !!(n && n.article && n.article.kind === "web");
}

/**
 * A web article's text as the reader shows it. Articles saved before these
 * were tidied at fetch time show without their site's leftovers ("No posts")
 * and without the "By Jane Doe · March 3, 2024" line they open with, which
 * shows with the article's details instead (articleDetails).
 */
function webArticleText(n) {
	return splitByline(trimLeftovers(n.body)).body;
}

/** A link card's details; a web article's author and date filled in from its opening line when the page gave none. */
function articleDetails(n) {
	const a = n.article;
	if (!isWebArticle(n) || (a.byline && a.publishedAt)) return a;
	const lead = splitByline(trimLeftovers(n.body));
	return { ...a, byline: a.byline || lead.byline, publishedAt: a.publishedAt || lead.date };
}

/** A web article (or webpage, or recipe) whose card is its cover picture. */
function hasCover(n) {
	return !!(n && n.article && (n.article.kind === "web" || n.article.type === "recipe") && n.article.image);
}

// Cards that are a picture of the thing with its name under it, like a
// shelf: a book (drawn as a book), a film (its poster on film stock) and a
// product (with its price).
const SHOWCASE = ["book", "movies", "product", "music", "album", "playlist"];

function isShowcase(n) {
	return !!(n && n.article && SHOWCASE.includes(n.article.type));
}

/** A product's price as the shop writes it ("$5", "€12.50"); "" without one. */
function priceLabel(p) {
	if (!p || !Number.isFinite(p.price)) return "";
	try {
		return new Intl.NumberFormat(undefined, { style: "currency", currency: p.currency || "USD", maximumFractionDigits: Number.isInteger(p.price) ? 0 : 2 }).format(p.price);
	} catch (_) {
		return `${p.currency ? `${p.currency} ` : ""}${p.price}`;
	}
}

function showcaseCardEl(n) {
	const a = n.article;
	const title = n.title || a.title;
	const wrap = document.createElement("div");
	wrap.className = `showcase showcase--${a.type}`;
	const art = document.createElement("div");
	art.className = "showcase__art";
	if (a.image) art.append(imageEl({ src: a.image, alt: "" }, "showcase__image"));
	else {
		// No picture: a plain cover, typeset.
		const plain = document.createElement("div");
		plain.className = "showcase__plain";
		const t = document.createElement("span");
		t.className = "showcase__plain-title";
		t.textContent = title;
		plain.append(t);
		const by = a.type === "book" ? (a.book && a.book.authors && a.book.authors[0]) || "" : "";
		if (by) plain.append(Object.assign(document.createElement("span"), { className: "showcase__plain-by", textContent: by }));
		art.append(plain);
	}
	if (a.type === "product" && priceLabel(a.product)) {
		art.append(Object.assign(document.createElement("span"), { className: "showcase__price", textContent: priceLabel(a.product) }));
	}
	// A playlist's covers stack up behind it; the count sits on the front one.
	if (a.type === "playlist" && a.image) art.style.setProperty("--art", `url("${a.image.replace(/["\\\n]/g, "")}")`);
	if (a.type === "playlist" && a.music && Number.isFinite(a.music.count) && a.music.count > 0) {
		art.append(Object.assign(document.createElement("span"), { className: "showcase__count", textContent: `${a.music.count} track${a.music.count === 1 ? "" : "s"}` }));
	}
	if (a.type === "album") art.prepend(Object.assign(document.createElement("span"), { className: "showcase__record" }));
	wrap.append(art);
	return wrap;
}

/** The name under a book, film, product or record: "Brand — Product", "Album — Artist", or the title. */
function showcaseCaption(n) {
	const a = n.article;
	const title = n.title || a.title;
	const brand = a.type === "product" && a.product && typeof a.product.brand === "string" ? a.product.brand : "";
	const artist = a.music && typeof a.music.artist === "string" ? a.music.artist : "";
	return brand && !title.toLowerCase().includes(brand.toLowerCase()) ? `${brand} — ${title}` : artist ? `${title} — ${artist}` : title;
}

// ---- Article covers ---------------------------------------------------------------
//
// A web article's cover can be swapped for any picture in the article, its
// original cover, or a picture from the device. The site's own cover is kept
// (article.originalImage), so it stays on offer after a change.

/** Whether a card's cover can be changed: any card that shows a picture, but not videos, repositories or Wikipedia. */
function canChangeCover(n) {
	return !!(n && n.article && !["youtube", "github", "wikipedia"].includes(n.article.kind) && !["repo", "font", "ai-chat", "reddit"].includes(n.article.type));
}

/** The pictures a cover can be chosen from: the site's cover first, then the article's own, then the page's, in order. */
function coverCandidates(n) {
	const a = n.article;
	const srcs = [a.originalImage ?? a.image];
	for (const m of (n.body || "").matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g)) {
		const src = m[1].replace(/\\([!-/:-@[-`{-~])/g, "$1");
		if (/^(?:https?:|data:image\/)/i.test(src)) srcs.push(src);
	}
	srcs.push(...(a.pictures || []));
	return [...new Set(srcs.filter(Boolean))];
}

function chooseCover(n) {
	// The picture the cover was picked from (its address); the cover itself may be a saved copy.
	const current = n.article.coverSource ?? n.article.image;
	const candidates = coverCandidates(n);
	const grid = document.createElement("div");
	grid.className = "cover-pick";
	const tile = (label, child, onPick, selected = false) => {
		const b = document.createElement("button");
		b.type = "button";
		b.className = `cover-pick__tile${selected ? " cover-pick__tile--current" : ""}`;
		b.setAttribute("aria-label", label);
		if (selected) b.setAttribute("aria-current", "true");
		b.append(child);
		b.addEventListener("click", async () => {
			hideSheet();
			await onPick();
		});
		return b;
	};
	const gallery = document.createElement("span");
	gallery.className = "cover-pick__gallery";
	gallery.innerHTML = `<svg class="icon"><use href="#i-image" /></svg><span>Gallery</span>`;
	grid.append(tile("Choose from your gallery", gallery, pickCoverFromDevice.bind(null, n)));
	// A cover from the gallery isn't among the article's pictures: show it too, as the current one.
	if (current && !candidates.includes(current)) {
		grid.append(tile("Current cover", imageEl({ src: n.article.image, alt: "" }, "cover-pick__image"), () => {}, true));
	}
	candidates.forEach((src, i) => {
		const img = imageEl({ src, alt: "" }, "cover-pick__image");
		img.loading = "lazy";
		grid.append(tile(i === 0 ? "The site's cover" : `Picture ${i} in the article`, img, () => setCover(n, src, i === 0 ? undefined : src), src === current));
	});
	showSheet({ title: "Change Cover", text: "Pick a picture from the article, or one of your own.", content: grid });
}

function pickCoverFromDevice(n) {
	const input = document.createElement("input");
	input.type = "file";
	input.accept = "image/*";
	input.addEventListener("change", async () => {
		const file = input.files[0];
		if (file) await setCover(n, await fileToDataURL(file), "");
	});
	input.click();
}

/** Make `src` the card's cover; `source` is the article picture it came from ("" for the gallery, undefined for the site's own cover). */
async function setCover(n, src, source) {
	const cur = state.notes.find((x) => x.id === n.id);
	if (!cur || !cur.article) return;
	const original = cur.article.originalImage ?? cur.article.image;
	// Kept in the note when the picture can be read, so the card shows offline.
	const image = src === original || src.startsWith("data:") ? src : (await imageAsDataURL(src)) || src;
	const article = { ...cur.article, image, originalImage: original };
	if (source) article.coverSource = source;
	else delete article.coverSource;
	const updated = { ...cur, article, updatedAt: new Date().toISOString() };
	state.notes = state.notes.map((x) => (x.id === updated.id ? updated : x));
	await db.putNote(updated);
	markDirty();
	renderThread({ keepScroll: true });
	if (readerNote && readerNote.id === updated.id) {
		readerNote = updated;
		fillArticleParts(updated);
	}
	toast("Cover changed");
}

function articleCredit(n) {
	const license = n.article.license ? ` (${n.article.license})` : "";
	return `Source: ${n.article.source}, ${n.article.url}${license}`;
}

/** The note's pasted images as File objects, ready for navigator.share. */
function noteImageFiles(n) {
	const files = [];
	for (const [, url] of n.body.matchAll(DATA_IMAGE_RE)) {
		const m = /^data:(image\/[\w.+-]+)(;base64)?,(.*)$/s.exec(url);
		if (!m) continue;
		try {
			const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
			const bytes = new Uint8Array(raw.length);
			for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
			const ext = m[1].split("/")[1].replace("svg+xml", "svg").replace("jpeg", "jpg");
			files.push(new File([bytes], `sincerely-yours-${files.length + 1}.${ext}`, { type: m[1] }));
		} catch (_) {
			/* skip a malformed image */
		}
	}
	return files;
}

function hasAttachments(n) {
	return !!(n && n.attachments && n.attachments.length);
}

/** Only files, no text: the attachment cards are the whole card. */
function attachmentNote(n) {
	return hasAttachments(n) && isEmptyMarkdown(n.body) ? n.attachments : null;
}

/**
 * A card's type: a link card's own, or for a note written here "note" (any
 * text, plain or rich), "checklist" (mostly to-dos), or with only pictures in
 * it (in the text or attached) "image" for one and "gallery" for several.
 * Other files and palettes on their own are none of these.
 */
function cardType(n) {
	const type = noteType(n);
	if (type || !n) return type;
	const pictures = imageNote(n) || attachmentNote(n);
	if (pictures) {
		if (!pictures.every((p) => !p.kind || p.kind === "image")) return "";
		return pictures.length > 1 ? "gallery" : "image";
	}
	if (!hasAttachments(n) && parsePaletteNote(n.body)) return "";
	return textType(n.body);
}

/**
 * Whether a note matches the search. "#word" asks for a tag (a card's type
 * counts as one: "#recipe"); a tag with spaces is searched with dashes
 * ("#rainy-days"). The rest is looked for in the text, tags and summary.
 */
function matches(n, q) {
	if (!q) return true;
	const type = cardType(n);
	const tags = [...(n.tags || []), ...(type ? [type, (TYPE_LABEL[type] || "").toLowerCase()] : [])].map((t) => t.replace(/\s+/g, "-"));
	let text = q;
	for (const m of q.matchAll(/(?:^|\s)#([^\s#]+)/g)) {
		if (!tags.includes(m[1])) return false;
		text = text.replace(m[0], " ");
	}
	text = text.trim();
	if (!text) return true;
	const files = (n.attachments || []).map((a) => a.name).join("\n");
	const comments = (n.comments || []).map((c) => c.text || "").join("\n");
	const card = n.article ? `${n.article.title}\n${n.article.source}\n${n.article.summary || ""}` : "";
	const hay = `${shortId(n)}\n${n.title || ""}\n${n.body}\n${n.annotation || ""}\n${comments}\n${files}\n${dayLabel(n.dayKey)}\n${(n.tags || []).join("\n")}\n${card}`.toLowerCase();
	return hay.includes(text);
}

// ---- Links between notes: [[Title]] ---------------------------------------------
//
// A link names a note by its title (or, for a note without one, its id). It
// shows as a capsule with a paper icon; a link to a note that doesn't exist
// (yet) is drawn dashed and offers to make it. The editor side is wikilinks.js.

const labelCache = new Map(); // id -> { at, label }

/**
 * Every card's ID: the first 8 letters and digits of its unique id
 * ("3f2a9c1d"). It's in the card's metadata, and `[[3f2a9c1d]]` links to
 * the card — the way to link a card that has no title.
 */
function shortId(n) {
	return n.id.replace(/[^a-z0-9]/gi, "").slice(0, 8).toLowerCase();
}

/** What a link to the note says: its title, or its ID when it has none. */
function linkName(n) {
	const title = (n.title || "").trim() || (n.article && n.article.title) || "";
	return title || `#${shortId(n)}`;
}

/** What goes between the brackets to link the note: its title, or its ID. */
function linkTarget(n) {
	return (n.title || "").trim() || shortId(n);
}

/** What a note is called in a link: its title, else the start of what's in it. */
function noteLabel(n) {
	if (n.title && n.title.trim()) return n.title.trim();
	const cached = labelCache.get(n.id);
	if (cached && cached.at === n.updatedAt) return cached.label;
	let label;
	if (n.article) label = n.article.title;
	else if (imageNote(n)) label = "Image";
	else if (attachmentNote(n)) label = n.attachments[0].name;
	else {
		const line = notePlainText({ ...n, title: "" }).split("\n").find((l) => l.trim()) || "";
		label = line.length > 40 ? `${line.slice(0, 40).trim()}…` : line || "Untitled";
	}
	labelCache.set(n.id, { at: n.updatedAt, label });
	return label;
}

function noteKind(n) {
	if (n.article) return TYPE_LABEL[noteType(n)] || "Article";
	if (imageNote(n)) return "Image";
	if (attachmentNote(n)) return "Files";
	if (!hasAttachments(n) && parsePaletteNote(n.body)) return "Palette";
	return "";
}

/** The note a link points at: by id, then by title (any case). */
/** The note a link points at: by id, by title (any case), then by ID ("3f2a9c1d", "#3f2a9c1d"). */
function linkedNote(target) {
	const raw = target.trim();
	const t = raw.toLowerCase();
	const byTitle = state.notes.find((n) => n.id === raw) || state.notes.find((n) => (n.title || "").trim().toLowerCase() === t);
	if (byTitle) return byTitle;
	const id = t.replace(/^#/, "");
	if (!/^[a-z0-9]{6,}$/.test(id)) return null;
	// An ID can be shortened, as long as it still names exactly one card.
	const hits = state.notes.filter((n) => n.id.replace(/[^a-z0-9]/gi, "").toLowerCase().startsWith(id));
	return hits.length === 1 ? hits[0] : null;
}

/** A new, empty note with this title — made from the `[[` picker or a dangling link. */
async function createLinkedNote(title) {
	const now = new Date();
	const note = { id: uid(), title: title.trim(), body: "", createdAt: now.toISOString(), updatedAt: now.toISOString(), dayKey: dayKey(now) };
	state.notes.unshift(note);
	await db.putNote(note);
	markDirty({ now: true });
	renderThread({ keepScroll: true });
	toast(`Created “${note.title}”`);
	return note;
}

setWikiProvider({
	notes: () =>
		state.notes
			.filter((n) => !state.editing || n.id !== state.editing.id)
			.filter((n) => !readerNote || n.id !== readerNote.id)
			.sort(byActivity)
			.map((n) => ({ id: n.id, short: shortId(n), target: linkTarget(n), title: n.title || "", label: noteLabel(n), kind: noteKind(n), type: cardType(n) })),
	create: async (title) => {
		const n = await createLinkedNote(title);
		return { id: n.id, title: n.title, target: linkTarget(n) };
	},
	resolve: (target) => {
		const n = linkedNote(target);
		return n ? { id: n.id, label: linkName(n), type: cardType(n) } : null;
	},
});

/** Fill in the capsules markdown-preview.js left as `a.wikilink[data-wikilink]`. */
function resolveWikilinks(root) {
	root.querySelectorAll("a.wikilink[data-wikilink]").forEach((a) => {
		const target = a.dataset.wikilink;
		const n = linkedNote(target);
		a.classList.toggle("wikilink--missing", !n);
		a.innerHTML = wikiIcon(n && cardType(n));
		const label = document.createElement("span");
		label.className = "wikilink__label";
		label.textContent = n ? linkName(n) : target;
		a.append(label);
		a.href = n ? `#/note/${n.id}` : "#";
		a.removeAttribute("target");
		a.setAttribute("aria-label", n ? `Linked note: ${label.textContent}` : `${target} (no such note yet)`);
		if (n) a.dataset.noteId = n.id;
		else delete a.dataset.noteId;
	});
}

/** A tap on a capsule: open the note, or offer to make it. Returns true when handled. */
function wikilinkClick(e) {
	const a = e.target.closest("a.wikilink");
	if (!a) return false;
	e.preventDefault();
	e.stopPropagation();
	if (a.dataset.noteId) {
		openLinkedNote(a.dataset.noteId);
		return true;
	}
	const title = a.dataset.wikilink;
	showSheet({
		title: "No note yet",
		text: `There's no note called “${title}”. Make one now?`,
		actions: [
			{
				label: "Create note",
				style: "dark",
				onClick: async () => {
					const n = await createLinkedNote(title);
					openLinkedNote(n.id);
				},
			},
			{ label: "Cancel", style: "outline" },
		],
	});
	return true;
}

/** Follows a link to another note, saying which one it opens. */
function openLinkedNote(id) {
	const n = state.notes.find((x) => x.id === id);
	if (!n) return;
	toast(`Moved to “${noteLabel(n)}”`);
	go(`note/${id}`);
}

/** How many notes link here, for the reader's metadata. */
function backlinkCount(n) {
	return state.notes.filter((x) => x.id !== n.id && wikilinkTargets(x.body).some((t) => linkedNote(t) === n)).length;
}

function star(cls, w, h) {
	return `<img class="${cls}" src="/assets/star.svg" alt="" width="${w}" height="${h}">`;
}

/**
 * A note whose body is only images (no text) shows as an image card: one
 * image fills the card, two or more make a gallery. A title doesn't change
 * that; it shows under the card like any other.
 */
function imageNote(n) {
	return hasAttachments(n) ? null : parseImageNote(n.body);
}

function imageCardClass(images) {
	if (!images) return "";
	return images.length > 1 ? "card--gallery" : "card--image";
}

function cardHTML(n) {
	const cls = `card ${imageCardClass(imageNote(n))}`.trim();
	return `<article class="${cls}" data-id="${n.id}" tabindex="0"><div class="card__body"></div></article>`;
}

/** A card plus its title underneath — the unit the masonry places. */
function tileEl(n) {
	const tile = document.createElement("div");
	tile.className = "tile";
	tile.dataset.id = n.id;
	tile.innerHTML = cardHTML(n);
	fillCard(tile.firstElementChild, n);
	if (articleInFlight.has(n.id)) tile.dataset.fetching = articleInFlight.get(n.id);
	// Videos, books, films, products and records have their name under the card, not on it.
	const tileTitle = isVideo(n) ? n.title || n.article.title : isShowcase(n) ? showcaseCaption(n) : n.article ? "" : n.title;
	if (tileTitle) {
		const t = document.createElement("p");
		t.className = "tile__title";
		t.textContent = tileTitle;
		t.title = tileTitle;
		tile.append(t);
	}
	return tile;
}

// A content edit (not a date change) moves a card to the top of the thread:
// it sorts and groups by when it was last written, not only when it was made.
function activityAt(n) {
	return n.editedAt && n.editedAt > n.createdAt ? n.editedAt : n.createdAt;
}
function activityDay(n) {
	return activityAt(n) === n.createdAt ? n.dayKey : dayKey(new Date(n.editedAt));
}
const byActivity = (a, b) => (activityAt(a) < activityAt(b) ? 1 : -1);

function imageEl(image, cls) {
	const img = document.createElement("img");
	img.className = cls;
	img.src = image.src;
	img.alt = image.alt;
	img.draggable = false;
	return img;
}

/** A card's single picture, with its caption (if it has one) underneath. */
function captionedImage(image) {
	const img = imageEl(image, "card__image");
	if (!image.caption) return img;
	const figure = document.createElement("figure");
	figure.className = "card__figure";
	const caption = document.createElement("figcaption");
	caption.textContent = image.caption;
	figure.append(img, caption);
	return figure;
}

// A gallery shows up to four square tiles in two columns. Three images leave
// the fourth slot empty; five or more dim the fourth and count the rest.
function galleryTiles(images) {
	const shown = images.length > 4 ? 3 : images.length;
	const tiles = images.slice(0, shown).map((img) => {
		const tile = document.createElement("div");
		tile.className = "gallery__tile";
		tile.append(imageEl(img, "gallery__image"));
		return tile;
	});
	if (images.length === 3) {
		const empty = document.createElement("div");
		empty.className = "gallery__tile gallery__tile--empty";
		tiles.push(empty);
	}
	if (images.length > 4) {
		const more = document.createElement("div");
		more.className = "gallery__tile gallery__tile--more";
		const count = document.createElement("span");
		count.className = "gallery__more";
		count.textContent = `+${images.length - 3}`;
		more.append(imageEl(images[3], "gallery__image"), count);
		tiles.push(more);
	}
	return tiles;
}

function playBadge() {
	const badge = document.createElement("span");
	badge.className = "play-badge";
	badge.setAttribute("aria-hidden", "true");
	badge.innerHTML = `<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" /></svg>`;
	return badge;
}

/**
 * The title and where it's from. A web article with a cover shows the cover
 * filling the card, the title on a frosted panel over its foot; Wikipedia and
 * GitHub cards are the title alone (their pictures are inside).
 */
function articleCardEl(n) {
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

/** An AI chat or a Reddit thread: a card of messages. */
function isConversation(n) {
	return !!(n && n.article && (n.article.type === "ai-chat" || n.article.type === "reddit"));
}

/** The logo for where a conversation is from. */
function conversationLogo(a, cls) {
	const id = a.type === "reddit" ? "reddit" : (a.chat && a.chat.provider) || "";
	return logo(id, cls) || typeIcon(a.type, cls);
}

/** A conversation's card: the service's logo beside the title, on a pale panel. */
function conversationCardEl(n) {
	const a = n.article;
	const wrap = document.createElement("div");
	wrap.className = "card__convo";
	const mark = document.createElement("span");
	mark.className = "card__convo-logo";
	mark.innerHTML = conversationLogo(a, "card__convo-svg");
	const text = document.createElement("div");
	text.className = "card__convo-text";
	const title = document.createElement("h3");
	title.className = "card__convo-title";
	title.textContent = n.title || a.title;
	title.title = title.textContent;
	text.append(title);
	if (a.type === "reddit" && a.provider) {
		const meta = document.createElement("p");
		meta.className = "card__convo-meta";
		meta.textContent = a.provider;
		text.append(meta);
	}
	wrap.append(mark, text);
	return wrap;
}

/** A slide's picture, from the file kept in the note. */
function slideImage(slide, cls) {
	const img = document.createElement("img");
	img.className = cls;
	img.alt = slide.caption || "";
	img.draggable = false;
	att.urlFor(slide.fileId).then((url) => {
		if (url) return (img.src = url);
		if (/^https:\/\//.test(slide.src || "")) img.src = slide.src;
		att.whenHere(slide.fileId, img, (later) => later && (img.src = later));
	});
	return img;
}

function carouselCardEl(n) {
	const slides = n.article.slides.filter((s) => s && typeof s.fileId === "string");
	const wrap = document.createElement("div");
	wrap.className = "carousel-card";
	const stack = document.createElement("div");
	stack.className = "carousel-card__stack";
	// Behind: the next two slides, one to each side; in front: the first.
	if (slides[1]) stack.append(slideImage(slides[1], "carousel-card__slide carousel-card__slide--right"));
	if (slides[2]) stack.append(slideImage(slides[2], "carousel-card__slide carousel-card__slide--left"));
	stack.append(slideImage(slides[0], "carousel-card__slide carousel-card__slide--front"));
	const dots = document.createElement("div");
	dots.className = "carousel-card__dots";
	dots.setAttribute("aria-hidden", "true");
	slides.slice(0, 8).forEach((_, i) => dots.append(Object.assign(document.createElement("span"), { className: i ? "carousel-card__dot" : "carousel-card__dot carousel-card__dot--on" })));
	wrap.append(stack, dots);
	return wrap;
}

/** A carousel in the reader: its slides side by side to swipe through, with dots that follow. */
function carouselViewerEl(n) {
	const slides = n.article.slides.filter((s) => s && typeof s.fileId === "string");
	const wrap = document.createElement("div");
	wrap.className = "carousel";
	const track = document.createElement("div");
	track.className = "carousel__track";
	track.tabIndex = 0;
	track.setAttribute("aria-label", `${slides.length} pictures`);
	slides.forEach((s, i) => {
		const fig = document.createElement("figure");
		fig.className = "carousel__slide";
		fig.setAttribute("aria-label", `Picture ${i + 1} of ${slides.length}`);
		fig.append(slideImage(s, "carousel__image"));
		if (s.caption && s.caption !== n.article.title) fig.append(Object.assign(document.createElement("figcaption"), { textContent: s.caption }));
		track.append(fig);
	});
	const dots = document.createElement("div");
	dots.className = "carousel__dots";
	const dotEls = slides.map((_, i) => {
		const d = document.createElement("button");
		d.type = "button";
		d.className = "carousel__dot";
		d.setAttribute("aria-label", `Picture ${i + 1}`);
		d.addEventListener("click", () => track.children[i].scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" }));
		dots.append(d);
		return d;
	});
	const mark = () => {
		const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
		dotEls.forEach((d, j) => d.classList.toggle("carousel__dot--on", j === i));
	};
	track.addEventListener("scroll", () => requestAnimationFrame(mark), { passive: true });
	requestAnimationFrame(mark);
	wrap.append(track, dots);
	return wrap;
}

/** A typeface's card: "Aa" and its name, set in the font itself. */
function fontCardEl(n) {
	const f = n.article.font || {};
	const wrap = document.createElement("div");
	wrap.className = "fontcard";
	const aa = Object.assign(document.createElement("span"), { className: "fontcard__aa", textContent: "Aa" });
	const name = Object.assign(document.createElement("span"), { className: "fontcard__name", textContent: n.title || n.article.title });
	const meta = Object.assign(document.createElement("span"), { className: "fontcard__meta", textContent: n.article.description || "" });
	wrap.append(aa, name, meta);
	loadCardFont(f, [400]).then((family) => {
		if (family) [aa, name].forEach((el) => (el.style.fontFamily = `"${family}", var(--f-sans)`));
	});
	return wrap;
}

function fillCard(el, n) {
	const images = imageNote(n);
	el.classList.remove("card--image", "card--gallery", "card--palette", "card--article", "card--cover", "card--attachments", "card--video", "card--short", "card--convo", "card--showcase", "card--carousel", "card--font");
	if (n.article && n.article.type === "font" && n.article.font) {
		el.classList.add("card--font");
		el.querySelector(".card__body").replaceChildren(fontCardEl(n));
		el.setAttribute("aria-label", `${n.title || n.article.title}, a typeface`);
		return;
	}
	if (isShowcase(n)) {
		el.classList.add("card--showcase");
		el.querySelector(".card__body").replaceChildren(showcaseCardEl(n));
		el.setAttribute("aria-label", `${n.title || n.article.title}, ${TYPE_LABEL[n.article.type]}${priceLabel(n.article.product) ? `, ${priceLabel(n.article.product)}` : ""}`);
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
	// A picture or PDF kept in the note: shown like the file it is.
	if (isFileCard(n) && hasAttachments(n)) {
		el.classList.add("card--attachments");
		el.querySelector(".card__body").replaceChildren(att.attachmentsEl(n.attachments, "atts atts--stack"));
		el.setAttribute("aria-label", `${n.title || n.article.title}, ${TYPE_LABEL[n.article.type]}`);
		return;
	}
	if (n.article) {
		el.classList.add("card--article");
		el.classList.toggle("card--cover", hasCover(n));
		el.querySelector(".card__body").replaceChildren(articleCardEl(n));
		el.setAttribute("aria-label", `${n.title || n.article.title}, from ${n.article.source}`);
		return;
	}
	const files = attachmentNote(n);
	if (files) {
		el.classList.add("card--attachments");
		el.querySelector(".card__body").replaceChildren(att.attachmentsEl(files, "atts atts--stack"));
		el.setAttribute("aria-label", files.map((a) => a.name).join(", "));
		return;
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
	body.innerHTML = quoteNote ? quoteNoteToCardHTML(quoteNote) : markdownToCardHTML(n.body);
	body.querySelectorAll('input[type="checkbox"]').forEach((cb, i) => {
		cb.disabled = false;
		cb.dataset.checkboxIndex = String(i);
		labelCheckbox(cb);
	});
	resolveWikilinks(body);
	body.querySelectorAll("a[href]").forEach((a) => {
		a.target = "_blank";
		a.rel = "noopener noreferrer";
	});
	body.querySelectorAll("img").forEach((img) => {
		img.draggable = false;
	});
	if (hasAttachments(n)) body.prepend(att.attachmentsEl(n.attachments, "atts atts--stack card__atts"));
}

/** A checklist box says what it's for (the item's text) to screen readers. */
function labelCheckbox(cb) {
	const li = cb.closest("li");
	const text = li ? li.textContent.replace(/\s+/g, " ").trim() : "";
	if (text) cb.setAttribute("aria-label", text);
}

/** Every attachment we know of (saved notes and the draft), by id. */
function findAttachment(id) {
	return att.attachmentIndex([...state.notes, { attachments: state.draft.files }, { attachments: composerFiles }]).get(id);
}

async function downloadAttachment(id) {
	const meta = findAttachment(id);
	if (!meta) return;
	if (await att.download(meta)) return;
	toast(state.driveBackup ? "This file hasn't come down from Google Drive yet. Pull down to sync." : "This file isn't on this device");
}

/**
 * Taps on attachment cards, anywhere they're shown. A FileCard opens the file
 * viewer (download is in there); a playing video keeps its own controls.
 * Returns true when handled.
 */
function attachmentClick(e) {
	const dl = e.target.closest("[data-download]");
	if (dl) {
		e.preventDefault();
		e.stopPropagation();
		openFileView(dl.dataset.download);
		return true;
	}
	return !!e.target.closest(".att--playing, .att__play, .att__track");
}

// ---- File viewer ---------------------------------------------------------------
//
// Opening a FileCard shows the file before anything downloads. Text files
// (notes, data, code) read in a monospaced, read-only pane; other files show
// what they are and offer the download.

const fileview = $("#fileview");
const fileviewBody = $("#fileview-body");
let fileviewMeta = null;
let fileviewReturnFocus = null;

async function openFileView(id) {
	const meta = findAttachment(id);
	if (!meta) return;
	fileviewMeta = meta;
	fileviewReturnFocus = document.activeElement;
	$("#fileview-ext").textContent = att.extensionOf(meta.name, meta.type);
	$("#fileview-name").textContent = meta.name;
	fileviewBody.replaceChildren();
	fileview.hidden = false;
	$("#fileview-close").focus({ preventScroll: true });
	const read = await att.readText(meta).catch(() => null);
	if (fileviewMeta !== meta) return; // closed or switched meanwhile
	if (read) {
		const pre = document.createElement("pre");
		pre.className = "fileview__text";
		pre.tabIndex = 0;
		pre.setAttribute("aria-label", `Contents of ${meta.name}`);
		pre.textContent = read.text;
		fileviewBody.append(pre);
		if (read.truncated) {
			const note = document.createElement("p");
			note.className = "fileview__note";
			note.textContent = `Showing the first ${att.sizeLabel(att.TEXT_LIMIT)} of ${att.sizeLabel(meta.size)}. Download it to see the rest.`;
			fileviewBody.append(note);
		}
		return;
	}
	const here = !!(await att.blobFor(meta.id));
	const box = document.createElement("div");
	box.className = "fileview__empty";
	const badge = document.createElement("span");
	badge.className = "att__ext fileview__badge";
	badge.textContent = att.extensionOf(meta.name, meta.type);
	const name = document.createElement("p");
	name.className = "fileview__empty-name";
	name.textContent = meta.name;
	const info = document.createElement("p");
	info.className = "fileview__empty-text";
	info.textContent = here
		? `${att.sizeLabel(meta.size)} · This file can't be shown here. Download it to open it in another app.`
		: state.driveBackup
			? "This file hasn't come down from Google Drive yet. Pull down on your notes to sync."
			: "This file isn't on this device.";
	box.append(badge, name, info);
	fileviewBody.append(box);
}

function closeFileView() {
	if (fileview.hidden) return;
	fileview.hidden = true;
	fileviewMeta = null;
	fileviewBody.replaceChildren();
	if (fileviewReturnFocus && fileviewReturnFocus.isConnected) fileviewReturnFocus.focus({ preventScroll: true });
	fileviewReturnFocus = null;
}

$("#fileview-close").addEventListener("click", closeFileView);
$("#fileview-download").addEventListener("click", () => {
	if (fileviewMeta) downloadAttachment(fileviewMeta.id);
});
document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && !fileview.hidden) {
		e.stopImmediatePropagation();
		closeFileView();
	}
});

function showLinkConfirm(url) {
	showSheet({
		tone: "dark",
		title: "Stepping out!",
		text: `This link opens a page outside Sincerely Yours. Your journal will be right here when you come back.\n\nLink: ${url}`,
		actions: [
			{ label: "Cancel", style: "ghost" },
			{ label: "Visit link", style: "white", onClick: () => window.open(url, "_blank", "noopener,noreferrer") },
		],
	});
}

// ---- Card masonry ------------------------------------------------------------
//
// Each day's cards fill the columns newest first, each going under whichever
// column is shortest so far, so the bottom of a day stays level instead of
// one column running long. Positions are set with `translate`, which
// the CSS transitions, so cards glide when the columns change (resize, text
// size, an image loading). Across re-renders, flipCards() animates cards from
// where they were to where they land.

const CARD_GAP = 12;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function columnCount() {
	const w = window.innerWidth;
	return w >= 1024 ? state.columns : w >= 640 ? 2 : 1;
}

function layoutDay(box) {
	const cards = Array.from(box.children); // tiles: card + title
	const full = box.clientWidth;
	const cols = columnCount();
	const colW = (full - CARD_GAP * (cols - 1)) / cols;
	// Set every width first, then read every height: one reflow, not one per card.
	// --card-w lets the CSS cap text cards at 3:4.
	cards.forEach((c) => {
		c.style.width = colW + "px";
		c.style.setProperty("--card-w", colW + "px");
	});
	const heights = cards.map((c) => c.offsetHeight);
	const inner = cards.map((c) => c.querySelector(".card"));
	const clipped = inner.map((c) => c.scrollHeight > c.clientHeight + 2);
	inner.forEach((c, i) => c.classList.toggle("card--clipped", clipped[i]));
	const tops = new Array(cols).fill(0);
	cards.forEach((c, i) => {
		const col = tops.indexOf(Math.min(...tops));
		c.style.translate = `${col * (colW + CARD_GAP)}px ${tops[col]}px`;
		tops[col] += heights[i] + CARD_GAP;
	});
	box.style.height = Math.max(0, Math.max(...tops) - CARD_GAP) + "px";
}

function layoutCards() {
	threadInner.querySelectorAll(".day__cards").forEach(layoutDay);
}

let layoutFrame = 0;
function scheduleLayout() {
	if (layoutFrame) return;
	layoutFrame = requestAnimationFrame(() => {
		layoutFrame = 0;
		layoutCards();
		markOverflow();
	});
}

// Card sizes change with the window, the text size and late-loading images.
const cardResize = new ResizeObserver(scheduleLayout);
cardResize.observe(threadInner);

function cardRects() {
	const out = new Map();
	threadInner.querySelectorAll(".tile").forEach((c) => out.set(c.dataset.id, c.getBoundingClientRect()));
	return out;
}

/** Glide cards from their old on-screen place to their new one; fade new ones in. */
function flipCards(before) {
	if (!before.size || reduceMotion.matches) return;
	const view = thread.getBoundingClientRect();
	threadInner.querySelectorAll(".tile").forEach((c) => {
		const now = c.getBoundingClientRect();
		if (now.bottom < view.top || now.top > view.bottom) return; // off screen
		const was = before.get(c.dataset.id);
		const opts = { duration: 700, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };
		if (!was) {
			c.animate([{ opacity: 0, transform: "scale(0.96)" }, { opacity: 1, transform: "none" }], opts);
			return;
		}
		const dx = was.left - now.left;
		const dy = was.top - now.top;
		if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
		c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], opts);
	});
}

function renderThread({ keepScroll = false } = {}) {
	const q = state.query.trim().toLowerCase();
	const prevTop = thread.scrollTop;
	const before = cardRects();
	cardResize.disconnect();
	cardResize.observe(threadInner);
	if (!reader.classList.contains("reader--open")) att.stopAudio();
	threadInner.innerHTML = "";
	threadInner.className = "thread__inner";

	if (!state.notes.length) {
		threadInner.classList.add("thread__inner--empty");
		threadInner.innerHTML = `
      <div class="empty">
        ${star("empty__star", 103, 100)}
        <img class="empty__logo" src="/assets/logo.svg" alt="Sincerely Yours">
        <p>Start writing and it will appear here!</p>
      </div>`;
		return;
	}

	const visible = state.notes.filter((n) => matches(n, q)).sort(byActivity);
	if (!visible.length) {
		threadInner.classList.add("thread__inner--empty");
		threadInner.innerHTML = `<div class="empty">${star("empty__star", 79, 77)}<p>Nothing matches that search.</p></div>`;
		return;
	}

	// Group by day, newest day first; inside a day, newest note first. With
	// dates hidden (Display > Show dates), everything is one group with no label.
	const days = new Map();
	if (state.showDates) {
		visible.forEach((n) => {
			const key = activityDay(n);
			if (!days.has(key)) days.set(key, []);
			days.get(key).push(n);
		});
	} else {
		days.set(null, visible);
	}

	const frag = document.createDocumentFragment();
	for (const [key, notes] of days) {
		const day = document.createElement("section");
		day.className = "day";
		if (key === null) {
			day.innerHTML = `<div class="day__cards"></div>`;
		} else {
			day.innerHTML = `<div class="day__head"><span class="day__label"></span><span class="day__line"></span></div><div class="day__cards"></div>`;
			day.querySelector(".day__label").textContent = dayLabel(key);
		}
		// Newest first; layoutDay() places them round the columns.
		const cards = day.querySelector(".day__cards");
		notes.forEach((n) => {
			const tile = tileEl(n);
			cards.appendChild(tile);
			cardResize.observe(tile);
		});
		frag.appendChild(day);
	}
	const end = document.createElement("div");
	end.className = "end-mark";
	end.innerHTML = `${star("end-mark__star", 79, 77)}<p>Nothing is here anymore!</p>`;
	frag.appendChild(end);
	threadInner.appendChild(frag);

	layoutCards();
	thread.scrollTop = keepScroll ? prevTop : 0;
	flipCards(before);
	// Turn the glide on only after the first placement, so fresh cards
	// don't fly in from the corner.
	requestAnimationFrame(() => threadInner.querySelectorAll(".day__cards").forEach((b) => b.classList.add("day__cards--live")));
	markOverflow();
}

// The end mark appears only once there is more thread than screen.
function markOverflow() {
	requestAnimationFrame(() => {
		threadInner.classList.toggle("thread__inner--overflow", thread.scrollHeight > thread.clientHeight + 4);
	});
}
window.addEventListener("resize", markOverflow);

// Scrolling into older entries tucks the top bar and the editor away (mymind's floating header);
// scrolling back toward the newest brings them back.
let lastTop = 0;
let scrollTick = false;
thread.addEventListener(
	"scroll",
	() => {
		if (scrollTick) return;
		scrollTick = true;
		requestAnimationFrame(() => {
			scrollTick = false;
			const top = thread.scrollTop;
			const delta = top - lastTop;
			if (top < 24 || delta < -6) app.classList.remove("app--scrolled");
			else if (delta > 6 && top > 60) app.classList.add("app--scrolled");
			lastTop = top;
		});
	},
	{ passive: true },
);

// ---- long press -------------------------------------------------------------

const lift = $("#lift");
const liftCard = $("#lift-card");
const liftMenu = $("#lift-menu");
let pressTimer = 0;
let pressStart = null;
let liftedNote = null;
let selectedLiftCard = null;
let liftFocusTimer = 0;

function cancelPress() {
	clearTimeout(pressTimer);
	pressTimer = 0;
	if (pressStart) {
		pressStart.el.classList.remove("card--pressing");
		pressStart = null;
	}
}

function openLift(note, card = null) {
	clearTimeout(liftClosing);
	clearTimeout(liftFocusTimer);
	if (selectedLiftCard && selectedLiftCard !== card) {
		selectedLiftCard.classList.remove("card--selected");
	}
	const targetCard = card || (pressStart && pressStart.el);
	if (targetCard) {
		targetCard.classList.add("card--selected");
		selectedLiftCard = targetCard;
	}
	if (pressStart) {
		pressStart = null;
	}
	lift.classList.remove("is-closing");
	liftedNote = note;
	liftMenu.querySelector('[data-action="edit"]').parentElement.hidden = isArticle(note);
	liftMenu.querySelector('[data-action="cover"]').parentElement.hidden = !isWebArticle(note);
	liftCard.innerHTML = cardHTML(note).replace(/^<article[^>]*>|<\/article>$/g, "");
	fillCard(liftCard, note);
	liftCard.classList.remove("card--clipped");
	lift.hidden = false;
	requestAnimationFrame(() => {
		if (!imageNote(note) && !isVideo(note) && liftCard.scrollHeight > liftCard.clientHeight + 2) liftCard.classList.add("card--clipped");
		// Let the overlay settle before focusing the first action; focusing during the
		// long-press transition can make mobile browsers jump the underlying thread.
		liftFocusTimer = setTimeout(() => {
			if (!lift.hidden) liftMenu.querySelector("li:not([hidden]) button").focus({ preventScroll: true });
		}, 400);
	});
}

let liftClosing = 0;
function clearSelectedLiftCard() {
	for (const card of document.querySelectorAll(".card--selected, .card--pressing")) {
		card.classList.remove("card--selected", "card--pressing");
	}
	selectedLiftCard = null;
	if (pressStart) {
		pressStart = null;
	}
}
function closeLift() {
	if (lift.hidden) return;
	clearTimeout(liftFocusTimer);
	liftedNote = null;
	clearSelectedLiftCard();
	clearTimeout(liftClosing);
	lift.classList.remove("is-closing");
	lift.hidden = true;
}

thread.addEventListener("pointerdown", (e) => {
	const card = e.target.closest(".card");
	if (!card || e.button !== 0) return;
	if (e.target.closest('.card__body input[type="checkbox"], .card__body a[href]')) return;
	cancelPress();
	pressStart = { el: card, x: e.clientX, y: e.clientY };
	card.classList.add("card--pressing");
	pressTimer = setTimeout(() => {
		const note = state.notes.find((n) => n.id === card.dataset.id);
		if (note) {
			if (navigator.vibrate) navigator.vibrate(12);
			openLift(note, card);
		}
		cancelPress();
	}, 450);
});
thread.addEventListener("pointermove", (e) => {
	if (pressStart && Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 8) cancelPress();
});
["pointerup", "pointercancel", "pointerleave"].forEach((t) => thread.addEventListener(t, cancelPress));
thread.addEventListener("scroll", cancelPress, { passive: true });
thread.addEventListener("contextmenu", (e) => {
	if (e.target.closest("img") && !e.target.closest(".card--image, .card--gallery")) {
		e.preventDefault();
		return;
	}
	const card = e.target.closest(".card");
	if (!card) return;
	e.preventDefault();
	const note = state.notes.find((n) => n.id === card.dataset.id);
	if (note) openLift(note, card);
});
thread.addEventListener("click", async (e) => {
	if (attachmentClick(e)) return;
	const checkbox = e.target.closest('.card__body input[type="checkbox"]');
	if (checkbox) {
		e.stopPropagation();
		const card = checkbox.closest(".card");
		const note = state.notes.find((n) => n.id === card.dataset.id);
		if (!note) return;
		const index = Number(checkbox.dataset.checkboxIndex);
		const ticked = setCheckboxInMarkdown(note.body, index, checkbox.checked);
		const updated = {
			...note,
			body: note.sortChecked ? sortChecklistMarkdown(ticked) : ticked,
			updatedAt: new Date().toISOString(),
		};
		state.notes = state.notes.map((n) => (n.id === updated.id ? updated : n));
		if (updated.body !== ticked) {
			fillCard(card, updated);
			scheduleLayout();
		}
		await db.putNote(updated);
		markDirty({ now: true });
		return;
	}
	const link = e.target.closest(".card__body a[href]:not(.wikilink)");
	if (link) {
		e.preventDefault();
		e.stopPropagation();
		showLinkConfirm(link.href);
		return;
	}
	// A plain tap reads the card (or its title); a long press (handled above) opens the menu.
	const tile = e.target.closest(".tile");
	if (tile && lift.hidden) go(`note/${tile.dataset.id}`);
});
thread.addEventListener("keydown", (e) => {
	const card = e.target.closest(".card");
	if (!card) return;
	if (e.key === "Enter") {
		e.preventDefault();
		go(`note/${card.dataset.id}`);
	} else if (e.key === " ") {
		e.preventDefault();
		const note = state.notes.find((n) => n.id === card.dataset.id);
		if (note) openLift(note, card);
	}
});

lift.addEventListener("pointerdown", (e) => {
	if (e.target.closest("[data-lift-close]")) closeLift();
});
lift.addEventListener("click", (e) => {
	if (e.target.hasAttribute("data-lift-close")) closeLift();
});
document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && !lift.hidden) closeLift();
});

liftMenu.addEventListener("click", async (e) => {
	const btn = e.target.closest("[data-action]");
	if (!btn || !liftedNote) return;
	const note = liftedNote;
	const action = btn.dataset.action;
	closeLift();
	if (action === "edit" && !isArticle(note)) openEditor(note);
	if (action === "cover" && isWebArticle(note)) chooseCover(note);
	if (action === "date") {
		openDatePicker({
			date: new Date(note.createdAt),
			onSave: async (when) => {
				const updated = { ...note, createdAt: when.toISOString(), dayKey: dayKey(when), updatedAt: new Date().toISOString() };
				delete updated.editedAt;
				await db.putNote(updated);
				state.notes = state.notes.map((n) => (n.id === updated.id ? updated : n));
				state.notes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
				renderThread();
				markDirty({ now: true });
				toast("Date updated");
			},
		});
	}
	if (action === "copy") {
		try {
			await navigator.clipboard.writeText(noteText(note));
			toast("Copied");
		} catch (_) {
			toast("Could not copy on this browser");
		}
	}
	if (action === "share") shareNote(note);
	if (action === "delete") confirmDeleteNote(note);
});

async function shareNote(note) {
	const data = { title: note.title || "From Sincerely Yours", text: noteText(note) };
	// Build the files synchronously so the share still counts as a tap.
	const files = noteImageFiles(note);
	const withFiles = files.length && navigator.canShare && navigator.canShare({ ...data, files });
	if (withFiles) data.files = files;
	if (navigator.share) {
		try {
			await navigator.share(data);
			if (files.length && !withFiles) toast("This browser can't share images, so only the text was shared");
		} catch (e) {
			// AbortError: the user closed the share sheet.
			if (e && e.name !== "AbortError") toast("Could not share this note");
		}
	} else {
		try {
			await navigator.clipboard.writeText(noteText(note));
			toast("Sharing is not available here, so it was copied");
		} catch (_) {
			toast("Sharing is not available on this browser");
		}
	}
}

/** Asks first; `onDeleted` runs once the note is gone (the reader closes itself). */
function confirmDeleteNote(note, { onDeleted } = {}) {
	showSheet({
		tone: "danger",
		title: "Delete Note",
		text: "Are you sure you want to delete your note? This cannot be undone.",
		actions: [
			{
				label: "Yes, delete note",
				style: "ghost",
				onClick: async () => {
					await db.deleteNote(note.id);
					state.notes = state.notes.filter((n) => n.id !== note.id);
					state.deleted = { ...state.deleted, [note.id]: new Date().toISOString() };
					await db.setSetting("deleted", state.deleted);
					renderThread({ keepScroll: true });
					markDirty({ now: true });
					gcFiles();
					if (onDeleted) onDeleted();
					toast("Note deleted");
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
}

// ---------------------------------------------------------------------------
// Note reader (#/note/<id>) — the whole card, a note of your own beside it
// (saved with the card as `annotation`), and its metadata at the end.
// ---------------------------------------------------------------------------

const reader = $("#reader");
const readerDoc = $("#reader-doc");
const readerEyebrow = $("#reader-eyebrow");
const readerTitle = $("#reader-title");
const readerBody = $("#reader-body");
const readerMeta = $("#reader-meta");
const readerAtts = $("#reader-atts");
const readerNotes = $("#reader-notes");
const readerNotesToggle = $("#reader-notes-toggle");
const readerNotesHint = $("#reader-notes-hint");
const readerAnnotation = $("#reader-annotation");
const annotationEditor = createBodyEditor(readerAnnotation, { onDefine: (w) => showDefinition(w) });
const readerSaved = $("#reader-saved");
const readerTitleInput = $("#reader-title-input");
const readerEditBody = $("#reader-edit-body");
const readerEditor = createBodyEditor(readerEditBody, { onDefine: (w) => showDefinition(w) });
const readerDivider = $("#reader-divider");
let readerNote = null;
let readerReturnFocus = null;
let annotationTimer = 0;
const readerEyebrowText = $("#reader-eyebrow-text");
const readerSource = $("#reader-source");
const readerDesc = $("#reader-desc");
const readerLead = $("#reader-lead");
const readerFacts = $("#reader-facts");
const readerVideo = $("#reader-video");
const readerVersions = $("#reader-versions");
const readerOld = $("#reader-old");
const readerShowNotes = $("#reader-show-notes");
const readerShowComments = $("#reader-show-comments");
const readerCommentCount = $("#reader-comment-count");
const readerComments = $("#reader-comments");
const readerTocBtn = $("#reader-toc-btn");
const readerSortBtn = $("#reader-sort-btn");
const readerToc = $("#reader-toc");
const readerTocList = $("#reader-toc-list");
const readerBookmarksBtn = $("#reader-bookmarks-btn");
const readerBookmarksPanel = $("#reader-bookmarks");
const readerBookmarkList = $("#reader-bookmark-list");
let notesTab = "notes"; // the pane's open tab while notes and comments are separate
const readerReadtime = $("#reader-readtime");
const readerProgress = $("#reader-progress");
let readerPreview = -1; // index into the card's versions being looked at; -1 is the current text
let editVersioned = false; // this edit session already saved the "before" version
let readerMode = "read"; // every card opens in read mode
let editTimer = 0;
let readerEdited = false; // the card changed here; the thread re-renders on close

const fullDate = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

function wordCount(n) {
	const text = noteText(n).replace(/!\[[^\]]*\]\([^)]*\)/g, "");
	return (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
}

/** "12 min read", at an unhurried 230 words a minute. */
const readingTime = (words) => (words ? `${Math.max(1, Math.round(words / 230))} min read` : "—");

// ---- Reading progress --------------------------------------------------------
//
// The line along the bar's edge fills as a long card is read; cards that fit
// in a screen or two don't get one. Scroll events fold into one update a frame.

// The bar itself slides away while reading on (scrolling down) and comes back
// on any scroll up, leaving only the progress line at the top.

let progressFrame = 0;
let lastReaderScroll = 0;

function updateReaderProgress() {
	progressFrame = 0;
	const max = readerDoc.scrollHeight - readerDoc.clientHeight;
	const top = readerDoc.scrollTop;
	const delta = top - lastReaderScroll;
	if (top < 80 || delta < -6) reader.classList.remove("reader--bar-away");
	else if (delta > 6) reader.classList.add("reader--bar-away");
	if (Math.abs(delta) > 6 || top < 80) lastReaderScroll = top;
	reader.classList.toggle("reader--scrolled", top > 4);
	reader.classList.toggle("reader--long", max > readerDoc.clientHeight * 1.5);
	readerProgress.style.setProperty("--progress", max > 0 ? Math.min(1, readerDoc.scrollTop / max).toFixed(4) : "0");
	if (!readerTocBtn.hidden) markTocSection();
}

function scheduleReaderProgress() {
	if (!progressFrame) progressFrame = requestAnimationFrame(updateReaderProgress);
}

readerDoc.addEventListener("scroll", scheduleReaderProgress, { passive: true });
// Tabbing to close or read/edit brings the bar back.
$(".reader__bar").addEventListener("focusin", () => reader.classList.remove("reader--bar-away"));
window.addEventListener("resize", scheduleReaderProgress);
// New content, late images and edits change the card's length.
new ResizeObserver(scheduleReaderProgress).observe(readerDoc.querySelector(".reader__article"));

function setNotesHint() {
	const first = annotationEditor.getText().split("\n").find((l) => l.trim())?.trim() || "";
	const n = currentReaderNote();
	const count = (n && n.comments ? n.comments : []).length;
	const comments = count ? `${count} comment${count === 1 ? "" : "s"}` : "";
	readerNotesHint.textContent = [first, comments].filter(Boolean).join(" · ") || "Add note";
	readerNotesHint.classList.toggle("reader__notes-hint--filled", !!(first || count));
	readerCommentCount.textContent = count ? String(count) : "";
	$("#tab-comments-count").textContent = count ? String(count) : "";
	readerShowComments.setAttribute("aria-label", count ? `Show comments (${count})` : "Show comments");
}

function setNotesOpen(open, { focus = true } = {}) {
	readerNotes.classList.toggle("reader__notes--open", open);
	readerNotesToggle.setAttribute("aria-expanded", String(open));
	if (open && focus && notesTab === "notes") annotationEditor.focus();
}

function renderReaderContent(title, body, day) {
	readerEyebrowText.textContent = dayLabel(day);
	readerTitle.textContent = title || "";
	const palette = parsePaletteNote(body);
	const quote = palette ? null : parseQuoteNote(body);
	readerBody.classList.toggle("card__body--quote", !!quote);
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
	resolveWikilinks(readerBody);
	buildToc();
	if (readerPreview < 0) paintComments();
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

function fillArticleParts(n) {
	const a = n.article;
	const video = isVideo(n);
	readerSource.hidden = !a;
	readerFacts.hidden = true;
	$("#reader-cover-btn").hidden = !canChangeCover(n);
	// A conversation's description is its first message, which opens the bubbles anyway.
	readerDesc.hidden = !(a && a.description) || isConversation(n);
	readerLead.hidden = !(a && a.image) || video;
	readerVideo.hidden = !video;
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

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const plural = (count, word) => `${compact.format(count)} ${word}${count === 1 ? "" : "s"}`;

/** The line of facts under a link card's title: a repository's stars and forks, an article's author. */
function articleFacts(a) {
	if ((a.kind === "github" || a.type === "repo") && a.repo) {
		const r = a.repo;
		// Bitbucket has no stars.
		const stars = r.host === "Bitbucket" ? "" : plural(cardCount(r.stars), "star");
		return [stars, plural(cardCount(r.forks), "fork"), cardText(r.language), a.license, r.archived === true ? "Archived" : ""].filter(Boolean);
	}
	if (a.kind === "web") {
		return [a.byline, a.publication, a.publishedAt && !isNaN(new Date(a.publishedAt)) ? new Date(a.publishedAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : ""].filter(Boolean);
	}
	if (a.type === "book" && a.book) return [cardStrings(a.book.authors).join(", "), (cardText(a.book.published).match(/\d{4}/) || [""])[0], cardCount(a.book.pages) ? `${cardCount(a.book.pages)} pages` : ""].filter(Boolean);
	if (a.type === "movies" && a.movie) return [cardCount(a.movie.year) ? String(cardCount(a.movie.year)) : "", cardStrings(a.movie.directors).slice(0, 2).join(", "), cardCount(a.movie.runtime) ? `${cardCount(a.movie.runtime)} min` : ""].filter(Boolean);
	if (a.type === "product" && a.product) return [cardText(a.product.brand), priceLabel(a.product), cardText(a.product.availability)].filter(Boolean);
	if (a.type === "recipe" && a.recipe) return [cardText(a.recipe.totalTime) || [cardText(a.recipe.prepTime), cardText(a.recipe.cookTime)].filter(Boolean).join(" + "), cardText(a.recipe.servings) ? `Serves ${cardText(a.recipe.servings)}` : "", a.byline].filter(Boolean);
	if (a.type === "reddit") return [a.provider, a.byline].filter(Boolean);
	return [];
}

/** The metadata rows a link card adds after its source. */
function articleMetaRows(a) {
	const rows = [];
	if (a.kind === "youtube" && a.description) rows.push(["Channel", a.description]);
	if ((a.kind === "github" || a.type === "repo") && a.repo) {
		const r = a.repo;
		const bitbucket = r.host === "Bitbucket";
		rows.push(["Host", bitbucket ? "Bitbucket" : "GitHub"], ["Repository", cardText(r.fullName)]);
		if (!bitbucket) rows.push(["Stars", cardCount(r.stars).toLocaleString()]);
		rows.push(["Forks", cardCount(r.forks).toLocaleString()]);
		if (Number.isFinite(r.watchers)) rows.push(["Watchers", cardCount(r.watchers).toLocaleString()]);
		if (!bitbucket) rows.push(["Open Issues", cardCount(r.issues).toLocaleString()]);
		if (cardText(r.language)) rows.push(["Language", r.language]);
		if (cardStrings(r.topics).length) rows.push(["Topics", cardStrings(r.topics).join(", ")]);
		if (/^https?:\/\//.test(r.homepage || "")) rows.push(["Website", sourceLinkEl({ url: r.homepage, source: r.homepage.replace(/^https?:\/\/(www\.)?|\/$/g, "") })]);
		rows.push(["Branch", cardText(r.branch)]);
		if (!isNaN(Date.parse(r.createdAt))) rows.push(["Created", fullDate(r.createdAt)]);
		if (!isNaN(Date.parse(r.pushedAt))) rows.push([bitbucket ? "Last Update" : "Last Push", fullDate(r.pushedAt)]);
	}
	if (!["youtube", "github", "wikipedia"].includes(a.kind)) {
		if (a.byline) rows.push([a.type === "reddit" ? "Posted By" : "Author", a.byline]);
		if (a.publication) rows.push(["Publication", a.publication]);
		if (a.publishedAt && !isNaN(new Date(a.publishedAt))) rows.push(["Published", fullDate(a.publishedAt)]);
	}
	rows.push(...typeMetaRows(a));
	if (a.license) rows.push(["License", a.license]);
	return rows;
}

const cardText = (v) => (typeof v === "string" ? v.trim() : "");
const cardStrings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()) : []);
const cardCount = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

/** The details of the newer card types, as metadata rows. Every value is checked: they may come from a sync. */
function typeMetaRows(a) {
	const rows = [];
	const add = (k, v) => v && rows.push([k, v]);
	const b = a.book;
	if (a.type === "book" && b) {
		add("Authors", cardStrings(b.authors).join(", "));
		add("Publisher", cardText(b.publisher));
		add("Published", cardText(b.published));
		add("Pages", cardCount(b.pages) ? cardCount(b.pages).toLocaleString() : "");
		add("ISBN-13", cardText(b.isbn13));
		add("ISBN-10", cardText(b.isbn10));
		add("Subjects", cardStrings(b.subjects).slice(0, 8).join(", "));
	}
	const m = a.movie;
	if (a.type === "movies" && m) {
		add("Year", cardCount(m.year) ? String(cardCount(m.year)) : "");
		add("Directed By", cardStrings(m.directors).join(", "));
		add("Cast", cardStrings(m.cast).join(", "));
		add("Genres", cardStrings(m.genres).join(", "));
		add("Runtime", cardCount(m.runtime) ? `${cardCount(m.runtime)} min` : "");
		if (/^tt\d+$/.test(cardText(m.imdbId))) rows.push(["IMDb", sourceLinkEl({ url: `https://www.imdb.com/title/${m.imdbId}/`, source: m.imdbId })]);
		if (/^Q\d+$/.test(cardText(m.wikidataId))) rows.push(["Wikidata", sourceLinkEl({ url: `https://www.wikidata.org/wiki/${m.wikidataId}`, source: m.wikidataId })]);
	}
	const p = a.product;
	if (a.type === "product" && p) {
		add("Brand", cardText(p.brand));
		add("Price", priceLabel(p));
		add("Availability", cardText(p.availability));
	}
	const r = a.recipe;
	if (a.type === "recipe" && r) {
		add("Serves", cardText(r.servings));
		add("Prep Time", cardText(r.prepTime));
		add("Cook Time", cardText(r.cookTime));
		add("Total Time", cardText(r.totalTime));
		add("Cuisine", cardText(r.cuisine));
	}
	const md = a.media;
	if ((a.type === "image" || a.type === "pdf") && md) {
		add("Type", cardText(md.mime));
		add("Size", cardCount(md.bytes) ? att.sizeLabel(md.bytes) : "");
		add("Dimensions", cardCount(md.width) && cardCount(md.height) ? `${md.width} × ${md.height}` : "");
		add("Pages", cardCount(md.pages) ? cardCount(md.pages).toLocaleString() : "");
		add("Credit", cardText(md.credit));
		const x = md.exif && typeof md.exif === "object" ? md.exif : {};
		add("Camera", cardText(x.camera));
		add("Lens", cardText(x.lens));
		add("Taken", cardText(x.takenAt) && !isNaN(Date.parse(x.takenAt)) ? fullDate(x.takenAt) : "");
		add("Settings", [x.focal, x.aperture, x.exposure, x.iso].map(cardText).filter(Boolean).join(" · "));
		add("Place", cardText(x.place));
		add("Artist", cardText(x.artist));
		add("Copyright", cardText(x.copyright));
		add("Software", cardText(x.software));
		if (/^https?:\/\//.test(md.src || "") && md.src !== a.url) rows.push(["File", sourceLinkEl({ url: md.src, source: new URL(md.src).hostname.replace(/^www\./, "") })]);
	}
	if (a.type === "video" && md && a.kind !== "youtube") {
		add("Channel", cardText(md.author));
		add("Length", cardCount(md.duration) ? `${Math.floor(md.duration / 60)}:${String(Math.round(md.duration % 60)).padStart(2, "0")}` : "");
	}
	if (a.type === "carousel" && Array.isArray(a.slides)) add("Pictures", a.slides.length.toLocaleString());
	const mu = a.music;
	if (["music", "album", "playlist"].includes(a.type) && mu) {
		add("Artist", cardText(mu.artist));
		add("Service", cardText(mu.service));
		add("Released", cardText(mu.released) && !isNaN(Date.parse(mu.released)) ? fullDate(mu.released) : cardText(mu.released));
		add("Genre", cardText(mu.genre));
		add("Tracks", cardCount(mu.count) ? cardCount(mu.count).toLocaleString() : "");
		const total = (Array.isArray(mu.tracks) ? mu.tracks : []).reduce((s, t) => s + (cardCount(t && t.duration) || 0), 0);
		add("Length", total ? (total >= 3600 ? `${Math.floor(total / 3600)} hr ${Math.round((total % 3600) / 60)} min` : `${Math.round(total / 60)} min`) : "");
	}
	const fo = a.font;
	if (a.type === "font" && fo) {
		add("Family", cardText(fo.family));
		add("Category", cardText(fo.category));
		add("Weights", cardStrings((fo.weights || []).map(String)).join(", "));
		add("Styles", cardStrings(fo.styles).join(", "));
		add("Variable", fo.variable === true ? "Yes" : "");
		add("Scripts", cardStrings(fo.subsets).join(", "));
		add("Version", cardText(fo.version));
		add("Updated", cardText(fo.updated) && !isNaN(Date.parse(fo.updated)) ? fullDate(fo.updated) : "");
	}
	if (a.type === "ai-chat" && a.chat) {
		add("Chat With", cardText(a.provider));
		add("Messages", cardStrings((a.chat.messages || []).map((x) => x && x.text)).length.toLocaleString());
	}
	if (a.type === "reddit" && a.thread) {
		add("Community", cardText(a.provider));
		add("Comments Kept", Math.max(0, (a.thread.messages || []).length - 1).toLocaleString());
	}
	return rows;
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

/** "Wikipedia ↗": the source's name and an icon saying it opens the original. */
function sourceLinkParts(a) {
	const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	icon.setAttribute("class", "icon source-link__icon");
	icon.setAttribute("aria-hidden", "true");
	const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
	use.setAttribute("href", "#i-external-link");
	icon.append(use);
	return [document.createTextNode(a.source), icon];
}

function sourceLinkEl(a) {
	const link = document.createElement("a");
	link.className = "source-link";
	link.href = a.url;
	link.setAttribute("aria-label", `Open the original on ${a.source}`);
	link.append(...sourceLinkParts(a));
	return link;
}

/** The card's current text, with its highlights marked. */
function renderReaderBody(n) {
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

// ---- Conversations ----------------------------------------------------------------
//
// An AI chat or a Reddit thread reads as bubbles: what was asked (or the
// post) on the right, the answers and comments on the left beside the
// service's logo. The first few show; the rest are a tap away. A long
// message folds until it's opened.

const CONVO_FIRST = 6;

function conversationMessages(n) {
	const c = n.article.chat || n.article.thread;
	return (c && Array.isArray(c.messages) ? c.messages : []).filter((m) => m && typeof m.text === "string" && (m.text.trim() || m.role === "op"));
}

function conversationEl(n) {
	const a = n.article;
	const msgs = conversationMessages(n);
	const wrap = document.createElement("div");
	wrap.className = "convo";
	const rows = msgs.map((m, i) => {
		const mine = m.role === "user" || m.role === "op";
		const row = document.createElement("div");
		row.className = `convo__row convo__row--${mine ? "mine" : "theirs"}`;
		row.hidden = i >= CONVO_FIRST;
		if (!mine) {
			const face = document.createElement("span");
			face.className = "convo__face";
			face.innerHTML = conversationLogo(a, "convo__logo");
			row.append(face);
		}
		const col = document.createElement("div");
		col.className = "convo__col";
		if (m.author && a.type === "reddit") {
			const who = document.createElement("p");
			who.className = "convo__who";
			who.textContent = `u/${m.author}${m.role === "op" ? " · Original post" : ""}`;
			col.append(who);
		}
		const bubble = document.createElement("div");
		bubble.className = "convo__bubble";
		const content = document.createElement("div");
		content.className = "convo__text";
		content.innerHTML = m.text.trim() ? markdownToCardHTML(m.text) : `<p>${escapeHTML(a.title)}</p>`;
		content.querySelectorAll("img").forEach((img) => (img.draggable = false));
		bubble.append(content);
		col.append(bubble);
		row.append(col);
		return row;
	});
	wrap.append(...rows);
	if (msgs.length > CONVO_FIRST) {
		const more = document.createElement("button");
		more.type = "button";
		more.className = "convo__all";
		more.textContent = `Show all ${msgs.length} messages`;
		more.addEventListener("click", () => {
			rows.forEach((r) => (r.hidden = false));
			more.remove();
			requestAnimationFrame(() => foldLong(wrap));
		});
		wrap.append(more);
	}
	requestAnimationFrame(() => foldLong(wrap));
	return wrap;
}

// ---- Music -----------------------------------------------------------------------
//
// A song, album or playlist: the service's own player (it loads only when
// asked for), then the tracks, each with its 30-second preview where the
// service gives one.

// Only these players are ever put on the page.
const PLAYER_RE = /^https:\/\/(?:open\.spotify\.com\/embed\/|embed\.music\.apple\.com\/|widget\.deezer\.com\/widget\/|w\.soundcloud\.com\/player\/|www\.youtube-nocookie\.com\/embed\/)/;
let previewAudio = null;

const clock = (s) => (Number.isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");

function musicViewerEl(n) {
	const m = n.article.music;
	const wrap = document.createElement("div");
	wrap.className = "music";
	if (PLAYER_RE.test(m.embed || "")) {
		const play = document.createElement("button");
		play.type = "button";
		play.className = "music__open";
		play.innerHTML = `${logo(m.service === "Spotify" ? "" : "", "music__logo")}<svg class="icon icon--16" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg><span>Play on ${escapeHTML(m.service || n.article.source)}</span>`;
		play.addEventListener("click", () => {
			const frame = document.createElement("iframe");
			frame.className = `music__player${n.article.type === "music" && m.service === "Spotify" ? " music__player--short" : ""}`;
			frame.src = m.embed;
			frame.title = `${n.article.title} on ${m.service}`;
			frame.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
			frame.loading = "lazy";
			frame.referrerPolicy = "strict-origin-when-cross-origin";
			play.replaceWith(frame);
		});
		wrap.append(play);
	}
	const tracks = (Array.isArray(m.tracks) ? m.tracks : []).filter((t) => t && typeof t.title === "string" && t.title);
	if (tracks.length) {
		const list = document.createElement("ol");
		list.className = "tracks";
		tracks.forEach((t, i) => {
			const li = document.createElement("li");
			li.className = "tracks__row";
			const num = Object.assign(document.createElement("span"), { className: "tracks__n", textContent: String(cardCount(t.n) || i + 1) });
			const main = document.createElement("span");
			main.className = "tracks__main";
			main.append(Object.assign(document.createElement("span"), { className: "tracks__title", textContent: t.title }));
			if (cardText(t.artist) && t.artist !== m.artist) main.append(Object.assign(document.createElement("span"), { className: "tracks__artist", textContent: t.artist }));
			const len = Object.assign(document.createElement("span"), { className: "tracks__len", textContent: clock(t.duration) });
			li.append(num, main, len);
			// A preview plays in place; a YouTube track opens on YouTube.
			const preview = /^https:\/\/(?:p\.scdn\.co|audio-ssl\.itunes\.apple\.com|[\w-]+\.dzcdn\.net|cdns-preview-[\w-]+\.dzcdn\.net)\//.test(t.preview || "") ? t.preview : "";
			if (preview) {
				const btn = document.createElement("button");
				btn.type = "button";
				btn.className = "tracks__play";
				btn.setAttribute("aria-label", `Play a preview of ${t.title}`);
				btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>';
				btn.addEventListener("click", () => {
					const same = previewAudio && previewAudio.src === preview && !previewAudio.paused;
					if (previewAudio) previewAudio.pause();
					list.querySelectorAll(".tracks__row--playing").forEach((r) => r.classList.remove("tracks__row--playing"));
					if (same) return;
					previewAudio = new Audio(preview);
					previewAudio.play().catch(() => {});
					li.classList.add("tracks__row--playing");
					previewAudio.addEventListener("ended", () => li.classList.remove("tracks__row--playing"));
				});
				li.prepend(btn);
				num.remove();
			} else if (/^[\w-]{11}$/.test(t.videoId || "")) {
				const a = document.createElement("a");
				a.className = "tracks__title";
				a.href = `https://music.youtube.com/watch?v=${t.videoId}`;
				a.target = "_blank";
				a.rel = "noopener";
				a.textContent = t.title;
				main.firstChild.replaceWith(a);
			}
			list.append(li);
		});
		wrap.append(list);
	}
	return wrap;
}

// ---- Fonts -----------------------------------------------------------------------
//
// A typeface shows itself: the classic pangrams, a line to try it out (size,
// weight, italic), and every letter, figure and mark in a grid.

const PANGRAMS = ["The quick brown fox jumps over the lazy dog.", "Sphinx of black quartz, judge my vow.", "Pack my box with five dozen liquor jugs.", "How vexingly quick daft zebras jump!"];
const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789&@#?!%$€£¥*()[]{}<>/\\|.,:;'\"“”‘’–—-+=×÷~^_";

function fontViewerEl(n) {
	const f = n.article.font;
	const weights = cardStrings((f.weights || []).map(String)).map(Number).filter((w) => w >= 100 && w <= 1000);
	const wrap = document.createElement("div");
	wrap.className = "specimen";
	const setFamily = (family) => wrap.style.setProperty("--specimen-font", family ? `"${family}", var(--f-sans)` : "var(--f-sans)");
	setFamily("");
	loadCardFont(f, weights.length ? weights : [400]).then(setFamily);

	const pangrams = document.createElement("section");
	pangrams.className = "specimen__pangrams";
	PANGRAMS.forEach((p, i) => pangrams.append(Object.assign(document.createElement("p"), { className: `specimen__pangram specimen__pangram--${i}`, textContent: p })));

	// Try it: type anything, at any size and weight.
	const tester = document.createElement("section");
	tester.className = "specimen__tester";
	const controls = document.createElement("div");
	controls.className = "specimen__controls";
	const size = Object.assign(document.createElement("input"), { type: "range", min: "12", max: "120", value: "48", className: "specimen__size" });
	size.setAttribute("aria-label", "Size");
	const sizeOut = Object.assign(document.createElement("span"), { className: "specimen__size-out", textContent: "48 px" });
	const weight = document.createElement("select");
	weight.className = "specimen__weight";
	weight.setAttribute("aria-label", "Weight");
	(weights.length ? weights : [400]).forEach((w) => weight.append(Object.assign(document.createElement("option"), { value: String(w), textContent: String(w), selected: w === 400 })));
	const italic = document.createElement("label");
	italic.className = "specimen__italic";
	const italicBox = Object.assign(document.createElement("input"), { type: "checkbox" });
	italicBox.disabled = !(f.styles || []).includes("italic");
	italic.append(italicBox, document.createTextNode(" Italic"));
	controls.append(size, sizeOut, weight, italic);
	const sample = document.createElement("div");
	sample.className = "specimen__sample";
	sample.contentEditable = "true";
	sample.spellcheck = false;
	sample.setAttribute("role", "textbox");
	sample.setAttribute("aria-label", "Try the font: type here");
	sample.textContent = n.article.title;
	const apply = () => {
		sample.style.fontSize = `${size.value}px`;
		sample.style.fontWeight = weight.value;
		sample.style.fontStyle = italicBox.checked ? "italic" : "normal";
		sizeOut.textContent = `${size.value} px`;
	};
	[size, weight, italicBox].forEach((c) => c.addEventListener("input", apply));
	apply();
	tester.append(controls, sample);

	const grid = document.createElement("section");
	grid.className = "specimen__grid";
	grid.setAttribute("aria-label", "Characters");
	for (const ch of GLYPHS) grid.append(Object.assign(document.createElement("span"), { className: "specimen__glyph", textContent: ch }));

	const heading = (t) => Object.assign(document.createElement("h3"), { className: "specimen__heading", textContent: t });
	wrap.append(heading("Pangrams"), pangrams, heading("Try it"), tester, heading("Characters"), grid);
	return wrap;
}

/** Long messages fold to a few lines, with "More" to open them. */
function foldLong(wrap) {
	wrap.querySelectorAll(".convo__row:not([hidden]) .convo__bubble:not([data-folded])").forEach((b) => {
		b.dataset.folded = "";
		const text = b.querySelector(".convo__text");
		if (text.scrollHeight <= 360) return;
		b.classList.add("convo__bubble--folded");
		const more = document.createElement("button");
		more.type = "button";
		more.className = "convo__more";
		more.textContent = "More";
		more.setAttribute("aria-expanded", "false");
		more.addEventListener("click", () => {
			const open = b.classList.toggle("convo__bubble--folded") === false;
			more.textContent = open ? "Less" : "More";
			more.setAttribute("aria-expanded", String(open));
		});
		b.append(more);
	});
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

/** The card's ID in the metadata; a tap copies it, ready to paste into [[ ]]. */
function idChip(n) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "reader__id";
	b.textContent = shortId(n);
	b.title = "Copy ID";
	b.setAttribute("aria-label", `ID ${shortId(n)}. Copy it`);
	b.addEventListener("click", async () => {
		try {
			await navigator.clipboard.writeText(shortId(n));
			toast(`Copied ID ${shortId(n)}. Link it with [[${shortId(n)}]]`);
		} catch (_) {
			toast("Could not copy on this browser");
		}
	});
	return b;
}

/** The note a card was made from, as a link that opens it. */
function fromLink(id) {
	const origin = state.notes.find((x) => x.id === id);
	if (!origin) {
		const gone = document.createElement("span");
		gone.className = "reader__from reader__from--gone";
		gone.textContent = "A deleted note";
		return gone;
	}
	const b = document.createElement("button");
	b.type = "button";
	b.className = "reader__from";
	b.textContent = noteLabel(origin);
	b.title = "Open the note this came from";
	b.addEventListener("click", () => openLinkedNote(origin.id));
	return b;
}

// ---- Checklists ------------------------------------------------------------------
//
// A checklist note opens ready to tick and type (edit mode), and can keep its
// ticked items below the rest ("checked last", saved on the note).

const isChecklist = (n) => !!n && !n.article && isChecklistMarkdown(n.body);

function syncSortButton(n) {
	readerSortBtn.hidden = !isChecklist(n) || readerPreview >= 0;
	readerSortBtn.setAttribute("aria-pressed", String(!!n.sortChecked));
}

async function toggleSortChecked() {
	if (!readerNote) return;
	if (readerMode === "edit") saveEdit();
	const base = currentReaderNote();
	const on = !base.sortChecked;
	const updated = { ...base, updatedAt: new Date().toISOString() };
	if (on) {
		updated.sortChecked = true;
		updated.body = sortChecklistMarkdown(base.body);
	} else delete updated.sortChecked;
	readerNote = updated;
	readerEdited = true;
	state.notes = state.notes.map((x) => (x.id === updated.id ? updated : x));
	await db.putNote(updated);
	markDirty();
	syncSortButton(updated);
	if (readerMode === "edit") readerEditor.setSortChecked(on);
	else if (updated.body !== base.body) renderReaderBody(updated);
	toast(on ? "Checked items go to the bottom" : "Checked items stay where they are");
}
readerSortBtn.addEventListener("click", toggleSortChecked);

function fillReader(n) {
	fillArticleParts(n);
	readerPreview = -1;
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

// ---- Summary and tags ----------------------------------------------------------
//
// Under a card, before its metadata: the one-paragraph summary Firecrawl
// wrote (when it read the page), then the note's tags. A link card's type is
// its first tag and can't be removed. Tapping a tag searches for it.

const readerSummary = $("#reader-summary");
const readerTags = $("#reader-tags");

function fillSummary(n) {
	const text = (n.article && n.article.summary) || "";
	readerSummary.hidden = !text;
	$("#reader-summary-text").textContent = text;
}

/** Every tag in use, most used first: suggestions for the add-tag field and search. */
function allTags() {
	const count = new Map();
	for (const n of state.notes) for (const t of n.tags || []) count.set(t, (count.get(t) || 0) + 1);
	return [...count.keys()].sort((a, b) => count.get(b) - count.get(a) || a.localeCompare(b));
}

function fillTags(n) {
	const items = [];
	const type = cardType(n);
	if (type) {
		const li = document.createElement("li");
		li.className = "tag tag--type";
		const btn = tagButton(type, TYPE_LABEL[type]);
		btn.insertAdjacentHTML("afterbegin", typeIcon(type, "tag__icon"));
		btn.title = "This card's type";
		li.append(btn);
		items.push(li);
	}
	for (const t of n.tags || []) {
		const li = document.createElement("li");
		li.className = "tag";
		const remove = document.createElement("button");
		remove.type = "button";
		remove.className = "tag__remove";
		remove.setAttribute("aria-label", `Remove the tag ${t}`);
		remove.innerHTML = '<svg class="icon icon--12"><use href="#i-x" /></svg>';
		remove.addEventListener("click", () => setTags(n.id, (cur) => cur.filter((x) => x !== t)));
		li.append(tagButton(t, `#${t}`), remove);
		items.push(li);
	}
	const add = document.createElement("li");
	add.className = "tag tag--add";
	const addBtn = document.createElement("button");
	addBtn.type = "button";
	addBtn.className = "tag__name";
	addBtn.innerHTML = '<svg class="icon icon--12"><use href="#i-plus" /></svg><span>Add tag</span>';
	addBtn.addEventListener("click", () => openTagInput(n, add));
	add.append(addBtn);
	items.push(add);
	readerTags.replaceChildren(...items);
}

function tagButton(tag, text) {
	const btn = document.createElement("button");
	btn.type = "button";
	btn.className = "tag__name";
	btn.append(text);
	btn.addEventListener("click", () => searchTag(tag));
	return btn;
}

/** The add-tag field, in place of its button, with the tags already in use to pick from. */
function openTagInput(n, li) {
	const input = document.createElement("input");
	input.className = "tag__input";
	input.type = "text";
	input.placeholder = "New tag";
	input.setAttribute("aria-label", "New tag");
	input.setAttribute("list", "tag-suggestions");
	input.enterKeyHint = "done";
	input.autocapitalize = "none";
	$("#tag-suggestions").replaceChildren(...allTags().filter((t) => !(n.tags || []).includes(t)).slice(0, 50).map((t) => Object.assign(document.createElement("option"), { value: t })));
	let done = false;
	const commit = async (keepOpen) => {
		const tag = cleanTag(input.value.replace(/,/g, " "));
		input.value = "";
		if (tag) await setTags(n.id, (cur) => (cur.includes(tag) ? cur : [...cur, tag]));
		const again = keepOpen && tag && readerTags.querySelector(".tag--add");
		if (again) openTagInput(currentReaderNote() || n, again);
	};
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter" || e.key === ",") {
			e.preventDefault();
			done = true;
			commit(true);
		} else if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			done = true;
			fillTags(currentReaderNote() || n);
		}
	});
	input.addEventListener("blur", () => {
		if (done) return;
		done = true;
		if (input.value.trim()) commit(false);
		else fillTags(currentReaderNote() || n);
	});
	li.replaceChildren(input);
	input.focus();
}

/** Change a note's tags with `fn(current) -> next`, save it, and show the result. */
async function setTags(id, fn) {
	const cur = state.notes.find((x) => x.id === id);
	if (!cur) return;
	const tags = normalizeTags(fn(cur.tags || []));
	const { tags: _old, ...rest } = cur;
	const updated = { ...rest, ...(tags.length ? { tags } : {}), updatedAt: new Date().toISOString() };
	state.notes = state.notes.map((x) => (x.id === id ? updated : x));
	await db.putNote(updated);
	markDirty();
	readerEdited = true;
	if (readerNote && readerNote.id === id) {
		readerNote = updated;
		fillTags(updated);
		readerMeta.children[3].textContent = fullDate(updated.updatedAt);
	}
}

/** Every note with this tag: back to the notes, with "#tag" in the search box. */
function searchTag(tag) {
	const q = `#${tag.replace(/\s+/g, "-")}`;
	closeReader();
	go("home");
	searchHistory(q);
	showSearch(q);
}

// Typing "#" in the search box suggests tags and card types.
searchInput.addEventListener("input", () => {
	if (!searchInput.value.includes("#")) return;
	const before = searchInput.value.replace(/#[^\s#]*$/, "");
	const tags = [...new Set([...allTags().map((t) => t.replace(/\s+/g, "-")), ...CARD_TYPES])].slice(0, 60);
	$("#search-tags").replaceChildren(...tags.map((t) => Object.assign(document.createElement("option"), { value: `${before}#${t}` })));
});

function openReader(id) {
	const n = state.notes.find((x) => x.id === id);
	if (!n) {
		go("home");
		return;
	}
	if (readerNote) {
		if (readerNote.id !== id) flushAnnotation();
		leaveEditMode();
	}
	const wasOpen = reader.classList.contains("reader--open");
	// Followed a link from one card to another: start the new one at its top.
	if (wasOpen && readerNote && readerNote.id !== id) readerDoc.scrollTop = 0;
	readerNote = n;
	hideHlBar();
	closeToc();
	closeBookmarks();
	closeVersions();
	applyNotesHidden();
	setModeButtons("read");
	fillReader(n);
	if (isChecklist(n)) enterEditMode({ focus: false });
	annotationEditor.mount(n.annotation || "", { onChange: onAnnotationInput, placeholder: "Add note", label: "Your note on this card" });
	readerSaved.textContent = "";
	setNotesHint();
	setNotesOpen(false);
	if (!wasOpen) {
		readerReturnFocus = document.activeElement;
		readerDoc.scrollTop = 0;
		lastReaderScroll = 0;
		reader.classList.remove("reader--bar-away");
		reader.style.removeProperty("--notes-w");
		readerEdited = false;
		reader.setAttribute("aria-hidden", "false");
		reader.classList.add("reader--open");
		setTimeout(() => $("#reader-close").focus({ preventScroll: true }), 50);
	}
}

function closeReader() {
	if (!reader.classList.contains("reader--open")) return;
	flushAnnotation();
	leaveEditMode();
	hideHlBar();
	closeViewer();
	closeVersions();
	readerVideo.replaceChildren();
	readerAtts.querySelectorAll("video").forEach((v) => v.pause());
	readerAtts.replaceChildren();
	att.stopAudio();
	hideHlBar();
	closeToc();
	closeBookmarks();
	readerNote = null;
	if (readerEdited) {
		readerEdited = false;
		renderThread({ keepScroll: true });
	}
	reader.classList.remove("reader--open");
	reader.setAttribute("aria-hidden", "true");
	setNotesOpen(false);
	annotationEditor.destroy();
	if (readerReturnFocus && readerReturnFocus.isConnected) readerReturnFocus.focus({ preventScroll: true });
	readerReturnFocus = null;
}

// ---- Read / edit -------------------------------------------------------------

function setModeButtons(mode) {
	readerMode = mode;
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

async function enterEditMode({ focus = true } = {}) {
	if (!readerNote || readerMode === "edit" || readerPreview >= 0) return;
	const n = state.notes.find((x) => x.id === readerNote.id) || readerNote;
	if (isArticle(n)) return;
	hideHlBar();
	editVersioned = false;
	setModeButtons("edit");
	readerTitleInput.value = n.title || "";
	autosize(readerTitleInput);
	await readerEditor.mount(n.body, { onChange: scheduleEdit, sortChecked: !!n.sortChecked });
	if (focus) readerEditor.focus();
}

/** Back to reading: save what was typed and show the card as it now reads. */
function leaveEditMode() {
	if (readerMode !== "edit") return;
	saveEdit();
	readerEditor.destroy();
	setModeButtons("read");
	if (readerNote) resolveArticle(readerNote.id);
	if (readerNote) fillReader(state.notes.find((x) => x.id === readerNote.id) || readerNote);
}

function scheduleEdit() {
	clearTimeout(editTimer);
	editTimer = setTimeout(saveEdit, 700);
}

function saveEdit() {
	clearTimeout(editTimer);
	editTimer = 0;
	if (!readerNote || readerMode !== "edit") return;
	const body = trimMarkdown(readerEditor.getMarkdown());
	if (isEmptyMarkdown(body)) return; // a card keeps its text; emptying it doesn't save
	const base = state.notes.find((x) => x.id === readerNote.id) || readerNote;
	const title = readerTitleInput.value.trim();
	if (body === base.body && title === (base.title || "")) return;
	const now = new Date().toISOString();
	const updated = { ...base, title, body, updatedAt: now, editedAt: now };
	if (body !== base.body && cardLink(body)) {
		delete updated.article;
		delete updated.linkChecked;
	}
	if (!editVersioned) {
		updated.versions = withVersion(base);
		editVersioned = true;
	}
	readerNote = updated;
	readerEdited = true;
	state.notes = state.notes.map((x) => (x.id === updated.id ? updated : x));
	db.putNote(updated);
	markDirty();
	syncSortButton(updated);
	readerMeta.children[3].textContent = fullDate(updated.updatedAt);
	const words = wordCount(updated);
	readerMeta.children[5].textContent = words.toLocaleString();
	readerMeta.children[7].textContent = readingTime(words);
}

$("#reader-modes").addEventListener("click", (e) => {
	const btn = e.target.closest("[data-mode]");
	if (!btn) return;
	if (btn.dataset.mode === "edit") enterEditMode();
	else leaveEditMode();
});
$("#reader-modes").addEventListener("keydown", (e) => {
	if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
	e.preventDefault();
	const next = readerMode === "read" ? "edit" : "read";
	if (next === "edit") enterEditMode();
	else leaveEditMode();
	$(`#reader-modes [data-mode="${next}"]`).focus();
});
readerTitleInput.addEventListener("input", () => {
	autosize(readerTitleInput);
	scheduleEdit();
});
readerTitleInput.addEventListener("keydown", (e) => {
	if (e.key === "Enter") {
		e.preventDefault();
		readerEditor.focus();
	}
});

// ---- Versions -------------------------------------------------------------------
//
// The date at the top opens the card's history: the current text, then each
// earlier version (saved when an editing session changed it), newest first.

const shortDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const clockTime = (iso) => {
	const d = new Date(iso);
	return time12(d.getHours(), d.getMinutes()).replace(" ", "");
};
const currentReaderNote = () => (readerNote && state.notes.find((x) => x.id === readerNote.id)) || readerNote;

function openVersions() {
	const n = currentReaderNote();
	if (!n) return;
	const rows = [{ savedAt: activityAt(n), current: true }, ...(n.versions || [])];
	readerVersions.replaceChildren(
		...rows.map((v, i) => {
			const li = document.createElement("li");
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "versions__item";
			btn.setAttribute("role", "option");
			btn.setAttribute("aria-selected", String(i - 1 === readerPreview));
			btn.dataset.index = String(i - 1);
			const date = document.createElement("span");
			date.textContent = shortDate(v.savedAt);
			const side = document.createElement("span");
			side.className = v.current ? "versions__side versions__side--current" : "versions__side";
			side.textContent = v.current ? "Current" : clockTime(v.savedAt);
			btn.append(date, side);
			li.append(btn);
			return li;
		}),
	);
	readerVersions.hidden = false;
	readerEyebrow.setAttribute("aria-expanded", "true");
	readerVersions.querySelector('[aria-selected="true"]').focus({ preventScroll: true });
}

function closeVersions({ refocus = false } = {}) {
	if (readerVersions.hidden) return;
	readerVersions.hidden = true;
	readerEyebrow.setAttribute("aria-expanded", "false");
	if (refocus) readerEyebrow.focus({ preventScroll: true });
}

function previewVersion(i) {
	const n = currentReaderNote();
	const v = n && n.versions && n.versions[i];
	if (!v) return;
	leaveEditMode();
	hideHlBar();
	readerPreview = i;
	reader.dataset.preview = "";
	renderReaderContent(v.title, v.body, dayKey(new Date(v.savedAt)));
	$("#reader-old-when").textContent = `${shortDate(v.savedAt)}, ${clockTime(v.savedAt)}`;
	readerOld.hidden = false;
}

async function restoreVersion() {
	const n = currentReaderNote();
	const v = n && n.versions && n.versions[readerPreview];
	if (!v) return;
	const now = new Date().toISOString();
	const updated = { ...n, title: v.title, body: v.body, versions: withVersion(n), editedAt: now, updatedAt: now };
	readerNote = updated;
	readerEdited = true;
	state.notes = state.notes.map((x) => (x.id === updated.id ? updated : x));
	await db.putNote(updated);
	markDirty({ now: true });
	fillReader(updated);
	toast("Version restored");
}

readerEyebrow.addEventListener("click", () => {
	if (readerVersions.hidden) openVersions();
	else closeVersions();
});
readerVersions.addEventListener("click", (e) => {
	const item = e.target.closest("[data-index]");
	if (!item) return;
	const i = Number(item.dataset.index);
	closeVersions({ refocus: true });
	if (i < 0) fillReader(currentReaderNote());
	else previewVersion(i);
});
readerVersions.addEventListener("keydown", (e) => {
	if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
	e.preventDefault();
	const items = $$(".versions__item", readerVersions);
	const at = items.indexOf(document.activeElement);
	const next = items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length];
	next.focus();
});
document.addEventListener("pointerdown", (e) => {
	if (!readerVersions.hidden && !e.target.closest(".reader__when")) closeVersions();
});
$("#reader-old-restore").addEventListener("click", restoreVersion);
$("#reader-old-current").addEventListener("click", () => fillReader(currentReaderNote()));

// ---- The notes pane: Notes and Comments -------------------------------------------
//
// Two things sit beside a card, each behind its own icon tab: Notes, a
// free-form pad, and Comments, each tied to a passage. The pane's X tucks it
// away; the bar then shows a note and a comment button to bring it back on
// either one.

function applyNotesHidden() {
	const hidden = state.readerNotesHidden;
	reader.classList.toggle("reader--no-notes", hidden);
	readerShowNotes.hidden = !hidden;
	readerShowComments.hidden = !hidden;
	applyNotesTab();
}

function applyNotesTab() {
	reader.dataset.notesTab = notesTab;
	$$("#notes-tabs [data-tab]").forEach((t) => {
		const on = t.dataset.tab === notesTab;
		t.setAttribute("aria-selected", String(on));
		t.tabIndex = on ? 0 : -1;
	});
	$("#pane-notes").hidden = notesTab !== "notes";
	$("#pane-comments").hidden = notesTab !== "comments";
}

function setNotesTab(tab, { focus = false } = {}) {
	notesTab = tab;
	applyNotesTab();
	if (focus) $(`#tab-${tab}`).focus();
}

/** Bring the pane back (if tucked away) on one of its parts. */
function showNotesPane(tab) {
	if (state.readerNotesHidden) {
		state.readerNotesHidden = false;
		db.setSetting("readerNotesHidden", false);
	}
	notesTab = tab;
	applyNotesHidden();
	setNotesOpen(true, { focus: tab === "notes" });
}

function hideNotesPane() {
	flushAnnotation();
	flushComments();
	state.readerNotesHidden = true;
	setNotesOpen(false);
	$$(".comment-mark--hover", readerBody).forEach((m) => m.classList.remove("comment-mark--hover"));
	applyNotesHidden();
	db.setSetting("readerNotesHidden", true);
	readerShowNotes.focus({ preventScroll: true });
}

readerShowNotes.addEventListener("click", () => showNotesPane("notes"));
readerShowComments.addEventListener("click", () => showNotesPane("comments"));
$("#reader-notes-close").addEventListener("click", hideNotesPane);
// ---- More: copy, download, or make the notes a card of their own ----------------

const notesMore = $("#reader-notes-more");
const notesMenu = $("#reader-notes-menu");

function closeNotesMenu() {
	notesMenu.hidden = true;
	notesMore.setAttribute("aria-expanded", "false");
}

notesMore.addEventListener("click", () => {
	const open = notesMenu.hidden;
	notesMenu.hidden = !open;
	notesMore.setAttribute("aria-expanded", String(open));
	if (open) notesMenu.querySelector("button").focus({ preventScroll: true });
});
document.addEventListener("pointerdown", (e) => {
	if (!notesMenu.hidden && !e.target.closest(".notes-head__tools")) closeNotesMenu();
});

/** The notes, then each comment under its passage, as markdown. */
function notesMarkdown(n) {
	const parts = [];
	const notes = (n.annotation || "").trim();
	if (notes) parts.push(notes);
	for (const c of commentOrder(n)) {
		parts.push(c.quote.split("\n").map((l) => `> ${l}`).join("\n"));
		if (c.text) parts.push(c.text);
	}
	return parts.join("\n\n");
}

/**
 * A card holding this card's notes and comments. It names the card in its
 * metadata ("From") and stays in step with it: later notes and comments
 * update it, and saving it out again refreshes it rather than making another.
 */
async function notesToNote(n) {
	const body = notesMarkdown(n);
	if (!body) {
		toast("There are no notes or comments to move out yet");
		return;
	}
	if (separatedNotesOf(n).length) {
		await syncSeparatedNotes(n);
		toast("The separate note is up to date");
		return;
	}
	const now = new Date();
	const note = {
		id: uid(),
		title: `Notes on ${linkName(n)}`,
		body,
		createdAt: now.toISOString(),
		updatedAt: now.toISOString(),
		dayKey: dayKey(now),
		from: n.id,
		fromNotes: true,
	};
	state.notes.unshift(note);
	await db.putNote(note);
	readerEdited = true; // the thread shows it once the reader closes
	markDirty({ now: true });
	toast("Saved as a separate note");
}

const separatedNotesOf = (n) => state.notes.filter((x) => x.fromNotes && x.from === n.id);

/** Brings the cards saved out of this one's notes up to date with them. */
async function syncSeparatedNotes(n) {
	const body = notesMarkdown(n);
	if (!body) return; // emptied here: the separate card keeps what it had
	for (const sep of separatedNotesOf(n)) {
		const title = /^Notes on /.test(sep.title || "") ? `Notes on ${linkName(n)}` : sep.title;
		if (sep.body === body && sep.title === title) continue;
		const now = new Date().toISOString();
		const updated = { ...sep, title, body, updatedAt: now, editedAt: now };
		state.notes = state.notes.map((x) => (x.id === updated.id ? updated : x));
		await db.putNote(updated);
		readerEdited = true;
		markDirty();
	}
}

notesMenu.addEventListener("click", async (e) => {
	const btn = e.target.closest("[data-notes-action]");
	if (!btn || !readerNote) return;
	closeNotesMenu();
	flushAnnotation();
	flushComments();
	const n = currentReaderNote();
	const action = btn.dataset.notesAction;
	if (action === "download") chooseNotesDownload(n);
	if (action === "extract") notesToNote(n);
	if (action === "copy") {
		const text = notesMarkdown(n);
		if (!text) {
			toast("Nothing to copy yet");
			return;
		}
		try {
			await navigator.clipboard.writeText(text);
			toast("Copied");
		} catch (_) {
			toast("Could not copy on this browser");
		}
	}
});
$("#notes-tabs").addEventListener("click", (e) => {
	const tab = e.target.closest("[data-tab]");
	if (tab) setNotesTab(tab.dataset.tab);
});
$("#notes-tabs").addEventListener("keydown", (e) => {
	if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
	e.preventDefault();
	setNotesTab(notesTab === "notes" ? "comments" : "notes", { focus: true });
});

// ---- Comments on passages ------------------------------------------------------------
//
// A comment keeps the passage it's about: the quoted text plus a little on
// either side, so the right spot is found again if the same words come up
// twice. Offsets count the card's text the way Range.toString() does (every
// text node, nothing between them), both when a comment is made and when the
// passage is marked again.

const CONTEXT_CHARS = 32;
let commentTimer = 0;

function textOffset(root, node, offset) {
	const r = document.createRange();
	r.setStart(root, 0);
	r.setEnd(node, offset);
	return r.toString().length;
}

/** The selected passage as { quote, prefix, suffix }, or null. */
function anchorFor(range) {
	if (!readerBody.contains(range.commonAncestorContainer)) return null;
	const full = readerBody.textContent;
	let start = textOffset(readerBody, range.startContainer, range.startOffset);
	let end = textOffset(readerBody, range.endContainer, range.endOffset);
	while (start < end && /\s/.test(full[start])) start++;
	while (end > start && /\s/.test(full[end - 1])) end--;
	if (end <= start) return null;
	return {
		quote: full.slice(start, end),
		prefix: full.slice(Math.max(0, start - CONTEXT_CHARS), start),
		suffix: full.slice(end, end + CONTEXT_CHARS),
	};
}

/** Where a comment's passage starts in `full`, or -1 if it's gone. */
function locate(full, c) {
	let best = -1;
	let bestScore = -1;
	for (let i = full.indexOf(c.quote); i !== -1; i = full.indexOf(c.quote, i + 1)) {
		let score = 0;
		const before = full.slice(0, i);
		while (score < c.prefix.length && before[before.length - 1 - score] === c.prefix[c.prefix.length - 1 - score]) score++;
		const after = full.slice(i + c.quote.length);
		let s2 = 0;
		while (s2 < c.suffix.length && after[s2] === c.suffix[s2]) s2++;
		if (score + s2 > bestScore) {
			best = i;
			bestScore = score + s2;
		}
	}
	return best;
}

/** Wrap [start, end) of the card's text in marks for comment `id`. */
function markPassage(start, end, id) {
	const walk = document.createTreeWalker(readerBody, NodeFilter.SHOW_TEXT);
	const hits = [];
	let at = 0;
	for (let node = walk.nextNode(); node; node = walk.nextNode()) {
		const len = node.data.length;
		const from = Math.max(start, at);
		const to = Math.min(end, at + len);
		if (from < to && node.data.slice(from - at, to - at).trim()) hits.push([node, from - at, to - at]);
		at += len;
		if (at >= end) break;
	}
	hits.forEach(([node, a, b], i) => {
		let target = node;
		if (b < target.data.length) target.splitText(b);
		if (a > 0) target = target.splitText(a);
		const mark = document.createElement("mark");
		mark.className = "comment-mark";
		mark.dataset.comment = id;
		if (i === 0) {
			mark.tabIndex = 0;
			mark.setAttribute("role", "button");
			mark.setAttribute("aria-label", "Commented passage. Open the comment");
		}
		target.replaceWith(mark);
		mark.append(target);
	});
	return hits.length > 0;
}

// ---- Bookmarks ----------------------------------------------------------------------
//
// A bookmark keeps a place in the card: the selected words, anchored like a
// comment's passage. It shows as a small ribbon where the passage starts and
// is listed under Contents, which jumps back to it.

const readerBookmarks = () => (currentReaderNote() && currentReaderNote().bookmarks) || [];

async function saveBookmarks(list) {
	const base = currentReaderNote();
	if (!base) return;
	const updated = { ...base, updatedAt: new Date().toISOString() };
	if (list.length) updated.bookmarks = list;
	else delete updated.bookmarks;
	readerNote = updated;
	state.notes = state.notes.map((x) => (x.id === updated.id ? updated : x));
	renderReaderBody(updated);
	await db.putNote(updated);
	markDirty();
}

/** Bookmarks the passage, or takes the bookmark off if it already has one. */
async function toggleBookmark(range) {
	const anchor = anchorFor(range);
	if (!anchor) return;
	const list = readerBookmarks();
	const same = list.find((b) => b.quote === anchor.quote && b.prefix === anchor.prefix);
	if (same) {
		await saveBookmarks(list.filter((b) => b !== same));
		toast("Bookmark removed");
		return;
	}
	await saveBookmarks([...list, { id: uid(), ...anchor, createdAt: new Date().toISOString() }]);
	toast("Bookmarked");
}

/** A ribbon at the start of each bookmarked passage still in the card. */
function paintBookmarks() {
	if (readerMode === "read" && readerPreview < 0) {
		const full = readerBody.textContent;
		const placed = readerBookmarks()
			.map((b) => ({ b, at: locate(full, b) }))
			.filter((x) => x.at >= 0)
			.sort((x, y) => y.at - x.at); // later first, so earlier offsets hold
		for (const { b, at } of placed) placePin(at, b.id);
	}
	buildBookmarkList();
	$$("[data-bookmark]", readerBookmarkList).forEach((btn) => {
		const found = !!readerBody.querySelector(`.bookmark-pin[data-bookmark="${CSS.escape(btn.dataset.bookmark)}"]`);
		btn.disabled = !found;
		btn.title = found ? "Go to bookmark" : "This passage has changed";
	});
}

function placePin(offset, id) {
	const walk = document.createTreeWalker(readerBody, NodeFilter.SHOW_TEXT);
	let at = 0;
	for (let node = walk.nextNode(); node; node = walk.nextNode()) {
		if (offset < at + node.data.length) {
			const target = offset > at ? node.splitText(offset - at) : node;
			const pin = document.createElement("button");
			pin.type = "button";
			pin.className = "bookmark-pin";
			pin.dataset.bookmark = id;
			pin.innerHTML = bookmarkIcon;
			pin.setAttribute("aria-label", "Bookmark. Remove it");
			target.before(pin);
			return;
		}
		at += node.data.length;
	}
}

function showBookmark(id) {
	const pin = readerBody.querySelector(`.bookmark-pin[data-bookmark="${CSS.escape(id)}"]`);
	if (pin) pin.scrollIntoView({ block: "start", behavior: reduceMotion.matches ? "auto" : "smooth" });
}

function confirmRemoveBookmark(id) {
	const b = readerBookmarks().find((x) => x.id === id);
	if (!b) return;
	showSheet({
		title: "Bookmark",
		text: `“${b.quote.length > 120 ? `${b.quote.slice(0, 120).trim()}…` : b.quote}”`,
		actions: [
			{
				label: "Remove bookmark",
				style: "dark",
				onClick: async () => {
					await saveBookmarks(readerBookmarks().filter((x) => x.id !== id));
					toast("Bookmark removed");
				},
			},
			{ label: "Keep", style: "outline" },
		],
	});
}

const foundComments = new Set(); // ids whose passage is in the card as it reads now

/** Mark every comment's passage in the card, then list them. */
function paintComments() {
	foundComments.clear();
	const n = currentReaderNote();
	const comments = (n && n.comments) || [];
	if (comments.length && readerMode === "read") {
		const full = readerBody.textContent;
		const placed = comments.map((c) => ({ c, at: locate(full, c) })).filter((x) => x.at >= 0);
		// Later passages first, so marking one doesn't move the ones before it.
		placed.sort((a, b) => b.at - a.at);
		for (const { c, at } of placed) if (markPassage(at, at + c.quote.length, c.id)) foundComments.add(c.id);
	}
	renderComments();
}

function commentOrder(n) {
	const comments = (n && n.comments) || [];
	const marks = $$(".comment-mark", readerBody).map((m) => m.dataset.comment);
	const pos = (c) => {
		const i = marks.indexOf(c.id);
		return i < 0 ? Infinity : i;
	};
	return comments.slice().sort((a, b) => pos(a) - pos(b) || (a.createdAt < b.createdAt ? -1 : 1));
}

function renderComments() {
	const n = currentReaderNote();
	const list = commentOrder(n);
	$("#reader-comments-empty").hidden = list.length > 0;
	readerComments.replaceChildren(
		...list.map((c) => {
			const li = document.createElement("li");
			li.className = "comment" + (foundComments.has(c.id) || readerMode !== "read" ? "" : " comment--lost");
			li.dataset.comment = c.id;
			const quote = document.createElement("button");
			quote.type = "button";
			quote.className = "comment__quote";
			quote.textContent = c.quote;
			quote.title = foundComments.has(c.id) ? "Show the passage" : "This passage isn't in the card any more";
			const text = document.createElement("textarea");
			text.className = "comment__text";
			text.rows = 1;
			text.placeholder = "Write a comment";
			text.value = c.text || "";
			text.setAttribute("aria-label", `Comment on “${c.quote.slice(0, 60)}”`);
			const foot = document.createElement("div");
			foot.className = "comment__foot";
			const when = document.createElement("span");
			when.className = "comment__when";
			when.textContent = `${shortDate(c.updatedAt || c.createdAt)}, ${clockTime(c.updatedAt || c.createdAt)}`;
			const del = document.createElement("button");
			del.type = "button";
			del.className = "comment__delete";
			del.setAttribute("aria-label", "Delete comment");
			del.title = "Delete comment";
			del.innerHTML = `<svg class="icon icon--16"><use href="#i-trash" /></svg>`;
			foot.append(when, del);
			li.append(quote, text, foot);
			return li;
		}),
	);
	readerComments.querySelectorAll(".comment__text").forEach(autosize);
	setNotesHint();
}

async function saveComments(comments) {
	const base = currentReaderNote();
	if (!base) return;
	const updated = { ...base, comments, updatedAt: new Date().toISOString() };
	if (!comments.length) delete updated.comments;
	readerNote = updated;
	readerEdited = true;
	state.notes = state.notes.map((x) => (x.id === updated.id ? updated : x));
	await db.putNote(updated);
	markDirty();
	syncSeparatedNotes(updated);
}

/** Write what's been typed into the comment boxes. */
function flushComments() {
	clearTimeout(commentTimer);
	commentTimer = 0;
	const n = currentReaderNote();
	if (!n || !n.comments) return;
	let changed = false;
	const now = new Date().toISOString();
	const comments = n.comments.map((c) => {
		const box = readerComments.querySelector(`[data-comment="${c.id}"] .comment__text`);
		const text = box ? box.value.replace(/\s+$/, "") : c.text;
		if (text === (c.text || "")) return c;
		changed = true;
		return { ...c, text, updatedAt: now };
	});
	if (changed) saveComments(comments);
}

function addComment(range) {
	const anchor = anchorFor(range);
	if (!anchor) return;
	flushComments();
	const n = currentReaderNote();
	const now = new Date().toISOString();
	const c = { id: uid(), ...anchor, text: "", createdAt: now, updatedAt: now };
	saveComments([...((n && n.comments) || []), c]);
	window.getSelection().removeAllRanges();
	renderReaderBody(readerNote);
	openComment(c.id, { edit: true });
}

function deleteComment(id) {
	const n = currentReaderNote();
	if (!n || !n.comments) return;
	flushComments();
	saveComments(currentReaderNote().comments.filter((c) => c.id !== id));
	$$(`.comment-mark[data-comment="${id}"]`, readerBody).forEach((m) => m.replaceWith(...m.childNodes));
	readerBody.normalize();
	foundComments.delete(id);
	renderComments();
	toast("Comment deleted");
}

/** Show a comment in the pane (opening it if need be). */
function openComment(id, { edit = false } = {}) {
	showNotesPane("comments");
	const li = readerComments.querySelector(`[data-comment="${id}"]`);
	if (!li) return;
	li.classList.remove("comment--flash");
	void li.offsetWidth;
	li.classList.add("comment--flash");
	// Bring the comment up to eye level (a little above the pane's middle),
	// then, for a new one, put the cursor in it.
	requestAnimationFrame(() => {
		const box = readerComments.getBoundingClientRect();
		const top = readerComments.scrollTop + li.getBoundingClientRect().top - box.top - box.height * 0.35;
		readerComments.scrollTo({ top: Math.max(0, top), behavior: reduceMotion.matches ? "auto" : "smooth" });
	});
	if (edit) setTimeout(() => li.querySelector(".comment__text").focus({ preventScroll: true }), 380);
}

/** Scroll the card to a comment's passage and make it blink. */
function showPassage(id) {
	const mark = readerBody.querySelector(`.comment-mark[data-comment="${id}"]`);
	if (!mark) return;
	// The phone drawer covers the card; get it out of the way first.
	if (!window.matchMedia("(min-width: 900px)").matches) setNotesOpen(false);
	mark.scrollIntoView({ block: "center", behavior: reduceMotion.matches ? "auto" : "smooth" });
	const marks = $$(`.comment-mark[data-comment="${id}"]`, readerBody);
	marks.forEach((m) => {
		m.classList.remove("comment-mark--flash");
		void m.offsetWidth;
		m.classList.add("comment-mark--flash");
	});
}

readerComments.addEventListener("input", (e) => {
	if (!e.target.matches(".comment__text")) return;
	autosize(e.target);
	clearTimeout(commentTimer);
	commentTimer = setTimeout(flushComments, 600);
});
readerComments.addEventListener("focusout", (e) => {
	if (!e.target.matches(".comment__text")) return;
	flushComments();
});
readerComments.addEventListener("click", (e) => {
	const li = e.target.closest(".comment");
	if (!li) return;
	if (e.target.closest(".comment__delete")) deleteComment(li.dataset.comment);
	else if (e.target.closest(".comment__quote")) showPassage(li.dataset.comment);
});
// Pointing at a comment lights up its passage.
readerComments.addEventListener("pointerover", (e) => {
	const li = e.target.closest(".comment");
	$$(".comment-mark--hover", readerBody).forEach((m) => m.classList.remove("comment-mark--hover"));
	if (li) $$(`.comment-mark[data-comment="${li.dataset.comment}"]`, readerBody).forEach((m) => m.classList.add("comment-mark--hover"));
});
readerComments.addEventListener("pointerleave", () => $$(".comment-mark--hover", readerBody).forEach((m) => m.classList.remove("comment-mark--hover")));
readerBody.addEventListener("keydown", (e) => {
	const mark = e.target.closest(".comment-mark");
	if (mark && (e.key === "Enter" || e.key === " ")) {
		e.preventDefault();
		openComment(mark.dataset.comment);
	}
});

// ---- Downloading notes and comments ------------------------------------------------

function notesExport(n, format) {
	const notes = (n.annotation || "").trim();
	const comments = commentOrder(n);
	const name = noteLabel(n);
	if (format === "json") {
		return JSON.stringify(
			{
				card: { id: n.id, title: n.title || "", ...(n.article ? { source: n.article.url } : {}) },
				notes,
				comments: comments.map((c) => ({ passage: c.quote, comment: c.text || "", createdAt: c.createdAt, updatedAt: c.updatedAt || c.createdAt })),
				exportedAt: new Date().toISOString(),
			},
			null,
			2,
		);
	}
	const md = format === "md";
	const out = [md ? `# Notes on ${name}` : `Notes on ${name}`, ""];
	if (n.article) out.push(md ? `Source: [${n.article.source}](${n.article.url})` : `Source: ${n.article.url}`, "");
	const notesPart = [md ? "## Notes" : "NOTES", "", notes || (md ? "_No notes._" : "No notes."), ""];
	const commentsPart = [md ? "## Comments" : "COMMENTS", ""];
	if (!comments.length) commentsPart.push(md ? "_No comments._" : "No comments.", "");
	for (const c of comments) {
		if (md) commentsPart.push(c.quote.split("\n").map((l) => `> ${l}`).join("\n"), "", c.text || "_(empty)_", "");
		else commentsPart.push(`“${c.quote}”`, c.text ? `  ${c.text.replace(/\n/g, "\n  ")}` : "  (empty)", "");
	}
	out.push(...notesPart, ...commentsPart);
	return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

function chooseNotesDownload(n) {
	if (!n) return;
	const name = `${noteFileName(n)}-notes`;
	showSheet({
		title: "Download notes",
		text: "Your notes and comments on this card, in the format you choose.",
		actions: [
			{ label: "Markdown (.md)", style: "outline", onClick: () => saveFile(`${name}.md`, notesExport(n, "md"), "text/markdown;charset=utf-8") },
			{ label: "Plain text (.txt)", style: "outline", onClick: () => saveFile(`${name}.txt`, notesExport(n, "txt"), "text/plain;charset=utf-8") },
			{ label: "JSON (.json)", style: "dark", onClick: () => saveFile(`${name}.json`, notesExport(n, "json"), "application/json") },
		],
	});
}

// ---- Bookmarks list ---------------------------------------------------------------

/** The Bookmarks button and its list; only while reading the current version. */
function buildBookmarkList() {
	const bookmarks = readerMode === "read" && readerPreview < 0 ? readerBookmarks() : [];
	readerBookmarksBtn.hidden = !bookmarks.length;
	closeBookmarks();
	readerBookmarkList.replaceChildren(
		...bookmarks.map((b) => {
			const li = document.createElement("li");
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "toc__item toc__item--bookmark";
			btn.dataset.bookmark = b.id;
			btn.innerHTML = bookmarkIcon;
			const label = document.createElement("span");
			label.textContent = b.quote;
			btn.append(label);
			li.append(btn);
			return li;
		}),
	);
}

function openBookmarks() {
	closeToc();
	readerBookmarksPanel.hidden = false;
	readerBookmarksBtn.setAttribute("aria-expanded", "true");
	const first = readerBookmarkList.querySelector("button:not(:disabled)");
	if (first) first.focus({ preventScroll: true });
}

function closeBookmarks({ refocus = false } = {}) {
	if (readerBookmarksPanel.hidden) return;
	readerBookmarksPanel.hidden = true;
	readerBookmarksBtn.setAttribute("aria-expanded", "false");
	if (refocus) readerBookmarksBtn.focus({ preventScroll: true });
}

readerBookmarksBtn.addEventListener("click", () => (readerBookmarksPanel.hidden ? openBookmarks() : closeBookmarks()));
readerBookmarkList.addEventListener("click", (e) => {
	const btn = e.target.closest("[data-bookmark]");
	if (!btn) return;
	closeBookmarks();
	showBookmark(btn.dataset.bookmark);
});
readerBookmarkList.addEventListener("keydown", (e) => {
	if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
	e.preventDefault();
	const items = $$("button:not(:disabled)", readerBookmarkList);
	if (!items.length) return;
	const at = items.indexOf(document.activeElement);
	items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
});
document.addEventListener("pointerdown", (e) => {
	if (!readerBookmarksPanel.hidden && !e.target.closest("#reader-bookmarks, #reader-bookmarks-btn")) closeBookmarks();
});

// ---- Contents: the card's headings -------------------------------------------------

let tocHeads = [];

function buildToc() {
	tocHeads = readerMode === "read" && readerPreview < 0 ? $$("h1, h2, h3, h4, h5, h6", readerBody) : [];
	if (tocHeads.length < 2) tocHeads = [];
	readerTocBtn.hidden = !tocHeads.length;
	closeToc();
	const top = Math.min(...tocHeads.map((h) => Number(h.tagName[1])));
	readerTocList.replaceChildren(
		...tocHeads.map((h, i) => {
			h.id = `section-${i + 1}`;
			const li = document.createElement("li");
			li.style.setProperty("--level", String(Number(h.tagName[1]) - top));
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "toc__item";
			btn.dataset.target = h.id;
			btn.textContent = h.textContent.trim();
			li.append(btn);
			return li;
		}),
	);
}

function openToc() {
	closeBookmarks();
	readerToc.hidden = false;
	readerTocBtn.setAttribute("aria-expanded", "true");
	markTocSection();
	const current = readerTocList.querySelector('[aria-current="true"]') || readerTocList.querySelector("button");
	if (current) {
		current.scrollIntoView({ block: "nearest" });
		current.focus({ preventScroll: true });
	}
}

function closeToc({ refocus = false } = {}) {
	if (readerToc.hidden) return;
	readerToc.hidden = true;
	readerTocBtn.setAttribute("aria-expanded", "false");
	if (refocus) readerTocBtn.focus({ preventScroll: true });
}

/** The heading the reader is under now. */
function markTocSection() {
	const line = readerDoc.getBoundingClientRect().top + 96;
	let current = 0;
	tocHeads.forEach((h, i) => {
		if (h.getBoundingClientRect().top <= line) current = i;
	});
	$$(".toc__item", readerTocList).forEach((b, i) => b.setAttribute("aria-current", String(i === current)));
}

readerTocBtn.addEventListener("click", () => (readerToc.hidden ? openToc() : closeToc()));
readerTocList.addEventListener("click", (e) => {
	const btn = e.target.closest("[data-target]");
	if (!btn) return;
	const head = document.getElementById(btn.dataset.target);
	closeToc();
	if (head) head.scrollIntoView({ block: "start", behavior: reduceMotion.matches ? "auto" : "smooth" });
});
readerTocList.addEventListener("keydown", (e) => {
	if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
	e.preventDefault();
	const items = $$(".toc__item", readerTocList);
	const at = items.indexOf(document.activeElement);
	items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
});
document.addEventListener("pointerdown", (e) => {
	if (!readerToc.hidden && !e.target.closest("#reader-toc, #reader-toc-btn")) closeToc();
});

// ---- Dictionary ------------------------------------------------------------------------

let defineAsk = 0;

async function showDefinition(word) {
	if (!word) return;
	const ask = ++defineAsk;
	if (!navigator.onLine) {
		showSheet({ title: word, text: "You're offline. Connect to the internet to look words up." });
		return;
	}
	showSheet({ title: word, text: "Looking it up…" });
	const entry = await lookUp(word).catch(() => null);
	// Closed, or another word asked for, while this one was loading.
	if (ask !== defineAsk || !isSheetOpen()) return;
	if (!entry) {
		showSheet({ title: word, text: `No definition found for “${word}”.` });
		return;
	}
	showSheet({
		title: entry.word,
		content: definitionEl(entry),
		actions: [{ label: "More on Wiktionary", style: "outline", onClick: () => showLinkConfirm(entry.url) }],
	});
}

// ---- Pane divider (wide screens) ------------------------------------------------
//
// The note pane starts at the golden ratio (card : note = 1.618 : 1, i.e. 38.2%)
// each time a card opens; drag the divider, or use the arrow keys, to change it.

const NOTES_MIN = 260;
const DOC_MIN = 360;

function setNotesWidth(px) {
	const total = reader.clientWidth;
	const w = Math.round(Math.max(NOTES_MIN, Math.min(px, total - DOC_MIN, total * 0.7)));
	reader.style.setProperty("--notes-w", w + "px");
	readerDivider.setAttribute("aria-valuenow", String(Math.round((w / total) * 100)));
}

readerDivider.addEventListener("pointerdown", (e) => {
	if (e.button !== 0) return;
	e.preventDefault();
	readerDivider.setPointerCapture(e.pointerId);
	reader.classList.add("reader--resizing");
	const right = reader.getBoundingClientRect().right;
	const move = (ev) => setNotesWidth(right - ev.clientX);
	const up = () => {
		reader.classList.remove("reader--resizing");
		readerDivider.removeEventListener("pointermove", move);
		readerDivider.removeEventListener("pointerup", up);
		readerDivider.removeEventListener("pointercancel", up);
	};
	readerDivider.addEventListener("pointermove", move);
	readerDivider.addEventListener("pointerup", up);
	readerDivider.addEventListener("pointercancel", up);
});
readerDivider.addEventListener("dblclick", () => reader.style.removeProperty("--notes-w"));
readerDivider.addEventListener("keydown", (e) => {
	const now = readerNotes.getBoundingClientRect().width;
	if (e.key === "ArrowLeft") setNotesWidth(now + 24);
	else if (e.key === "ArrowRight") setNotesWidth(now - 24);
	else if (e.key === "Home") reader.style.removeProperty("--notes-w");
	else return;
	e.preventDefault();
});

async function saveAnnotation() {
	clearTimeout(annotationTimer);
	annotationTimer = 0;
	if (!readerNote) return;
	const annotation = trimMarkdown(annotationEditor.getMarkdown());
	// Build on the stored copy: a sync may have changed the card since it opened.
	const base = state.notes.find((n) => n.id === readerNote.id) || readerNote;
	if (annotation === (base.annotation || "")) return;
	const updated = { ...base, annotation, updatedAt: new Date().toISOString() };
	readerNote = updated;
	state.notes = state.notes.map((n) => (n.id === updated.id ? updated : n));
	await db.putNote(updated);
	markDirty();
	syncSeparatedNotes(updated);
	if (readerNote && readerNote.id === updated.id) {
		readerSaved.textContent = "Saved";
		readerMeta.children[3].textContent = fullDate(updated.updatedAt);
	}
}

function flushAnnotation() {
	if (annotationTimer) saveAnnotation();
}

function onAnnotationInput() {
	setNotesHint();
	readerSaved.textContent = "";
	clearTimeout(annotationTimer);
	annotationTimer = setTimeout(saveAnnotation, 600);
}
// Leaving the note (not just moving to one of its menus) saves it right away.
readerAnnotation.addEventListener("focusout", (e) => {
	if (!readerAnnotation.contains(e.relatedTarget)) flushAnnotation();
});
window.addEventListener("pagehide", flushAnnotation);
readerNotesToggle.addEventListener("click", () => setNotesOpen(!readerNotes.classList.contains("reader__notes--open")));

$("#reader-close").addEventListener("click", () => {
	if (history.length > 1) history.back();
	else go("home");
});
document.addEventListener("keydown", (e) => {
	if (e.key !== "Escape" || !reader.classList.contains("reader--open") || isSheetOpen()) return;
	if (!viewer.hidden) closeViewer();
	else if (!hlBar.hidden) {
		hideHlBar();
		getSelection().removeAllRanges();
	} else if (!readerToc.hidden) closeToc({ refocus: true });
	else if (!readerBookmarksPanel.hidden) closeBookmarks({ refocus: true });
	else if (!notesMenu.hidden) {
		closeNotesMenu();
		notesMore.focus({ preventScroll: true });
	}
	else if (!readerVersions.hidden) closeVersions({ refocus: true });
	else if (readerNotes.classList.contains("reader__notes--open")) setNotesOpen(false);
	else $("#reader-close").click();
});
// Both source links (under the date, and in the metadata) open the original page.
reader.addEventListener("click", (e) => {
	const link = e.target.closest(".reader__source, .source-link");
	if (!link) return;
	e.preventDefault();
	showLinkConfirm(link.href);
});
readerLead.addEventListener("click", () => openViewer(readerLead));
readerAtts.addEventListener("click", (e) => {
	if (attachmentClick(e)) return;
	const img = e.target.closest(".att--image img");
	if (img && img.src) openViewer(img);
});

readerBody.addEventListener("click", async (e) => {
	const copy = e.target.closest(".swatch__copy");
	if (copy) {
		try {
			await navigator.clipboard.writeText(copy.dataset.color);
			toast(`Copied ${copy.dataset.color}`);
		} catch (_) {
			toast("Could not copy on this browser");
		}
		return;
	}
	const swatch = e.target.closest(".swatch");
	if (swatch) {
		const on = !swatch.classList.contains("swatch--active");
		$$(".swatch--active", readerBody).forEach((x) => x.classList.remove("swatch--active"));
		swatch.classList.toggle("swatch--active", on);
		return;
	}
	if (wikilinkClick(e)) return;
	const pin = e.target.closest(".bookmark-pin");
	if (pin) {
		confirmRemoveBookmark(pin.dataset.bookmark);
		return;
	}
	// A tap on a commented passage (not the end of a new selection) opens its comment.
	const commented = e.target.closest(".comment-mark");
	if (commented && window.getSelection().isCollapsed) {
		openComment(commented.dataset.comment);
		return;
	}
	const img = e.target.closest("img");
	if (img && !e.target.closest("a[href]")) {
		openViewer(img);
		return;
	}
	const mark = e.target.closest("mark[data-hl]");
	if (mark && !e.target.closest("a[href]") && getSelection().isCollapsed && readerMode === "read") {
		showHlBar({ id: mark.dataset.hl });
		return;
	}
	const link = e.target.closest("a[href]");
	if (!link) return;
	e.preventDefault();
	showLinkConfirm(link.href);
});

// ---- Highlights -------------------------------------------------------------------
//
// In read mode, selecting text in the card brings up a small toolbar: six
// highlight colours, comment (quotes the passage into your note, ready to
// write under it), extract (a new card of its own) and copy. Tapping a
// highlight brings it back, to recolour, comment on, copy or remove it.

const hlBar = document.createElement("div");
hlBar.className = "pm-menu hl-bar";
hlBar.setAttribute("role", "toolbar");
hlBar.setAttribute("aria-label", "Highlight");
hlBar.hidden = true;
document.body.append(hlBar);
let hlTarget = null; // { range } for a selection, { id } for a highlight
let hlColor = HIGHLIGHT_COLORS[0];
let hlPressing = false; // a press on the bar, which may clear the selection on touch screens
let hlFrame = 0;
const coarsePointer = window.matchMedia("(pointer: coarse)");

function hlButton(html, label, action, extra = "") {
	const b = document.createElement("button");
	b.type = "button";
	b.className = `pm-menu__btn ${extra}`.trim();
	b.innerHTML = html;
	b.title = label;
	b.setAttribute("aria-label", label);
	b.dataset.hlAction = action;
	return b;
}

hlBar.append(
	...HIGHLIGHT_COLORS.map((c) => {
		const b = hlButton(`<span class="hl-bar__dot hl--${c}"></span>`, `Highlight ${c}`, "color", "hl-bar__color");
		b.dataset.color = c;
		return b;
	}),
	Object.assign(document.createElement("span"), { className: "hl-bar__sep" }),
	hlButton(messageSquareIcon, "Comment", "comment"),
	hlButton(bookmarkIcon, "Bookmark", "bookmark"),
	hlButton(bookAIcon, "Define", "define", "hl-bar__define"),
	hlButton(filePlusIcon, "Extract to a new note", "extract"),
	hlButton(copyIcon, "Copy", "copy"),
	hlButton(trashIcon, "Remove highlight", "remove", "hl-bar__remove"),
);

const readerHighlights = () => (currentReaderNote() && currentReaderNote().highlights) || [];

/** The selection, when it's text of the card being read (not edited, not an old version). */
function readerSelection() {
	const sel = getSelection();
	if (!sel.rangeCount || sel.isCollapsed || !readerNote || readerMode !== "read" || readerPreview >= 0) return null;
	const range = sel.getRangeAt(0);
	if (!readerBody.contains(range.commonAncestorContainer) || !sel.toString().trim()) return null;
	if (parsePaletteNote(currentReaderNote().body)) return null;
	return range;
}

function hlRect() {
	if (!hlTarget) return null;
	if (hlTarget.range) return hlTarget.range.getBoundingClientRect();
	const marks = $$(`mark[data-hl="${CSS.escape(hlTarget.id)}"]`, readerBody);
	if (!marks.length) return null;
	const first = marks[0].getBoundingClientRect();
	const last = marks[marks.length - 1].getBoundingClientRect();
	return { top: first.top, bottom: last.bottom, left: Math.min(first.left, last.left), right: Math.max(first.right, last.right) };
}

/** Above the text, or below it on touch screens (out of the way of the system's own menu). */
function placeHlBar() {
	hlFrame = 0;
	const rect = hlRect();
	const doc = readerDoc.getBoundingClientRect();
	if (!rect || rect.bottom < doc.top || rect.top > doc.bottom) {
		hlBar.style.visibility = "hidden";
		return;
	}
	hlBar.style.visibility = "";
	const { width, height } = hlBar.getBoundingClientRect();
	const vw = document.documentElement.clientWidth;
	const x = (rect.left + rect.right) / 2;
	const left = Math.min(Math.max(8, x - width / 2), vw - width - 8);
	const above = rect.top - height - 8;
	const below = coarsePointer.matches || above < doc.top + 8;
	hlBar.style.left = `${Math.round(left)}px`;
	hlBar.style.top = `${Math.round(below ? rect.bottom + 8 : above)}px`;
}

function showHlBar(target) {
	hlTarget = target;
	const h = target.id && readerHighlights().find((x) => x.id === target.id);
	if (target.id && !h) return hideHlBar();
	hlBar.classList.toggle("hl-bar--existing", !!h);
	hlBar.querySelector(".hl-bar__define").hidden = !singleWord(hlText());
	$$(".hl-bar__color", hlBar).forEach((b) => b.setAttribute("aria-pressed", String(!!h && b.dataset.color === h.color)));
	hlBar.hidden = false;
	placeHlBar();
}

function hideHlBar() {
	hlBar.hidden = true;
	hlTarget = null;
}

document.addEventListener("selectionchange", () => {
	if (hlPressing) return;
	const range = readerSelection();
	if (range) showHlBar({ range: range.cloneRange() });
	else if (hlTarget && hlTarget.range) hideHlBar();
});
readerDoc.addEventListener(
	"scroll",
	() => {
		if (!hlBar.hidden && !hlFrame) hlFrame = requestAnimationFrame(placeHlBar);
	},
	{ passive: true },
);
window.addEventListener("resize", () => !hlBar.hidden && placeHlBar());
document.addEventListener("pointerdown", (e) => {
	if (hlBar.hidden || hlBar.contains(e.target) || e.target.closest("mark[data-hl]")) return;
	if (hlTarget && hlTarget.id) hideHlBar();
});
// A press on the bar keeps the text selected (and the selection's toolbar up).
hlBar.addEventListener("mousedown", (e) => e.preventDefault());
hlBar.addEventListener("pointerdown", () => {
	hlPressing = true;
	setTimeout(() => (hlPressing = false), 600);
});

async function saveHighlights(list) {
	const base = currentReaderNote();
	if (!base) return;
	const updated = { ...base, updatedAt: new Date().toISOString() };
	if (list.length) updated.highlights = list;
	else delete updated.highlights;
	readerNote = updated;
	state.notes = state.notes.map((x) => (x.id === updated.id ? updated : x));
	renderReaderBody(updated);
	readerMeta.children[3].textContent = fullDate(updated.updatedAt);
	await db.putNote(updated);
	markDirty();
}

/** Highlights the selection in `color`; the new highlight, or null. */
async function highlightSelection(color) {
	const h = hlTarget && hlTarget.range && highlightFromRange(readerBody, hlTarget.range, color);
	if (!h) return null;
	h.id = uid();
	h.createdAt = new Date().toISOString();
	getSelection().removeAllRanges();
	await saveHighlights([...readerHighlights(), h]);
	return h;
}

const hlText = () => {
	if (!hlTarget) return "";
	if (hlTarget.range) return hlTarget.range.toString().trim();
	const h = readerHighlights().find((x) => x.id === hlTarget.id);
	return h ? h.text : "";
};

const asQuote = (text) =>
	text
		.split(/\n+/)
		.map((l) => `> ${l.trim()}`)
		.join("\n>\n");

/** A new card of the passage: a pull-quote naming where it came from, or a quote block if it runs over several paragraphs. */
async function extractToNote(text) {
	const from = currentReaderNote();
	const source = (from.title || (from.article && from.article.title) || "").trim();
	const oneLine = !/\n/.test(text);
	const body = oneLine ? `"${text}"${source ? `\n— ${source}` : ""}` : `${asQuote(text)}${source ? `\n\n— ${source}` : ""}`;
	const now = new Date();
	const note = { id: uid(), title: "", body, createdAt: now.toISOString(), updatedAt: now.toISOString(), dayKey: dayKey(now), from: from.id };
	state.notes.unshift(note);
	await db.putNote(note);
	readerEdited = true; // the thread shows the new card once the reader closes
	markDirty({ now: true });
	toast("Saved as a new note");
}

/** The passage a highlight covers, as a range in the card. */
function highlightRange(id) {
	const marks = $$(`mark[data-hl="${CSS.escape(id)}"]`, readerBody);
	if (!marks.length) return null;
	const r = document.createRange();
	r.setStartBefore(marks[0]);
	r.setEndAfter(marks[marks.length - 1]);
	return r;
}

hlBar.addEventListener("click", async (e) => {
	const btn = e.target.closest("[data-hl-action]");
	const target = hlTarget;
	if (!btn || !target) return;
	hlPressing = false;
	const action = btn.dataset.hlAction;
	const text = hlText();
	if (action === "copy") {
		try {
			await navigator.clipboard.writeText(text);
			toast("Copied");
		} catch (_) {
			toast("Could not copy on this browser");
		}
	} else if (action === "extract") {
		if (text) await extractToNote(text);
	} else if (action === "comment") {
		// A comment of its own, kept apart from the note (see addComment).
		const range = target.range || highlightRange(target.id);
		hideHlBar();
		if (range) addComment(range);
		return;
	} else if (action === "bookmark") {
		const range = target.range || highlightRange(target.id);
		if (range) await toggleBookmark(range);
	} else if (action === "define") {
		hideHlBar();
		getSelection().removeAllRanges();
		showDefinition(singleWord(text));
		return;
	} else if (action === "color") {
		hlColor = btn.dataset.color;
		if (target.range) await highlightSelection(hlColor);
		else await saveHighlights(readerHighlights().map((h) => (h.id === target.id ? { ...h, color: hlColor } : h)));
	} else if (action === "remove" && target.id) {
		await saveHighlights(readerHighlights().filter((h) => h.id !== target.id));
	}
	if (target.range) getSelection().removeAllRanges();
	hideHlBar();
});

// ---- Copy / download ----------------------------------------------------------

function noteFileName(n) {
	const slug = (n.title || "")
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60);
	return slug || `note-${n.dayKey}`;
}

/** The note as plain text: rendered markdown, one blank line between blocks. */
function notePlainText(n) {
	const box = document.createElement("div");
	box.innerHTML = markdownToCardHTML(n.body.replace(DATA_IMAGE_RE, ""));
	const lines = [];
	const walk = (el) => {
		for (const child of el.children) {
			if (child.matches("ul, ol")) {
				const ordered = child.tagName === "OL";
				Array.from(child.children).forEach((li, i) => {
					const cb = li.querySelector('input[type="checkbox"]');
					const mark = cb ? (cb.checked ? "[x] " : "[ ] ") : ordered ? `${i + 1}. ` : "- ";
					lines.push(mark + li.textContent.trim());
				});
				lines.push("");
			} else if (child.matches("blockquote, div")) {
				walk(child);
			} else {
				const t = child.textContent.trim();
				if (t) lines.push(t, "");
			}
		}
	};
	walk(box);
	const body = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
	return n.title ? `${n.title}\n\n${body}` : body;
}

/** The card's text with its notes and comments after it ("## Notes" heading: markdown). */
function withAnnotation(n, text, heading) {
	const md = heading.startsWith("#");
	const a = (n.annotation || "").trim();
	let out = a ? `${text}\n\n${heading}\n\n${a}` : text;
	const comments = (n.comments || []).filter((c) => c.quote);
	if (comments.length) {
		out += `\n\n${md ? "## Comments" : "Comments"}\n\n`;
		out += comments
			.map((c) => (md ? `${c.quote.split("\n").map((l) => `> ${l}`).join("\n")}\n\n${c.text || ""}` : `“${c.quote}”\n${c.text || ""}`).trim())
			.join("\n\n");
	}
	return `${out}\n`;
}

function saveFile(name, text, type) {
	const url = URL.createObjectURL(new Blob([text], { type }));
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHTML = (s) => s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

/** PDF through the browser's own print dialog ("Save as PDF"), no library needed. */
function printNote(n) {
	const quote = parseQuoteNote(n.body);
	const body = quote ? quoteNoteToCardHTML(quote) : markdownToCardHTML(n.body);
	const a = (n.annotation || "").trim();
	const frame = document.createElement("iframe");
	frame.setAttribute("aria-hidden", "true");
	frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
	frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHTML(n.title || noteFileName(n))}</title>
<style>
@page { margin: 18mm; }
body { font: 11pt/1.6 Georgia, "Iowan Old Style", serif; color: #17211f; max-width: 40em; margin: 0 auto; }
.eyebrow { text-align: center; font: 600 8pt/1.4 system-ui, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #0e5e63; margin: 0 0 4pt; }
h1 { text-align: center; font-size: 22pt; line-height: 1.2; margin: 0 0 18pt; }
img { max-width: 100%; border-radius: 6pt; }
a { color: #0e5e63; }
mark { background: #ffe1cc; }
.notes, .meta { margin-top: 20pt; padding-top: 10pt; border-top: 1px solid #d9e3e1; }
.meta { font: 9pt/1.5 system-ui, sans-serif; color: #5f6d69; }
h2 { font: 600 8pt/1.4 system-ui, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #5f6d69; margin: 0 0 6pt; }
.notes p { margin: 0 0 6pt; }
blockquote { margin: 0 0 4pt; padding-left: 8pt; border-left: 2pt solid #ffb98c; color: #5f6d69; font-style: italic; }
</style></head><body>
<p class="eyebrow">${escapeHTML(dayLabel(n.dayKey))}</p>
${n.title ? `<h1>${escapeHTML(n.title)}</h1>` : ""}
<main>${body}</main>
${a ? `<section class="notes"><h2>Notes</h2>${markdownToCardHTML(a)}</section>` : ""}
${(n.comments || []).length ? `<section class="notes"><h2>Comments</h2>${n.comments.map((c) => `<blockquote>${escapeHTML(c.quote)}</blockquote><p>${escapeHTML(c.text || "")}</p>`).join("")}</section>` : ""}
<section class="meta"><h2>Metadata</h2>Date Added: ${escapeHTML(fullDate(n.createdAt))}<br>Last Edited: ${escapeHTML(fullDate(n.updatedAt || n.createdAt))}${n.article ? `<br>${escapeHTML(articleCredit(n))}` : ""}</section>
</body></html>`;
	frame.addEventListener("load", () => {
		const imgs = Array.from(frame.contentDocument.images);
		Promise.all(imgs.map((img) => (img.complete ? null : new Promise((r) => (img.onload = img.onerror = r))))).then(() => {
			frame.contentWindow.focus();
			frame.contentWindow.print();
			setTimeout(() => frame.remove(), 60000);
		});
	});
	document.body.appendChild(frame);
}

/** The pictures in a note's text (pasted or linked), as image sources. */
function noteImageSources(n) {
	const box = document.createElement("div");
	box.innerHTML = markdownToCardHTML(n.body);
	return $$("img[src]", box).map((img) => img.getAttribute("src")).filter((src) => /^(data:image\/|https?:|blob:)/.test(src));
}

/** A note's pictures as [{ name, blob }], skipping any the browser can't fetch. */
async function noteImageBlobs(n) {
	const sources = noteImageSources(n);
	const files = (n.attachments || []).filter((a) => a.kind === "image");
	const base = noteFileName(n);
	const many = sources.length + files.length > 1;
	const out = [];
	for (const [i, src] of sources.entries()) {
		try {
			const { blob, ext } = await imageBlob(src);
			out.push({ name: `${many ? `${base}-${i + 1}` : base}.${ext}`, blob });
		} catch (_) {
			/* a linked picture that can't be fetched; the rest still save */
		}
	}
	for (const meta of files) {
		const blob = await att.blobFor(meta.id);
		if (blob) out.push({ name: meta.name, blob });
	}
	return out;
}

function saveBlob(name, blob) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Save a note's pictures as image files (.png, .webp …), not as text. Several
 * pictures: one ZIP file, or each picture on its own — the person chooses.
 */
async function downloadNoteImages(n) {
	const count = noteImageSources(n).length + (n.attachments || []).filter((a) => a.kind === "image").length;
	const saveEach = async () => {
		const images = await noteImageBlobs(n);
		// A short pause between files, so the browser doesn't drop any.
		for (const [i, f] of images.entries()) {
			if (i) await new Promise((r) => setTimeout(r, 250));
			saveBlob(f.name, f.blob);
		}
		toast(images.length ? `Saved ${images.length} image${images.length === 1 ? "" : "s"}` : "Could not save the images");
	};
	if (count < 2) {
		await saveEach();
		return;
	}
	showSheet({
		title: `Save ${count} images`,
		text: "Save them together in one ZIP file, or each as its own image.",
		actions: [
			{
				label: "One ZIP file",
				style: "dark",
				onClick: async () => {
					const images = await noteImageBlobs(n);
					if (!images.length) {
						toast("Could not save the images");
						return;
					}
					saveBlob(`${noteFileName(n)}.zip`, await zipFiles(images));
					toast(`Saved ${images.length} images in a ZIP`);
				},
			},
			{ label: "Separate images", style: "outline", onClick: saveEach },
		],
	});
}

function chooseDownload(n) {
	const name = noteFileName(n);
	// A card that is only pictures downloads as the pictures themselves.
	if (imageNote(n)) {
		downloadNoteImages(n);
		return;
	}
	const pictures = noteImageSources(n).length + (n.attachments || []).filter((a) => a.kind === "image").length;
	showSheet({
		title: "Download",
		text: "Choose a format for this card.",
		actions: [
			...(pictures ? [{ label: pictures === 1 ? "Image" : `Images (${pictures})`, style: "outline", onClick: () => downloadNoteImages(n) }] : []),
			{
				label: "Markdown (.md)",
				style: "outline",
				onClick: () => {
					let md = n.title ? `# ${n.title}\n\n${n.body.trim()}` : n.body.trim();
					if (n.article) md += `\n\n---\n\nSource: [${n.article.source}](${n.article.url})${n.article.license ? `, ${n.article.license}` : ""}`;
					saveFile(`${name}.md`, withAnnotation(n, md, "## Notes"), "text/markdown;charset=utf-8");
				},
			},
			{
				label: "Plain text (.txt)",
				style: "outline",
				onClick: () => {
					const txt = n.article ? `${notePlainText(n)}\n\n${articleCredit(n)}` : notePlainText(n);
					saveFile(`${name}.txt`, withAnnotation(n, txt, "Notes"), "text/plain;charset=utf-8");
				},
			},
			{ label: "PDF", style: "dark", onClick: () => printNote(n) },
		],
	});
}

reader.addEventListener("click", async (e) => {
	const btn = e.target.closest("[data-reader-action]");
	if (!btn || btn.disabled || !readerNote) return;
	flushAnnotation();
	if (editTimer) saveEdit();
	const n = readerNote;
	if (btn.dataset.readerAction === "copy") {
		try {
			await navigator.clipboard.writeText(noteText(n));
			toast("Copied");
		} catch (_) {
			toast("Could not copy on this browser");
		}
	}
	if (btn.dataset.readerAction === "cover" && isWebArticle(n)) chooseCover(n);
	if (btn.dataset.readerAction === "download") chooseDownload(n);
	if (btn.dataset.readerAction === "share") shareNote(n);
	if (btn.dataset.readerAction === "delete") {
		confirmDeleteNote(n, {
			onDeleted: () => {
				// Nothing of the deleted card may be saved again on the way out.
				clearTimeout(annotationTimer);
				annotationTimer = 0;
				clearTimeout(editTimer);
				editTimer = 0;
				readerNote = null;
				readerEdited = false;
				$("#reader-close").click();
			},
		});
	}
});

// ---- Image viewer ---------------------------------------------------------------
//
// The full image, fitted to the screen. Pinch, the wheel / trackpad, double-tap
// and the +/- buttons zoom (1x–6x) around the point under the finger or cursor;
// drag pans once zoomed. Transform is translate + scale from the top-left corner.
// When the card has more than one image, the viewer is a carousel: swipe (at
// 100%), the side arrows or the arrow keys step through them in reading order.

const viewer = $("#viewer");
const viewerStage = $("#viewer-stage");
const viewerImg = $("#viewer-img");
const viewerLevel = $("#viewer-level");
const ZOOM_MIN = 1;
const ZOOM_MAX = 6;
const view = { scale: 1, x: 0, y: 0 };
const pointers = new Map();
let pinch = null;
let pan = null;
let lastTap = 0;
let viewerReturnFocus = null;
let viewerSet = [];
let viewerIndex = 0;

function applyView(animate = false) {
	viewer.classList.toggle("viewer--animate", animate);
	viewerImg.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
	viewer.classList.toggle("viewer--zoomed", view.scale > 1.001);
	viewerLevel.textContent = `${Math.round(view.scale * 100)}%`;
	$("#viewer-out").disabled = view.scale <= ZOOM_MIN + 0.001;
	$("#viewer-in").disabled = view.scale >= ZOOM_MAX - 0.001;
}

/** Keep the zoomed image covering the stage: no panning it off into empty space. */
function clampView() {
	const w = viewerImg.offsetWidth * view.scale;
	const h = viewerImg.offsetHeight * view.scale;
	const sw = viewerStage.clientWidth;
	const sh = viewerStage.clientHeight;
	const baseX = (sw - viewerImg.offsetWidth) / 2;
	const baseY = (sh - viewerImg.offsetHeight) / 2;
	// x/y are offsets from the image's resting (centered) spot.
	const fit = (off, size, stage, base) => (size <= stage ? (stage - size) / 2 - base : Math.min(-base, Math.max(stage - size - base, off)));
	view.x = fit(view.x, w, sw, baseX);
	view.y = fit(view.y, h, sh, baseY);
}

/** Zoom to `next`, keeping the stage point (cx, cy) fixed under the finger / cursor. */
function zoomAt(next, cx, cy, animate = false) {
	const scale = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next));
	const rect = viewerImg.getBoundingClientRect();
	const stage = viewerStage.getBoundingClientRect();
	// The image's own point under (cx, cy), in unscaled pixels.
	const ix = (cx - rect.left) / view.scale;
	const iy = (cy - rect.top) / view.scale;
	const baseX = stage.left + (viewerStage.clientWidth - viewerImg.offsetWidth) / 2;
	const baseY = stage.top + (viewerStage.clientHeight - viewerImg.offsetHeight) / 2;
	view.scale = scale;
	view.x = cx - baseX - ix * scale;
	view.y = cy - baseY - iy * scale;
	clampView();
	applyView(animate);
}

function stageCenter() {
	const r = viewerStage.getBoundingClientRect();
	return [r.left + r.width / 2, r.top + r.height / 2];
}

/** Every image in the open card that the viewer can show, in reading order. */
function readerImages() {
	return [
		...(readerLead.hidden ? [] : [readerLead]),
		...$$("img", readerBody).filter((img) => !img.closest("a[href]")),
		...$$(".att--image img", readerAtts),
	].filter((img) => img.getAttribute("src"));
}

/** Show image `i` of the set at 100%; `dir` (-1 / 1) slides it in from that side. */
function showViewerImage(i, dir = 0) {
	viewerIndex = i;
	const img = viewerSet[i];
	viewerImg.src = img.src;
	viewerImg.alt = img.alt || "";
	// The picture's caption (or, failing that, its description) under it.
	const caption = $("#viewer-caption");
	const figcaption = img.closest("figure") && img.closest("figure").querySelector("figcaption");
	caption.textContent = ((figcaption && figcaption.textContent) || img.getAttribute("title") || img.alt || "").trim();
	caption.hidden = !caption.textContent;
	view.scale = 1;
	view.x = 0;
	view.y = 0;
	applyView();
	const many = viewerSet.length > 1;
	const count = $("#viewer-count");
	count.hidden = !many;
	count.textContent = `${i + 1} / ${viewerSet.length}`;
	$("#viewer-prev").hidden = $("#viewer-next").hidden = !many;
	$("#viewer-prev").disabled = i === 0;
	$("#viewer-next").disabled = i === viewerSet.length - 1;
	if (dir && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
		viewerImg.animate([{ translate: `${dir * 48}px 0`, opacity: 0 }, { translate: "0 0", opacity: 1 }], {
			duration: 220,
			easing: "cubic-bezier(0.23, 1, 0.32, 1)",
		});
	}
}

/** Step to the previous (-1) or next (1) image; false at either end. */
function stepViewer(dir) {
	const i = viewerIndex + dir;
	if (i < 0 || i >= viewerSet.length) return false;
	showViewerImage(i, dir);
	return true;
}

function openViewer(img) {
	viewerReturnFocus = document.activeElement;
	viewerSet = readerImages();
	let i = viewerSet.indexOf(img);
	if (i < 0) {
		viewerSet = [img];
		i = 0;
	}
	pointers.clear();
	pinch = pan = null;
	viewer.hidden = false;
	showViewerImage(i);
	$("#viewer-close").focus({ preventScroll: true });
}

function closeViewer() {
	if (viewer.hidden) return;
	viewer.hidden = true;
	viewerImg.removeAttribute("src");
	viewerSet = [];
	if (viewerReturnFocus && viewerReturnFocus.isConnected) viewerReturnFocus.focus({ preventScroll: true });
	viewerReturnFocus = null;
}

$("#viewer-close").addEventListener("click", closeViewer);
$("#viewer-download").addEventListener("click", () => {
	if (!viewerImg.src) return;
	const base = readerNote ? noteFileName(readerNote) : "image";
	downloadImage(viewerImg.src, base).catch(() => toast("Could not save this image"));
});

// Pictures never bring up the browser's own press menu (save, share, open in
// a new tab) or drag out of the page: the app's long-press menu, the viewer's
// download button and the editor's image buttons do those jobs.
document.addEventListener("contextmenu", (e) => {
	if (e.target.closest && e.target.closest("img")) e.preventDefault();
});
document.addEventListener("dragstart", (e) => {
	if (e.target.closest && e.target.closest("img") && !e.target.closest(".milkdown")) e.preventDefault();
});
$("#viewer-in").addEventListener("click", () => zoomAt(view.scale * 1.5, ...stageCenter(), true));
$("#viewer-out").addEventListener("click", () => zoomAt(view.scale / 1.5, ...stageCenter(), true));
viewerLevel.addEventListener("click", () => zoomAt(1, ...stageCenter(), true));
viewerImg.addEventListener("load", () => applyView());
$("#viewer-prev").addEventListener("click", () => stepViewer(-1));
$("#viewer-next").addEventListener("click", () => stepViewer(1));
document.addEventListener("keydown", (e) => {
	if (viewer.hidden || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
	e.preventDefault();
	stepViewer(e.key === "ArrowLeft" ? -1 : 1);
});

viewerStage.addEventListener(
	"wheel",
	(e) => {
		e.preventDefault();
		// Trackpad pinch arrives as ctrl+wheel with small deltas; a mouse wheel as larger steps.
		const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
		zoomAt(view.scale * factor, e.clientX, e.clientY);
	},
	{ passive: false },
);

viewerStage.addEventListener("pointerdown", (e) => {
	viewerStage.setPointerCapture(e.pointerId);
	pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
	if (pointers.size === 2) {
		const [a, b] = [...pointers.values()];
		pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale: view.scale };
		pan = null;
	} else if (pointers.size === 1) {
		pan = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false, t: Date.now() };
	}
});
viewerStage.addEventListener("pointermove", (e) => {
	if (!pointers.has(e.pointerId)) return;
	pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
	if (pinch && pointers.size >= 2) {
		const [a, b] = [...pointers.values()];
		const dist = Math.hypot(a.x - b.x, a.y - b.y);
		zoomAt(pinch.scale * (dist / pinch.dist), (a.x + b.x) / 2, (a.y + b.y) / 2);
	} else if (pan) {
		const dx = e.clientX - pan.x;
		const dy = e.clientY - pan.y;
		if (Math.hypot(dx, dy) > 4 && !pan.moved) {
			pan.moved = true;
			// At 100%, a sideways drag is a swipe to the next / previous image.
			pan.swipe = view.scale <= 1.001 && viewerSet.length > 1 && Math.abs(dx) > Math.abs(dy);
		}
		if (pan.swipe) {
			// The image follows the finger; past either end it drags with resistance.
			const blocked = dx > 0 ? viewerIndex === 0 : viewerIndex === viewerSet.length - 1;
			view.x = blocked ? dx / 3 : dx;
			applyView();
		} else if (view.scale > 1.001 && pan.moved) {
			viewer.classList.add("viewer--dragging");
			view.x = pan.vx + dx;
			view.y = pan.vy + dy;
			clampView();
			applyView();
		}
	}
});
function endPointer(e) {
	if (!pointers.has(e.pointerId)) return;
	pointers.delete(e.pointerId);
	viewer.classList.remove("viewer--dragging");
	if (pointers.size < 2) pinch = null;
	if (pan && pan.swipe && pointers.size === 0) {
		const dx = e.clientX - pan.x;
		// A long drag, or a short quick flick, turns the page.
		const far = Math.abs(dx) > viewerStage.clientWidth * 0.2 || (Math.abs(dx) > 40 && Date.now() - pan.t < 300);
		if (!(e.type === "pointerup" && far && stepViewer(dx < 0 ? 1 : -1))) {
			view.x = 0;
			applyView(true);
		}
		pan = null;
		return;
	}
	if (e.type === "pointerup" && pan && !pan.moved && pointers.size === 0) {
		const now = Date.now();
		if (now - lastTap < 300) {
			// Double tap / click: zoom in on that spot, or back out.
			zoomAt(view.scale > 1.001 ? 1 : 2.5, e.clientX, e.clientY, true);
			lastTap = 0;
		} else {
			lastTap = now;
			// A single tap on the dark backdrop (not the image) closes the viewer.
			const onImage = e.target === viewerImg;
			if (!onImage && view.scale <= 1.001) {
				setTimeout(() => {
					if (lastTap === now) closeViewer();
				}, 300);
			}
		}
	}
	if (pointers.size === 1) {
		const [rest] = [...pointers.values()];
		pan = { x: rest.x, y: rest.y, vx: view.x, vy: view.y, moved: true };
	} else if (pointers.size === 0) {
		pan = null;
	}
}
viewerStage.addEventListener("pointerup", endPointer);
viewerStage.addEventListener("pointercancel", endPointer);
window.addEventListener("resize", () => {
	if (!viewer.hidden) {
		clampView();
		applyView();
	}
});

// ---- No page zoom -----------------------------------------------------------------
//
// The viewport meta and `touch-action` stop pinch and double-tap zoom on most
// browsers; Safari needs its gesture events cancelled, and a trackpad pinch on a
// computer arrives as ctrl+wheel. Text Size in Display settings is the way to
// make the app bigger. The image viewer handles its own zoom above.
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
	document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener(
	"wheel",
	(e) => {
		if (e.ctrlKey && !viewerStage.contains(e.target)) e.preventDefault();
	},
	{ passive: false },
);

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

const editor = $("#editor");
const editorOpenBtn = $("#editor-open");
const editorHint = $("#editor-hint-text");
const editorDate = $("#editor-date");
const editorTitle = $("#editor-title");
const editorBody = createBodyEditor($("#editor-body"), { onDefine: (w) => showDefinition(w) });
const editorSave = $("#editor-save");
const editorShuffle = $("#editor-shuffle");
const editorClose = $("#editor-close");
const editorImage = $("#editor-image");
const editorCheckbox = $("#editor-checkbox");
const editorAtts = $("#editor-atts");
const editorFile = $("#editor-file");
const editorAttach = $("#editor-attach");
let composerFiles = []; // attachment metadata of the note being written; blobs are already stored

function autosize(el) {
	el.style.height = "auto";
	el.style.height = el.scrollHeight + "px";
}

function refreshSave() {
	const bodyText = trimMarkdown(editorBody.getMarkdown());
	editorSave.disabled = isEmptyMarkdown(bodyText) && !composerFiles.length;
	editorShuffle.disabled = !!(editorTitle.value.trim() || bodyText);
}

function refreshCollapsedHint() {
	const d = state.draft.body.trim() || state.draft.title.trim();
	const n = state.draft.files.length;
	editorHint.textContent = d ? d.split("\n")[0].slice(0, 80) : n ? `${n} file${n === 1 ? "" : "s"} attached` : "Start typing here...";
}

// ---- Attachments in the composer ---------------------------------------------
//
// Picked (or shared) files are stored in IndexedDB straight away, so a draft
// keeps them across closing the editor and reloads; the note only points at
// them by id. Files nothing points at any more are cleared by gcFiles().

function renderComposerFiles() {
	editorAtts.hidden = !composerFiles.length;
	editorAtts.replaceChildren(
		...composerFiles.map((meta) => {
			const item = document.createElement("div");
			item.className = "atts__item";
			const remove = document.createElement("button");
			remove.type = "button";
			remove.className = "atts__remove";
			remove.dataset.remove = meta.id;
			remove.setAttribute("aria-label", `Remove ${meta.name}`);
			remove.innerHTML = `<svg class="icon icon--16"><use href="#i-x" /></svg>`;
			item.append(att.attachmentEl(meta), remove);
			return item;
		}),
	);
	refreshSave();
}

function saveDraftFiles() {
	if (state.editing) return;
	state.draft.files = composerFiles.slice();
	db.setSetting("draftFiles", state.draft.files);
}

/** Store and list the files; returns how many made it. A file that can't be kept says why. */
async function addFiles(files) {
	let added = 0;
	for (const file of files) {
		try {
			const meta = await att.describe(file);
			await db.putFile({ id: meta.id, name: meta.name, type: meta.type, size: meta.size, blob: file });
			att.rememberBlob(meta.id, file);
			composerFiles.push(meta);
			added++;
			renderComposerFiles();
			saveDraftFiles();
		} catch (e) {
			console.error("Could not attach", file.name, e);
			const full = e && e.name === "QuotaExceededError";
			toast(full ? `Not enough space on this device for ${file.name}` : `Could not attach ${file.name}${e && e.message ? `: ${e.message}` : ""}`);
		}
	}
	return added;
}

/** Drop stored files that no note, draft or share points at any more. */
async function gcFiles() {
	const keep = new Set([...att.attachmentIndex(state.notes).keys(), ...state.draft.files.map((a) => a.id), ...composerFiles.map((a) => a.id)]);
	const shared = await db.getSetting("sharedDraft", null);
	if (shared) shared.files.forEach((f) => keep.add(f.id));
	for (const id of await db.fileIds()) {
		if (keep.has(id)) continue;
		await db.deleteFile(id);
		att.forget(id);
	}
}

editorAttach.addEventListener("click", () => editorFile.click());
editorFile.addEventListener("change", async () => {
	const files = Array.from(editorFile.files || []);
	editorFile.value = "";
	if (!files.length) return;
	// Attaching saves the note straight away, with whatever title and text are already there.
	if (await addFiles(files)) await saveNote();
});
editorAtts.addEventListener("click", (e) => {
	const remove = e.target.closest("[data-remove]");
	if (remove) {
		composerFiles = composerFiles.filter((a) => a.id !== remove.dataset.remove);
		renderComposerFiles();
		saveDraftFiles();
		return;
	}
	attachmentClick(e);
});

let editingWhen = new Date();
let editorRoutePushed = false;

function openEditor(note = null) {
	if (parseHash().path !== "editor") {
		editorRoutePushed = true;
		go("editor");
	}
	state.editing = note;
	editingWhen = note ? new Date(note.createdAt) : new Date();
	editorDate.textContent = dayLabel(editingWhen);
	editorTitle.value = note ? note.title || "" : state.draft.title;
	autosize(editorTitle);
	const ready = editorBody.mount(note ? note.body : state.draft.body, { onChange: refreshSave });
	composerFiles = [...((note ? note.attachments : state.draft.files) || [])];
	renderComposerFiles();
	app.classList.remove("app--scrolled");
	editor.classList.add("editor--open");
	editorOpenBtn.setAttribute("aria-expanded", "true");
	Promise.all([ready, new Promise((r) => setTimeout(r, 380))]).then(() => editorBody.focus());
}

function closeEditor({ skipDraftSave = false, fromHistory = false } = {}) {
	if (!state.editing && !skipDraftSave) {
		state.draft = { title: editorTitle.value, body: editorBody.getMarkdown(), files: state.draft.files };
		saveDraftFiles();
		refreshCollapsedHint();
	}
	if (!fromHistory && parseHash().path === "editor") {
		if (editorRoutePushed) {
			editorRoutePushed = false;
			history.back();
		} else {
			go("home");
		}
	}
	state.editing = null;
	editorBody.destroy();
	att.stopAudio();
	composerFiles = [];
	editorAtts.replaceChildren();
	gcFiles(); // files added to a note and then dropped (or the edit abandoned)
	editor.classList.remove("editor--open");
	editorOpenBtn.setAttribute("aria-expanded", "false");
}

const MAX_VERSIONS = 20;

/** The card's earlier text, newest first, with `prev` (its state before this edit) added. */
function withVersion(prev) {
	const snap = { title: prev.title || "", body: prev.body, savedAt: activityAt(prev) };
	return [snap, ...(prev.versions || [])].slice(0, MAX_VERSIONS);
}

async function saveNote() {
	let body = trimMarkdown(editorBody.getMarkdown());
	const files = composerFiles.slice();
	if (isEmptyMarkdown(body)) {
		if (!files.length) return;
		body = ""; // a note of only files
	}
	const title = editorTitle.value.trim();
	const now = new Date();
	const when = editingWhen;
	const fileIds = (list) => (list || []).map((a) => a.id).join();
	let note;
	if (state.editing) {
		const prev = state.notes.find((n) => n.id === state.editing.id) || state.editing;
		const changed = body !== prev.body || title !== (prev.title || "") || fileIds(files) !== fileIds(prev.attachments);
		const redated = when.toISOString() !== prev.createdAt;
		note = {
			...prev,
			title,
			body,
			createdAt: when.toISOString(),
			dayKey: dayKey(when),
			updatedAt: now.toISOString(),
		};
		if (changed) note.versions = withVersion(prev);
		// Edited text goes to the top; a new date picked here goes where it was put.
		if (redated) delete note.editedAt;
		else if (changed) note.editedAt = now.toISOString();
		state.notes = state.notes.map((n) => (n.id === note.id ? note : n));
	} else {
		note = {
			id: uid(),
			title,
			body,
			createdAt: when.toISOString(),
			updatedAt: now.toISOString(),
			dayKey: dayKey(when),
		};
		state.notes.unshift(note);
		state.draft = { title: "", body: "", files: [] };
		db.setSetting("draftFiles", []);
		refreshCollapsedHint();
	}
	if (files.length) note.attachments = files;
	else delete note.attachments;
	state.notes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
	// Now just a card link (new, or edited to a new link): fetch it afresh.
	if (cardLink(note.body) && (!state.editing || note.body !== state.editing.body)) {
		delete note.article;
		delete note.linkChecked;
	}
	await db.putNote(note);
	state.editing = null;
	editorTitle.value = "";
	closeEditor({ skipDraftSave: true });
	renderThread();
	markDirty({ now: true });
	resolveArticle(note.id);
}

// ---------------------------------------------------------------------------
// Link cards: a note that is only a link (Wikipedia, YouTube, GitHub or an
// article anywhere else) becomes a card for what's behind it.
// ---------------------------------------------------------------------------

const articleInFlight = new Map(); // note id -> source name, while loading

function markFetching(id, source) {
	const tile = threadInner.querySelector(`.tile[data-id="${id}"]`);
	if (!tile) return;
	if (source) tile.dataset.fetching = source;
	else delete tile.dataset.fetching;
}

/** `retry`: try a link that failed for good before (linkChecked), say since the app learned to read it. */
async function resolveArticle(id, { retry = false } = {}) {
	const n = state.notes.find((x) => x.id === id);
	if (!n || n.article || (n.linkChecked && !retry) || articleInFlight.has(id) || !navigator.onLine) return;
	const link = cardLink(n.body);
	if (!link) return;
	const sourceName = linkSourceName(link);
	articleInFlight.set(id, sourceName);
	markFetching(id, sourceName);
	try {
		// Firecrawl only for links saved since this device started using it,
		// never for a retry of an old link; a link read before reuses that card.
		const firecrawl = !retry && (await mayUseFirecrawl(n));
		const tried = () => {
			const c = state.notes.find((x) => x.id === id);
			if (!c) return;
			const counted = { ...c, firecrawlTries: (c.firecrawlTries || 0) + 1 };
			state.notes = state.notes.map((x) => (x.id === id ? counted : x));
			db.putNote(counted);
		};
		const a = (firecrawl && (await cachedCard(link.url))) || (await fetchCard(link, { firecrawl, tried }));
		if (a.via === "firecrawl") cacheCard(link.url, a);
		const cur = state.notes.find((x) => x.id === id);
		if (!cur || cur.body !== n.body) return; // edited or deleted while loading
		const now = new Date().toISOString();
		const { linkChecked, ...rest } = cur; // it's a card now
		const updated = {
			...rest,
			title: cur.title || a.title,
			body: a.body || cur.body,
			// The same checks a synced card goes through, so both look alike.
			article: normalizeArticle({ ...a, body: undefined, tags: undefined, link: link.url, fetchedAt: now }, now),
			updatedAt: now,
		};
		// Tags the page was given (by Firecrawl or its own API) start the note's own.
		const tags = normalizeTags([...(cur.tags || []), ...(a.tags || [])]);
		if (tags.length) updated.tags = tags;
		if (!updated.article) throw new ArticleError("That card couldn't be kept", true);
		// Files the link brought (a picture, a PDF, a carousel's slides) are kept
		// as the note's attachments: on this device, offline, and backed up with it.
		if (Array.isArray(a.files) && a.files.length) {
			const metas = [];
			for (const { id: fileId, file } of a.files) {
				const meta = await att.describe(file, fileId);
				await db.putFile({ id: meta.id, name: meta.name, type: meta.type, size: meta.size, blob: file });
				att.rememberBlob(meta.id, file);
				metas.push(meta);
			}
			updated.attachments = [...(cur.attachments || []), ...metas];
		}
		state.notes = state.notes.map((x) => (x.id === id ? updated : x));
		await db.putNote(updated);
		markDirty({ now: true });
		if (readerNote && readerNote.id === id && readerMode === "read" && readerPreview < 0) {
			readerNote = updated;
			fillReader(updated);
		}
	} catch (e) {
		// A page that isn't there stays a plain link card for good; being offline
		// or a Wikipedia hiccup leaves it to try again later.
		const cur = state.notes.find((x) => x.id === id);
		if (e.permanent && cur && cur.body === n.body && !cur.linkChecked) {
			const updated = { ...cur, linkChecked: true, updatedAt: new Date().toISOString() };
			state.notes = state.notes.map((x) => (x.id === id ? updated : x));
			await db.putNote(updated);
			markDirty();
			toast(e.hint || `That ${sourceName} link couldn't be loaded, so it stays a link`);
		}
	} finally {
		articleInFlight.delete(id);
		renderThread({ keepScroll: true });
	}
}

/** Fetch every lone link still waiting (synced from elsewhere, or saved offline). */
async function resolvePendingArticles() {
	for (const n of state.notes.filter((x) => !x.article && !x.linkChecked && cardLink(x.body))) {
		await resolveArticle(n.id);
	}
	// Medium links that stayed links before Medium could be read: once per device.
	if (navigator.onLine && !(await db.getSetting("retriedMediumLinks"))) {
		await db.setSetting("retriedMediumLinks", true);
		const medium = state.notes.filter((x) => !x.article && x.linkChecked && cardLink(x.body) && mediumStory(cardLink(x.body).url));
		for (const n of medium) await resolveArticle(n.id, { retry: true });
	}
}
window.addEventListener("online", resolvePendingArticles);

editorOpenBtn.addEventListener("click", () => openEditor(null));
editorClose.addEventListener("click", closeEditor);
editorSave.addEventListener("click", saveNote);
editorDate.addEventListener("click", () => {
	openDatePicker({
		date: editingWhen,
		onSave: (when) => {
			editingWhen = when;
			editorDate.textContent = dayLabel(when);
			refreshSave();
		},
	});
});
editorTitle.addEventListener("input", () => {
	autosize(editorTitle);
	refreshSave();
});
editorTitle.addEventListener("keydown", (e) => {
	if (e.key === "Enter") {
		e.preventDefault();
		editorBody.focus();
	}
});
editorShuffle.addEventListener("click", () => {
	let i;
	do {
		i = Math.floor(Math.random() * QUESTIONS.length);
	} while (QUESTIONS.length > 1 && i === state.lastQuestion);
	state.lastQuestion = i;
	editorTitle.value = QUESTIONS[i];
	autosize(editorTitle);
	refreshSave();
	editorBody.focus();
});
editorImage.addEventListener("click", () => editorBody.insertImage());
editorCheckbox.addEventListener("click", () => editorBody.insertTaskList());
document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && editor.classList.contains("editor--open")) closeEditor();
	if ((e.metaKey || e.ctrlKey) && editor.classList.contains("editor--open")) {
		if (e.key.toLowerCase() === "s") {
			e.preventDefault();
			saveNote();
		}
		if (e.key === "Enter") saveNote();
	}
});

// ---------------------------------------------------------------------------
// Router (hash based so the back button works)
// ---------------------------------------------------------------------------

const pages = $$(".page");
const pageBackdrop = $("#page-backdrop");
const PARENT = {
	profile: "settings",
	notifications: "settings",
	display: "settings",
	data: "settings",
	usage: "settings",
	privacy: "settings",
	about: "settings",
	"profile/name": "profile",
	"profile/picture": "profile",
	"profile/logout": "profile",
	"profile/delete": "profile",
	"display/theme": "display",
	"display/text-size": "display",
};

function parseHash() {
	const raw = location.hash.replace(/^#\/?/, "");
	const [path, qs] = raw.split("?");
	const params = new URLSearchParams(qs || "");
	return { path: path || "home", from: params.get("from") || "" };
}

function go(path, { from = "" } = {}) {
	location.hash = path === "home" ? "" : `/${path}${from ? `?from=${from}` : ""}`;
}

function render() {
	const { path, from } = parseHash();
	if (path !== "editor" && editor.classList.contains("editor--open")) closeEditor({ fromHistory: true });
	const readingId = path.startsWith("note/") ? path.slice(5) : "";
	if (readingId) openReader(readingId);
	else closeReader();
	const open = new Set();
	let p = path;
	while (p && p !== "home") {
		open.add(p);
		if (from === "home" && p === "profile") break;
		p = PARENT[p];
	}
	// Settings (opened from the hamburger) always slides to/from the left; every
	// other page always slides to/from the right — a fixed property of which
	// page this is, not of whichever path is currently being navigated to, so
	// the direction can't go stale from a previous navigation.
	pages.forEach((el) => {
		const on = open.has(el.dataset.page);
		el.classList.toggle("page--left", el.dataset.page === "settings");
		el.classList.toggle("page--open", on);
		el.setAttribute("aria-hidden", String(!on));
	});
	pageBackdrop.classList.toggle("page-backdrop--visible", path !== "home" && path !== "editor" && !readingId);
	const profile = pages.find((el) => el.dataset.page === "profile");
	const useEl = profile.querySelector("[data-back-icon]");
	useEl.setAttribute("href", from === "home" ? "#i-x" : "#i-arrow-left");
	profile.querySelector("[data-back]").setAttribute("aria-label", from === "home" ? "Close" : "Back");

	if (path === "profile") renderProfile();
	if (path === "profile/name") {
		$("#name-input").value = state.name;
		setTimeout(() => $("#name-input").focus(), 500);
	}
	if (path === "profile/picture") renderPicturePage();
	if (path === "notifications") renderReminders();
	if (path === "display/theme") renderThemeOptions();
	if (path === "display/text-size") renderTextSizeOptions();
	if (path === "display") {
		renderDatesToggle();
		renderBlockOptions();
	}
	if (path === "data") renderData();
	if (path === "usage") renderUsage();
	if (path === "profile/logout") resetLogout();
	if (path !== "home" && path !== "editor" && !readingId) {
		const current = pages.find((el) => el.dataset.page === path);
		if (current && path !== "profile/name") setTimeout(() => current.focus({ preventScroll: true }), 500);
	} else {
		hideSheet(true);
	}
}

window.addEventListener("hashchange", render);
document.addEventListener("click", (e) => {
	const nav = e.target.closest("[data-nav]");
	if (nav) {
		go(nav.dataset.nav);
		return;
	}
	const back = e.target.closest("[data-back]");
	if (back) {
		if (history.length > 1) history.back();
		else go("home");
		return;
	}
	const themeOption = e.target.closest("[data-theme-option]");
	if (themeOption) {
		setTheme(themeOption.dataset.themeOption);
		return;
	}
	const textSizeOption = e.target.closest("[data-text-size-option]");
	if (textSizeOption) {
		setTextSize(textSizeOption.dataset.textSizeOption);
	}
});
pageBackdrop.addEventListener("click", () => {
	if (history.length > 1) history.back();
	else go("home");
});
$("#btn-menu").addEventListener("click", () => go("settings"));
$("#btn-avatar").addEventListener("click", () => go("profile", { from: "home" }));

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

function renderProfile() {
	const off = !state.googleLinked;
	const deleteRow = $("#row-delete-account");
	deleteRow.setAttribute("aria-disabled", String(off));
	deleteRow.title = off ? "Sign in with Google (Data > Google Drive backup) to use this" : "";
	$("#profile-login").textContent = off || state.needsSignIn ? "Log-in/Sign up" : "Log out";
}

$("#name-done").addEventListener("click", async () => {
	state.name = $("#name-input").value.trim();
	await db.setSetting("name", state.name);
	setAvatar();
	markDirty();
	history.back();
});
$("#name-input").addEventListener("keydown", (e) => {
	if (e.key === "Enter") $("#name-done").click();
});

// ---- Change Profile Picture --------------------------------------------------

const pictureFrameImg = $("#picture-frame-img");
const pictureFrameLetter = $("#picture-frame-letter");
let pendingAvatar = null; // null = no pending change; "" = pending removal; dataURL = pending new image

function renderPicturePage() {
	pendingAvatar = null;
	showPicturePreview(state.avatar);
}
function showPicturePreview(src) {
	const has = !!src;
	pictureFrameImg.hidden = !has;
	pictureFrameLetter.hidden = has;
	if (has) pictureFrameImg.src = src;
}

$("#picture-camera-btn").addEventListener("click", () => $("#picture-camera-input").click());
$("#picture-gallery-btn").addEventListener("click", () => $("#picture-gallery-input").click());

async function handlePictureFile(e) {
	const file = e.target.files[0];
	e.target.value = "";
	if (!file) return;
	pendingAvatar = await fileToDataURL(file);
	showPicturePreview(pendingAvatar);
}
$("#picture-camera-input").addEventListener("change", handlePictureFile);
$("#picture-gallery-input").addEventListener("change", handlePictureFile);

$("#picture-delete-btn").addEventListener("click", () => {
	pendingAvatar = "";
	showPicturePreview("");
});

$("#picture-save").addEventListener("click", async () => {
	if (pendingAvatar !== null) await setAvatarSource(pendingAvatar);
	history.back();
});

// Logging out cuts off whatever is still on its way to Drive: a shared link
// whose card is loading, or a sync that a share's page load restarted. If the
// app's storage is cleared next, that is gone for good. So log-out backs it
// all up first, and only logs out without it when asked twice.
const logoutYes = $("#logout-yes");
let logoutAnyway = false;

function resetLogout() {
	logoutAnyway = false;
	logoutYes.disabled = false;
	logoutYes.textContent = "Yes, log out";
}

/** Waits for link cards still loading (up to 20s), then syncs. True once nothing is left to back up. */
async function backUpBeforeLogout() {
	const until = Date.now() + 20000;
	while (articleInFlight.size && Date.now() < until) await new Promise((r) => setTimeout(r, 250));
	clearTimeout(syncTimer);
	await sync();
	return !state.pendingBackup;
}

logoutYes.addEventListener("click", async () => {
	if (!logoutAnyway && state.driveBackup && (state.pendingBackup || syncRun || articleInFlight.size)) {
		logoutYes.disabled = true;
		logoutYes.textContent = "Tucking your notes in…";
		const saved = await backUpBeforeLogout();
		logoutYes.disabled = false;
		if (!saved) {
			logoutAnyway = true;
			logoutYes.textContent = "Log out anyway";
			toast("Some notes haven't reached Google Drive yet. Log out now and they stay only on this device.", 5000);
			return;
		}
	}
	await signOutGoogle();
	state.driveBackup = false;
	await db.setSetting("driveBackup", false);
	await seenRemote("");
	await setGoogleLinked(false);
	resetLogout();
	go("home");
	toast("Logged out. Your notes are still on this device.");
});

$("#delete-backup-first").addEventListener("click", () => exportData());

$("#delete-account").addEventListener("click", async () => {
	const btn = $("#delete-account");
	btn.disabled = true;
	try {
		if (isSignedIn()) {
			try {
				await drive.deleteBackups();
			} catch (_) {
				/* best effort */
			}
		}
		await signOutGoogle();
		await db.wipe();
		localStorage.clear();
		sessionStorage.clear();
		if (navigator.serviceWorker) {
			const reg = await navigator.serviceWorker.getRegistration();
			if (reg) {
				const keys = await caches.keys();
				await Promise.all(keys.map((k) => caches.delete(k)));
			}
		}
		location.replace(location.pathname);
	} catch (e) {
		btn.disabled = false;
		toast("Could not finish deleting. Try again.");
	}
});

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

const toggleRem = $("#toggle-reminders");
const remList = $("#reminders");
const addRemBtn = $("#add-reminder");

function isInstalled() {
	return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function renderReminders() {
	const r = rem.getReminders();
	toggleRem.setAttribute("aria-checked", String(r.enabled));
	addRemBtn.disabled = !r.enabled;
	$("#install-note").hidden = isInstalled();
	remList.innerHTML = "";
	if (!r.times.length) {
		remList.innerHTML = '<li class="reminders__empty">No reminders yet.</li>';
	}
	r.times.forEach((t) => {
		const d = rem.describe(t);
		const li = document.createElement("li");
		li.className = "reminder" + (r.enabled ? "" : " reminder--off");
		li.innerHTML = `
      <div class="reminder__text"><div class="reminder__label"></div><div class="reminder__time"></div></div>
      <button class="iconbtn reminder__edit" type="button" aria-label="Edit reminder" ${r.enabled ? "" : "disabled"}>
        <svg class="icon icon--16"><use href="#i-pencil"/></svg>
      </button>`;
		li.querySelector(".reminder__label").textContent = d.label;
		li.querySelector(".reminder__time").textContent = d.time;
		li.querySelector(".reminder__edit").addEventListener("click", () => {
			openPicker({
				hour: t.hour,
				minute: t.minute,
				onSave: async ({ hour, minute }) => {
					await rem.updateReminder(t.id, hour, minute);
					renderReminders();
				},
				onDelete: async () => {
					await rem.removeReminder(t.id);
					renderReminders();
				},
			});
		});
		remList.appendChild(li);
	});
}

toggleRem.addEventListener("click", async () => {
	const r = rem.getReminders();
	const want = !r.enabled;
	const ok = await rem.setEnabled(want);
	if (want && !ok) {
		const p = rem.permissionState();
		toast(
			p === "denied"
				? "Notifications are blocked for this site in your browser settings."
				: p === "unsupported"
					? "This browser cannot show notifications."
					: "Allow notifications to turn reminders on.",
		);
	}
	renderReminders();
});

addRemBtn.addEventListener("click", () => {
	openPicker({
		hour: 8,
		minute: 15,
		deleteLabel: "Cancel",
		onSave: async ({ hour, minute }) => {
			await rem.addReminder(hour, minute);
			renderReminders();
		},
	});
});

// ---------------------------------------------------------------------------
// Data: Drive backup, export, import
// ---------------------------------------------------------------------------

const toggleDrive = $("#toggle-drive");
const driveStatus = $("#drive-status");
const importFile = $("#import-file");
const toggleBiometric = $("#toggle-biometric");
const bioNote = $("#biometric-note");
let importCancelled = false;

function payload() {
	return {
		app: EXPORT_SIGNATURE,
		version: EXPORT_VERSION,
		exportedAt: new Date().toISOString(),
		name: state.name,
		notes: state.notes,
		deleted: state.deleted,
	};
}

function renderData() {
	toggleDrive.setAttribute("aria-checked", String(state.driveBackup));
	const del = $("#row-delete-backup");
	del.setAttribute("aria-disabled", String(!state.googleLinked));
	del.title = state.googleLinked ? "" : "Turn on Google Drive backup first to sign in";
	driveStatus.hidden = !state.driveBackup;
	driveStatus.textContent = state.needsSignIn
		? "Google needs you to sign in again. Go to Profile and tap Log-in/Sign up."
		: state.pendingBackup
		? "Some changes are waiting to back up. They will go up when you are back online."
		: "Syncing with a hidden folder in your Google Drive after every save. Pull down on your notes to get changes from your other devices.";

	toggleBiometric.setAttribute("aria-checked", String(state.biometricEnabled));
	toggleBiometric.disabled = !state.bioSupported;
	bioNote.hidden = state.bioSupported;
	renderDriveUsage();
}

// ---- Drive storage ------------------------------------------------------------------
//
// While backup is on, the Usage page shows how full the Google account's Drive
// is, split into this app's hidden folder and everything else. Asked for at
// most once a minute, only while the page is open.

const driveUsage = $("#drive-usage");
let usageAt = 0;
let usage = null;

async function renderDriveUsage() {
	const show = state.driveBackup && !state.needsSignIn && isSignedIn();
	const waiting = show && !usage && navigator.onLine;
	driveUsage.hidden = !show || (!usage && !waiting);
	usageLoading(driveUsage, waiting && "Measuring…");
	$("#drive-usage-off").hidden = show;
	if (!show || parseHash().path !== "usage") return;
	if (usage) paintDriveUsage();
	if (Date.now() - usageAt < 60000 || !navigator.onLine) return;
	usageAt = Date.now();
	try {
		const [quota, app] = await Promise.all([drive.storageQuota(), drive.appDataBytes()]);
		usage = { ...quota, app };
		paintDriveUsage();
	} catch (e) {
		usageAt = 0;
		if (!usage) {
			driveUsage.hidden = true;
			usageLoading(driveUsage, false);
		}
		if (isNeedsSignIn(e)) showSignInNeeded();
	}
}

/** A usage card still waiting on its first numbers shows as a skeleton with a
 *  rainbow ring and `word` in place of the total; false shows it as normal. */
function usageLoading(card, word) {
	card.classList.toggle("usage--loading", !!word);
	card.setAttribute("aria-busy", String(!!word));
	if (word) card.querySelector(".usage__total").textContent = word;
}

const bytes = (n) => att.sizeLabel(n) || "0 B";

function paintDriveUsage() {
	const { limit, usage: used, app } = usage;
	const total = used == null ? app : Math.max(used, app);
	driveUsage.hidden = false;
	usageLoading(driveUsage, false);
	const pct = (v) => (limit ? Math.min(100, (v / limit) * 100) : 0);
	// Unlimited (some Workspace accounts): no bar to fill, just the figures.
	$("#drive-usage-bar").hidden = !limit;
	$("#drive-usage-app").style.width = `${Math.max(app ? 0.6 : 0, pct(app))}%`;
	$("#drive-usage-other").style.width = `${pct(Math.max(0, total - app))}%`;
	$("#drive-usage-bar").setAttribute("aria-valuenow", String(Math.round(pct(total))));
	$("#drive-usage-bar").setAttribute("aria-valuetext", limit ? `${bytes(total)} of ${bytes(limit)} used` : `${bytes(total)} used`);
	$("#drive-usage-total").textContent = limit ? `${bytes(total)} of ${bytes(limit)}` : `${bytes(total)} used`;
	$("#drive-usage-app-text").textContent = `Sincerely Yours ${bytes(app)}`;
	$("#drive-usage-other-text").textContent = `Other files ${bytes(Math.max(0, total - app))}`;
	driveUsage.classList.toggle("usage--full", !!limit && total / limit > 0.9);
}

// ---- Firecrawl credits --------------------------------------------------------------
//
// Link cards read with Firecrawl spend credits from one account that everyone
// using the app shares. The Usage page shows what's left, what this device
// spent this month, and the reserve that is never spent (api/firecrawl.js).

const fcUsage = $("#firecrawl-usage");
let fcAccount = null;
let fcAt = 0;
let fcFailed = false; // the last ask for credits got no answer

function renderUsage() {
	renderDriveUsage();
	renderFirecrawlUsage();
}

async function renderFirecrawlUsage() {
	if (parseHash().path !== "usage") return;
	paintFirecrawlUsage(await deviceUsage());
	if (Date.now() - fcAt < 30000 || !navigator.onLine) return;
	fcAt = Date.now();
	fcFailed = false;
	try {
		fcAccount = await accountUsage();
	} catch (_) {
		fcAt = 0;
		fcFailed = true;
	}
	paintFirecrawlUsage(await deviceUsage());
}
window.addEventListener("sy-firecrawl-usage", () => {
	fcAt = 0; // credits just changed: ask again
	renderFirecrawlUsage();
});

const credits = (n) => `${Math.max(0, Math.round(n)).toLocaleString()} credit${Math.round(n) === 1 ? "" : "s"}`;

function paintFirecrawlUsage(device) {
	const note = $("#firecrawl-usage-note");
	const a = fcAccount;
	const waiting = !a && navigator.onLine && !fcFailed;
	fcUsage.hidden = !a && !waiting;
	usageLoading(fcUsage, waiting && "Tallying…");
	if (!a) {
		note.textContent = waiting
			? ""
			: navigator.onLine
			? "Firecrawl didn't answer just now. Open this page again to try once more."
			: "Firecrawl credits show here when you're online.";
		return;
	}
	// Bonus credits can leave more than the plan's own; the bar is out of whichever is bigger.
	const used = Math.max(0, a.plan - a.remaining);
	const size = Math.max(1, used + a.remaining);
	const mine = Math.min(used, device.credits);
	const pct = (v) => Math.min(100, (v / size) * 100);
	$("#firecrawl-usage-device").style.width = `${Math.max(mine ? 0.6 : 0, pct(mine))}%`;
	$("#firecrawl-usage-other").style.width = `${pct(used - mine)}%`;
	$("#firecrawl-usage-reserve").style.width = `${pct(Math.min(a.reserve, a.remaining))}%`;
	$("#firecrawl-usage-bar").setAttribute("aria-valuenow", String(Math.round(pct(used))));
	$("#firecrawl-usage-bar").setAttribute("aria-valuetext", `${credits(a.remaining)} left`);
	$("#firecrawl-usage-total").textContent = `${credits(a.remaining)} left`;
	$("#firecrawl-usage-device-text").textContent = `This device ${credits(device.credits)} this month`;
	$("#firecrawl-usage-other-text").textContent = `Used ${credits(used)}`;
	// With bonus credits on top of the plan, nothing counts as used yet.
	$("#firecrawl-usage-other-text").parentElement.hidden = !used;
	$("#firecrawl-usage-reserve-text").textContent = `Reserve ${credits(a.reserve)}`;
	const renews = a.periodEnd ? new Date(a.periodEnd).toLocaleDateString(undefined, { month: "long", day: "numeric" }) : "";
	fcUsage.classList.toggle("usage--full", a.off);
	const lines = [];
	if (a.off) lines.push(`Credits are down to the reserve, so new link cards use free sources only${renews ? ` until they renew on ${renews}` : ""}.`);
	else if (device.pausedUntil > Date.now()) lines.push(`Many cards were read just now, so Firecrawl is resting until ${clockTime(new Date(device.pausedUntil).toISOString())}. New cards use free sources meanwhile.`);
	else lines.push(`Firecrawl reads pages for new link cards and writes their summaries. Each card uses about 5 credits${renews ? `; credits renew on ${renews}` : ""}.`);
	lines.push(`${device.calls} of 20 Firecrawl cards used today on this device. Links saved before this feature never use it.`);
	note.textContent = lines.join(" ");
}

// Merge notes by id; the newer updatedAt wins (see wins()).
async function mergeNotes(incoming, onProgress) {
	const byId = new Map(state.notes.map((n) => [n.id, n]));
	const toPut = [];
	incoming.forEach((n) => {
		const cur = byId.get(n.id);
		if (!cur || wins(n, cur)) {
			byId.set(n.id, n);
			toPut.push(n);
		}
	});
	const CHUNK = 25;
	for (let i = 0; i < toPut.length; i += CHUNK) {
		if (importCancelled) break;
		await db.putNotes(toPut.slice(i, i + CHUNK));
		onProgress && onProgress(Math.min(1, (i + CHUNK) / Math.max(1, toPut.length)));
		await new Promise((r) => setTimeout(r, 40)); // let the bar breathe
	}
	state.notes = await db.allNotes();
	// An explicit import brings notes back even if this device deleted them
	// earlier; drop their tombstones so the next sync does not delete them again.
	const revived = toPut.filter((n) => state.deleted[n.id]);
	if (revived.length) {
		state.deleted = { ...state.deleted };
		revived.forEach((n) => delete state.deleted[n.id]);
		await db.setSetting("deleted", state.deleted);
	}
	return toPut.length;
}

// Two-way merge with the Drive copy, per note: the most recent change wins,
// whether that is an edit (updatedAt) or a delete (tombstone time).
// Returns how many notes changed here and whether Drive is missing anything
// this device has (so the caller knows to upload).
async function mergeRemote(remote) {
	const deleted = { ...state.deleted };
	for (const [id, at] of Object.entries(remote.deleted)) {
		if (at > (deleted[id] || "")) deleted[id] = at;
	}
	const isDead = (n) => !!deleted[n.id] && deleted[n.id] >= (n.updatedAt || "");

	const byId = new Map(state.notes.map((n) => [n.id, n]));
	const remoteById = new Map(remote.notes.map((n) => [n.id, n]));
	const toPut = [];
	const toDelete = [];
	remote.notes.forEach((n) => {
		if (isDead(n)) return;
		const cur = byId.get(n.id);
		if (!cur || wins(n, cur)) {
			byId.set(n.id, n);
			toPut.push(n);
		}
	});
	for (const n of byId.values()) {
		if (isDead(n)) {
			byId.delete(n.id);
			toDelete.push(n.id);
		}
	}

	let remoteStale = Object.keys(deleted).some((id) => deleted[id] !== remote.deleted[id]);
	if (!remoteStale) {
		for (const n of byId.values()) {
			const r = remoteById.get(n.id);
			// Drive is behind when it lacks a note, has an older copy, or has
			// one that lost its card details (wins() on a tie): upload to repair it.
			if (!r || wins(n, r)) {
				remoteStale = true;
				break;
			}
		}
	}

	// Update memory first, in one step, so a save that lands while IndexedDB
	// is still writing is not overwritten by this merge.
	state.notes = [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
	state.deleted = deleted;
	if (toPut.length) await db.putNotes(toPut);
	for (const id of toDelete) await db.deleteNote(id);
	await db.setSetting("deleted", deleted);
	if (toPut.length || toDelete.length) await gcFiles();
	return { changed: toPut.length + toDelete.length, remoteStale };
}

function validComment(c) {
	return c && typeof c.id === "string" && typeof c.quote === "string" && c.quote && typeof c.createdAt === "string";
}

function normalizeComment(c) {
	const str = (v) => (typeof v === "string" ? v : "");
	return {
		id: c.id,
		quote: c.quote,
		prefix: str(c.prefix).slice(-CONTEXT_CHARS),
		suffix: str(c.suffix).slice(0, CONTEXT_CHARS),
		text: str(c.text),
		createdAt: c.createdAt,
		updatedAt: str(c.updatedAt) || c.createdAt,
	};
}

function validNote(n) {
	return n && typeof n.id === "string" && typeof n.body === "string" && typeof n.createdAt === "string";
}

// ---- Link card schema ---------------------------------------------------------------
//
// A link card is a note with an `article`: what was fetched from the link.
// Every note that comes from Drive or an import goes through this, so it
// must keep all of each kind's fields. A field it drops is gone on the other
// device, and a card that loses its `article` turns into a long written
// note made of the fetched text. Fields every kind has:
//   kind, source, license, url (the original), link (as typed), title,
//   description, image (data: or https:), fetchedAt, lang
// and by kind:
//   youtube   videoId
//   github    repo { owner, fullName, stars, forks, watchers, issues,
//             language, topics, homepage, branch, archived, fork, createdAt, pushedAt }
//   web       byline, publication, publishedAt, originalImage, coverSource
// Every card also has a `type` (src/cards/types.js), the kind of thing it is;
// cards saved before types existed get theirs from their kind. Cards of the
// newer types keep their kind equal to their type, and carry:
//   via (api | firecrawl | page | file), provider, summary, pictures[]
//   and one object of details named after the type (DETAIL_KEYS).

/** Which kind of link card a stored article is, judged by its URL; null if none. */
function articleKind(a) {
	if (/^https:\/\/[a-z0-9-]+(\.m)?\.wikipedia\.org\//i.test(a.url)) return "wikipedia";
	if (/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(a.url)) return a.kind === "youtube" || !a.kind ? "youtube" : CARD_TYPES.includes(a.kind) ? a.kind : null;
	if (/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+/i.test(a.url)) return a.kind === "web" ? "web" : "github";
	if (!/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(a.url)) return null;
	if (a.kind === "web") return "web";
	return CARD_TYPES.includes(a.kind) ? a.kind : null;
}

const SOURCE_BY_KIND = { wikipedia: "Wikipedia", youtube: "YouTube", github: "GitHub" };
const TYPE_BY_KIND = { wikipedia: "article", youtube: "video", github: "repo", web: "article" };
// The details object each type keeps (its fields are checked when shown).
const DETAIL_KEYS = ["chat", "thread", "media", "product", "music", "font", "slides", "recipe", "book", "movie", "page"];

/**
 * A card's details as plain JSON: strings, numbers, booleans, arrays and
 * objects only, cut down to sane sizes. Pictures and links in them are
 * checked where they're shown.
 */
function plainData(v, depth = 0) {
	if (typeof v === "string") return v.slice(0, 100000);
	if (typeof v === "number") return Number.isFinite(v) ? v : null;
	if (typeof v === "boolean" || v === null) return v;
	if (depth > 5) return null;
	if (Array.isArray(v)) return v.slice(0, 500).map((x) => plainData(x, depth + 1));
	if (typeof v === "object") {
		const out = {};
		for (const [k, x] of Object.entries(v).slice(0, 60)) if (x !== undefined && !/^__/.test(k)) out[k] = plainData(x, depth + 1);
		return out;
	}
	return null;
}

function normalizeArticle(a, createdAt) {
	const kind = articleKind(a);
	if (!kind) return null;
	const type = CARD_TYPES.includes(a.type) ? a.type : TYPE_BY_KIND[kind] || kind;
	const str = (v, max = 2000) => (typeof v === "string" ? v.slice(0, max) : "");
	const num = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
	const date = (v) => (typeof v === "string" && !isNaN(Date.parse(v)) ? v : "");
	const imageSrc = (v) => (typeof v === "string" && /^(?:data:image\/|https:\/\/)/i.test(v) ? v : "");
	const out = {
		kind,
		type,
		source: SOURCE_BY_KIND[kind] || str(a.source, 120) || new URL(a.url).hostname.replace(/^www\./, ""),
		license: kind === "wikipedia" ? "CC BY-SA 4.0" : kind === "youtube" ? "" : str(a.license, 120),
		url: a.url,
		link: typeof a.link === "string" ? a.link : a.url,
		lang: str(a.lang, 12) || (kind === "wikipedia" ? "en" : ""),
		title: str(a.title, 500),
		description: str(a.description),
		image: imageSrc(a.image),
		fetchedAt: date(a.fetchedAt) || createdAt,
	};
	if (kind === "youtube" && /^[\w-]{11}$/.test(a.videoId || "")) out.videoId = a.videoId;
	if (kind === "github" && a.repo && typeof a.repo === "object") {
		const r = a.repo;
		out.repo = {
			owner: str(r.owner, 100),
			fullName: str(r.fullName, 200),
			stars: num(r.stars),
			forks: num(r.forks),
			...(Number.isFinite(r.watchers) ? { watchers: num(r.watchers) } : {}),
			issues: num(r.issues),
			language: str(r.language, 60),
			topics: Array.isArray(r.topics) ? r.topics.filter((t) => typeof t === "string").slice(0, 30) : [],
			homepage: /^https?:\/\//i.test(r.homepage || "") ? str(r.homepage, 500) : "",
			branch: str(r.branch, 200),
			archived: r.archived === true,
			fork: r.fork === true,
			createdAt: date(r.createdAt) || out.fetchedAt,
			pushedAt: date(r.pushedAt) || out.fetchedAt,
		};
	}
	if (kind === "github" && out.repo) out.repo.host = a.repo.host === "Bitbucket" ? "Bitbucket" : "GitHub";
	if (kind !== "wikipedia" && kind !== "youtube" && kind !== "github") {
		if (str(a.byline, 200)) out.byline = str(a.byline, 200);
		if (str(a.publication, 200)) out.publication = str(a.publication, 200);
		if (date(a.publishedAt)) out.publishedAt = a.publishedAt;
		if (typeof a.originalImage === "string") out.originalImage = imageSrc(a.originalImage);
		if (/^https:\/\//i.test(a.coverSource || "")) out.coverSource = a.coverSource;
	}
	if (["api", "firecrawl", "page", "file"].includes(a.via)) out.via = a.via;
	if (str(a.provider, 60)) out.provider = str(a.provider, 60);
	if (str(a.summary, 2000)) out.summary = str(a.summary, 2000);
	if (Array.isArray(a.pictures)) {
		const pics = a.pictures.filter((p) => typeof p === "string" && /^https:\/\//i.test(p)).slice(0, 60);
		if (pics.length) out.pictures = pics;
	}
	for (const k of DETAIL_KEYS) if (a[k] && typeof a[k] === "object") out[k] = plainData(a[k]);
	// A Bitbucket repository keeps its details like a GitHub one (checked when shown).
	if (kind === "repo" && a.repo && typeof a.repo === "object") out.repo = { ...plainData(a.repo), host: "Bitbucket" };
	return out;
}

/** A note's tags: lowercase words, no "#", no repeats, at most 30. */
function normalizeTags(list) {
	if (!Array.isArray(list)) return [];
	const out = [];
	for (const t of list) {
		const tag = cleanTag(t);
		if (tag && !out.includes(tag)) out.push(tag);
	}
	return out.slice(0, 30);
}

function cleanTag(t) {
	return typeof t === "string" ? t.replace(/^#+/, "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 40) : "";
}

/**
 * Whether `a` should replace `b` when the same note is on both sides of a
 * merge: the newer edit wins. On a tie, the copy that is still a link card
 * wins, so a copy that lost its card details (synced by a version that
 * dropped them) is repaired from one that kept them.
 */
function wins(a, b) {
	const at = a.updatedAt || "";
	const bt = b.updatedAt || "";
	if (at !== bt) return at > bt;
	return !!a.article && !b.article;
}

function normalizeNotes(arr) {
	return arr.filter(validNote).map((n) => ({
		id: n.id,
		title: typeof n.title === "string" ? n.title : "",
		body: n.body,
		createdAt: n.createdAt,
		updatedAt: typeof n.updatedAt === "string" ? n.updatedAt : n.createdAt,
		dayKey: typeof n.dayKey === "string" ? n.dayKey : dayKey(new Date(n.createdAt)),
		...(typeof n.annotation === "string" && n.annotation ? { annotation: n.annotation } : {}),
		...(typeof n.editedAt === "string" ? { editedAt: n.editedAt } : {}),
		...(normalizeHighlights(n.highlights).length ? { highlights: normalizeHighlights(n.highlights) } : {}),
		...(Array.isArray(n.comments) && n.comments.some(validComment) ? { comments: n.comments.filter(validComment).map(normalizeComment) } : {}),
		...(Array.isArray(n.bookmarks) && n.bookmarks.some(validComment)
			? { bookmarks: n.bookmarks.filter(validComment).map(({ id, quote, prefix, suffix, createdAt }) => normalizeComment({ id, quote, prefix, suffix, createdAt })).map(({ text, updatedAt, ...b }) => b) }
			: {}),
		...(normalizeTags(n.tags).length ? { tags: normalizeTags(n.tags) } : {}),
		...(Number.isInteger(n.firecrawlTries) && n.firecrawlTries > 0 ? { firecrawlTries: Math.min(n.firecrawlTries, 9) } : {}),
		...(n.linkChecked === true ? { linkChecked: true } : {}),
		...(n.sortChecked === true ? { sortChecked: true } : {}),
		...(typeof n.from === "string" && n.from ? { from: n.from, ...(n.fromNotes === true ? { fromNotes: true } : {}) } : {}),
		...(att.normalizeAttachments(n.attachments).length ? { attachments: att.normalizeAttachments(n.attachments) } : {}),
		...(n.article && typeof n.article === "object" && typeof n.article.url === "string" && normalizeArticle(n.article, n.createdAt)
			? { article: normalizeArticle(n.article, n.createdAt) }
			: {}),
		...(Array.isArray(n.versions)
			? {
					versions: n.versions
						.filter((v) => v && typeof v.body === "string" && typeof v.savedAt === "string")
						.map((v) => ({ title: typeof v.title === "string" ? v.title : "", body: v.body, savedAt: v.savedAt }))
						.slice(0, MAX_VERSIONS),
				}
			: {}),
	}));
}

function parseBackup(text) {
	let data;
	try {
		data = typeof text === "string" ? JSON.parse(text) : text;
	} catch (_) {
		return null;
	}
	if (!data || data.app !== EXPORT_SIGNATURE || !Array.isArray(data.notes)) return null;
	const deleted = {};
	if (data.deleted && typeof data.deleted === "object") {
		for (const [id, at] of Object.entries(data.deleted)) if (typeof at === "string") deleted[id] = at;
	}
	return { name: typeof data.name === "string" ? data.name : "", notes: normalizeNotes(data.notes), deleted };
}

// ---- Drive sign-in --------------------------------------------------------
//
// The app has no separate account system: "signed in" means linked to
// Google with Drive backup on. This flow is shared by the Data page's
// backup toggle and the Profile page's "Log-in/Sign up" button.
//
// Sign-in is a full-page trip to Google and back, so anything unsaved is
// kept first: an open note is saved, and the unsent draft is parked in
// sessionStorage and put back when the page returns.

const DRAFT_KEY = "sy:draft-before-sign-in";

async function signInWithGoogle() {
	// Already signed in on this device (e.g. backup switched off and on
	// again): no need to leave the page.
	if (state.googleLinked && !state.needsSignIn && isSignedIn()) return connectDrive();
	try {
		if (editor.classList.contains("editor--open")) {
			if (!state.editing) state.draft = { title: editorTitle.value, body: editorBody.getMarkdown(), files: composerFiles.slice() };
			await saveNote();
		}
		if (state.draft.title.trim() || state.draft.body.trim()) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(state.draft));
		await startGoogleSignIn(); // the page leaves for Google here
	} catch (e) {
		toast(e.message || "Could not open Google sign-in");
	}
	return false;
}

function restoreDraft() {
	try {
		const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
		sessionStorage.removeItem(DRAFT_KEY);
		if (saved && !state.draft.title && !state.draft.body) state.draft = { ...state.draft, title: saved.title || "", body: saved.body || "" };
	} catch (_) {
		/* nothing to restore */
	}
}

/** Runs on page load. Returns true when this load is the way back from
 *  Google's sign-in (finished or not), false otherwise. */
async function resumeGoogleSignIn() {
	let back;
	try {
		back = await finishGoogleSignIn();
	} catch (e) {
		toast(e.message || "Google sign-in did not finish. Please try again.");
		return true;
	}
	if (!back) return false;
	await connectDrive();
	renderProfile();
	renderData();
	return true;
}

/** After sign-in: link the account, load the profile picture, merge with the
 *  Drive copy and switch backup on. */
async function connectDrive() {
	try {
		await setGoogleLinked(true);
		try {
			const prof = await drive.fetchProfile();
			if (prof) {
				if (!state.name && prof.given_name) {
					state.name = prof.given_name;
					await db.setSetting("name", state.name);
				}
				if (prof.picture) await setAvatarSource(await drive.fetchAvatar(prof.picture));
			}
		} catch (_) {
			/* profile is optional */
		}
		const remote = await pullRemote({ always: true });
		if (remote) {
			const { changed } = await mergeRemote(remote);
			if (!state.name && remote.name) {
				state.name = remote.name;
				await db.setSetting("name", state.name);
				setAvatar();
			}
			if (changed) {
				renderThread();
				toast(`Restored ${changed} note${changed === 1 ? "" : "s"} from Google Drive`);
			}
		}
		state.driveBackup = true;
		await db.setSetting("driveBackup", true);
		await seenRemote((await drive.uploadBackup(payload()))?.modifiedTime);
		state.pendingBackup = false;
		await db.setSetting("pendingBackup", false);
		toast("Backed up to Google Drive");
		// Pictures and other files come down now, not on the next save.
		sync();
		return true;
	} catch (e) {
		state.driveBackup = false;
		await db.setSetting("driveBackup", false);
		toast(e.message || "Could not connect to Google Drive");
		return false;
	}
}

toggleDrive.addEventListener("click", async () => {
	if (state.driveBackup) {
		state.driveBackup = false;
		await db.setSetting("driveBackup", false);
		renderData();
		return;
	}
	toggleDrive.disabled = true;
	await signInWithGoogle();
	toggleDrive.disabled = false;
	renderData();
});

const profileLogin = $("#profile-login");
profileLogin.addEventListener("click", async () => {
	if (state.googleLinked && !state.needsSignIn) {
		go("profile/logout");
		return;
	}
	profileLogin.disabled = true;
	await signInWithGoogle();
	profileLogin.disabled = false;
	renderProfile();
	renderData();
});

// ---- Biometric toggle --------------------------------------------------------

toggleBiometric.addEventListener("click", async () => {
	if (state.biometricEnabled) {
		await bio.disable();
		state.biometricEnabled = false;
		renderData();
		toast("Biometric credentials turned off.");
		return;
	}
	toggleBiometric.disabled = true;
	try {
		await bio.enable();
		state.biometricEnabled = true;
		toast("Biometric credentials turned on.");
	} catch (e) {
		toast(e.name === "NotAllowedError" ? "Biometric setup was cancelled." : "Could not set up biometric credentials.");
	}
	renderData();
});

// ---- Delete backup ----------------------------------------------------------

$("#row-delete-backup").addEventListener("click", () => {
	showSheet({
		tone: "danger",
		title: "Delete Backup",
		text: "This permanently deletes the hidden Sincerely Yours backup files from Google Drive.",
		actions: [
			{
				label: "Yes, delete backup",
				style: "ghost",
				onClick: async () => {
					try {
						const n = await drive.deleteBackups();
						state.driveBackup = false;
						await db.setSetting("driveBackup", false);
						renderData();
						toast(n ? "Backup deleted. Automatic backup is now off." : "There was no backup to delete.");
					} catch (e) {
						if (isNeedsSignIn(e)) {
							showSignInNeeded();
							toast("Sign in with Google again (Profile > Log-in/Sign up) to delete the backup.");
						} else toast(e.message || "Could not reach Google Drive");
					}
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
});

// ---- Export -------------------------------------------------------------------

function exportData() {
	const blob = new Blob([JSON.stringify(payload(), null, 2)], { type: "application/json" });
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = `sincerely-yours-${dayKey(new Date())}.json`;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 4000);
	showSheet({
		title: "Downloaded!",
		text: "Wait for a few seconds to finish download your data. You can close this popup.",
		actions: [{ label: "Close", style: "dark" }],
	});
}
$("#row-download").addEventListener("click", exportData);

// ---- Import -------------------------------------------------------------------

function importFailed() {
	showSheet({
		tone: "danger",
		title: "Import Failed",
		text: "The data you’re trying to import doesn’t belong here. Please try another file.",
		actions: [
			{ label: "Cancel", style: "ghost" },
			{ label: "Try another file", style: "white", onClick: () => importFile.click() },
		],
	});
}

$("#row-import").addEventListener("click", () => {
	importFile.value = "";
	importFile.click();
});

importFile.addEventListener("change", async () => {
	const file = importFile.files && importFile.files[0];
	if (!file) return;
	importCancelled = false;
	const ui = showSheet({
		title: "Import data",
		text: "Wait for a few seconds to finish importing your data. Do not close this popup when the import is still on progress.",
		progress: true,
		dismissible: false,
		actions: [
			{
				label: "Cancel",
				style: "dark",
				onClick: () => {
					importCancelled = true;
				},
			},
		],
	});
	let text;
	try {
		text = await file.text();
	} catch (_) {
		hideSheet();
		importFailed();
		return;
	}
	ui.setProgress(0.1);
	const data = parseBackup(text);
	if (!data) {
		hideSheet();
		importFailed();
		return;
	}
	const added = await mergeNotes(data.notes, (p) => ui.setProgress(0.1 + p * 0.9));
	if (!state.name && data.name) {
		state.name = data.name;
		await db.setSetting("name", state.name);
		setAvatar();
	}
	hideSheet();
	renderThread();
	markDirty();
	toast(importCancelled ? "Import stopped" : `Imported ${added} note${added === 1 ? "" : "s"}`);
});

// ---------------------------------------------------------------------------
// Display: theme + text size
// ---------------------------------------------------------------------------

const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");
const metaThemeColors = $$('meta[name="theme-color"]');

function resolvedTheme() {
	return state.theme === "system" ? (prefersDark.matches ? "dark" : "light") : state.theme;
}

function applyTheme() {
	const resolved = resolvedTheme();
	document.documentElement.dataset.theme = resolved;
	const color = resolved === "dark" ? "#0d1413" : "#f3f7f6";
	metaThemeColors.forEach((el) => el.setAttribute("content", color));
}

// Only matters while the setting is "system" — light/dark stay put either way.
prefersDark.addEventListener("change", () => {
	if (state.theme === "system") applyTheme();
});

async function setTheme(value) {
	state.theme = value;
	await db.setSetting("theme", value);
	applyTheme();
	renderThemeOptions();
}

function renderThemeOptions() {
	$$("#theme-options [data-theme-option]").forEach((el) => {
		el.setAttribute("aria-checked", String(el.dataset.themeOption === state.theme));
	});
}

// Text sizes used to be named "small" (0.875x) / "medium" (1x) / "large"
// (1.125x); 1x is now the smallest, so map old saved values onto the new scale.
const TEXT_SIZES = ["1", "1.2", "1.3", "1.4", "1.5"];
const LEGACY_TEXT_SIZES = { small: "1", medium: "1", large: "1.2" };
function normalizeTextSize(value) {
	if (TEXT_SIZES.includes(value)) return value;
	return LEGACY_TEXT_SIZES[value] || "1";
}

function applyTextSize() {
	document.documentElement.dataset.textSize = state.textSize;
}

const toggleDates = $("#toggle-dates");
function renderDatesToggle() {
	toggleDates.setAttribute("aria-checked", String(state.showDates));
}
toggleDates.addEventListener("click", async () => {
	state.showDates = !state.showDates;
	renderDatesToggle();
	await db.setSetting("showDates", state.showDates);
	renderThread({ keepScroll: true });
});

// Display > Wrap tables and code (Alt+Z anywhere): an attribute on <html> the
// card and reader CSS reads. Off by default: wide tables and code keep their
// lines and scroll sideways.
const toggleWrap = $("#toggle-wrap");

function applyBlocks() {
	document.documentElement.dataset.wrap = state.wrap ? "on" : "off";
}

function renderBlockOptions() {
	toggleWrap.setAttribute("aria-checked", String(state.wrap));
	$$("#columns-options [data-columns-option]").forEach((b) => b.setAttribute("aria-checked", String(Number(b.dataset.columnsOption) === state.columns)));
}

// Display > Columns on a computer: how many columns the thread has from 1024px up.
$("#columns-options").addEventListener("click", async (e) => {
	const b = e.target.closest("[data-columns-option]");
	if (!b) return;
	state.columns = Number(b.dataset.columnsOption);
	renderBlockOptions();
	layoutCards();
	await db.setSetting("columns", state.columns);
});
$("#columns-options").addEventListener("keydown", (e) => {
	if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
	e.preventDefault();
	const options = [3, 4, 5];
	const step = e.key === "ArrowRight" ? 1 : -1;
	const value = options[(options.indexOf(state.columns) + step + options.length) % options.length];
	const next = $(`#columns-options [data-columns-option="${value}"]`);
	next.click();
	next.focus();
});

async function setWrap(on) {
	state.wrap = on;
	applyBlocks();
	renderBlockOptions();
	scheduleLayout();
	await db.setSetting("wrap", on);
}

toggleWrap.addEventListener("click", () => setWrap(!state.wrap));
document.addEventListener("keydown", (e) => {
	// e.code, so it's the Z key on any layout (Alt+Z types "Ω" on a Mac).
	if (!e.altKey || e.ctrlKey || e.metaKey || e.code !== "KeyZ") return;
	e.preventDefault();
	setWrap(!state.wrap);
	toast(state.wrap ? "Tables and code wrap" : "Tables and code scroll sideways");
});

async function setTextSize(value) {
	state.textSize = value;
	await db.setSetting("textSize", value);
	applyTextSize();
	renderTextSizeOptions();
}

function renderTextSizeOptions() {
	$$("#text-size-options [data-text-size-option]").forEach((el) => {
		el.setAttribute("aria-checked", String(el.dataset.textSizeOption === state.textSize));
	});
}

// ---------------------------------------------------------------------------
// Sync to Drive on every save (when online); queue when offline
// ---------------------------------------------------------------------------

// Each sync pulls the Drive copy, merges it (latest change per note wins) and
// pushes the result back if Drive is behind. That way two devices saving to
// the same backup never overwrite each other's notes.

let syncTimer = 0;
let dirtyGen = 0; // bumps on every local change, so a sync only clears "pending" for what it uploaded
let syncRun = null;
let syncAgain = false;

/** Queue local changes for Drive. Saves, deletes, date changes and
 *  checkbox ticks sync right away ({ now: true }); a change that lands
 *  mid-sync just makes that sync run once more. */
async function markDirty({ now = false } = {}) {
	dirtyGen++;
	state.pendingBackup = true;
	await db.setSetting("pendingBackup", true);
	clearTimeout(syncTimer);
	syncTimer = setTimeout(sync, now ? 0 : 1200);
}

/** Download and parse the Drive copy: null if there is none yet, "same" if it
 *  hasn't changed since this device last saw it (nothing to download).
 *  `always` downloads it anyway (signing in). */
async function pullRemote({ always = false } = {}) {
	const existing = await drive.findBackup();
	if (!existing) return null;
	if (!always && existing.modifiedTime && existing.modifiedTime === state.remoteSeen) return "same";
	const remote = parseBackup(await drive.downloadBackup(existing.id));
	if (remote) remote.modifiedTime = existing.modifiedTime;
	return remote;
}

/** Drive's copy as of `modifiedTime` is one this device has merged. */
async function seenRemote(modifiedTime) {
	state.remoteSeen = modifiedTime || "";
	await db.setSetting("remoteSeen", state.remoteSeen);
}

/**
 * Attachments back up as one Drive file each (drive.js), not inside the JSON
 * backup: the JSON stays small enough to pull on every sync, and a file goes
 * up or comes down once. Uploads what Drive lacks and removes Drive copies no
 * note uses any more (only once they're a day old, so a file another device
 * uploaded moments before its notes isn't taken for a leftover). Files this
 * device lacks are queued for fetchFiles, which brings them down in the
 * background, so the notes never wait for them.
 */
async function pushFiles() {
	const wanted = att.attachmentIndex(state.notes);
	const remote = await drive.listAttachmentFiles();
	const onDrive = new Map(remote.map((f) => [f.name.slice(drive.FILE_PREFIX.length), f]));
	const here = new Set(await db.fileIds());
	const missing = [];
	for (const [id, meta] of wanted) {
		const r = onDrive.get(id);
		if (here.has(id) && !r) {
			const blob = await att.blobFor(id);
			if (blob) await drive.uploadAttachmentFile(id, blob, meta.type);
		} else if (!here.has(id) && r) missing.push([id, { driveId: r.id, meta }]);
	}
	const DAY = 24 * 60 * 60 * 1000;
	for (const [id, f] of onDrive) {
		if (!wanted.has(id) && Date.now() - Date.parse(f.createdTime) > DAY) await drive.deleteAttachmentFile(f.id).catch(() => {});
	}
	return missing;
}

// ---- Bringing files down ------------------------------------------------------
//
// A device coming back may need hundreds of files. They come down four at a
// time: the newest notes first (attachmentIndex follows the thread's order),
// and any card that scrolls near the screen jumps the queue. Each card fills
// in place as its file lands. Every file is saved as soon as it's in, so if
// the app closes midway the next sync just asks for what's still missing.

const FILE_WORKERS = 4;
const fileQueue = new Map(); // attachment id -> { driveId, meta }
const fileSoon = new Set(); // ids whose cards are near the screen
let fileWorkers = 0;
let fileRun = { done: 0, total: 0, failed: 0 };

att.onWantSoon((id) => {
	if (fileQueue.has(id)) fileSoon.add(id);
});

function fetchFiles(missing) {
	const fresh = missing.filter(([id]) => !fileQueue.has(id));
	if (!fresh.length) return;
	if (!fileWorkers) fileRun = { done: 0, total: 0, failed: 0 };
	for (const [id, job] of fresh) fileQueue.set(id, job);
	fileRun.total += fresh.length;
	att.expect(fresh.map(([id]) => id));
	while (fileWorkers < FILE_WORKERS && fileWorkers < fileQueue.size) fileWorker();
}

function nextFile() {
	for (const id of fileSoon) {
		fileSoon.delete(id);
		if (fileQueue.has(id)) return id;
	}
	return fileQueue.keys().next().value;
}

async function fileWorker() {
	fileWorkers++;
	try {
		while (fileQueue.size && navigator.onLine && state.driveBackup) {
			const id = nextFile();
			const { driveId, meta } = fileQueue.get(id);
			fileQueue.delete(id);
			let ok = false;
			try {
				const blob = await drive.downloadAttachmentFile(driveId);
				await db.putFile({ id, name: meta.name, type: meta.type, size: meta.size, blob });
				ok = true;
			} catch (e) {
				fileRun.failed++;
				if (isNeedsSignIn(e)) {
					showSignInNeeded();
					for (const left of fileQueue.keys()) att.landed(left, false);
					fileQueue.clear();
				}
			}
			att.landed(id, ok);
			fileRun.done++;
			fileProgress();
		}
	} finally {
		fileWorkers--;
		// Stopped early (offline, backup off): the cards stop saying "Fetching…".
		if (!fileWorkers) {
			if (fileQueue.size && fileRun.total >= 5) toast("The rest of your files will come back when you're online.", 4000);
			for (const left of fileQueue.keys()) att.landed(left, false);
			fileQueue.clear();
			fileSoon.clear();
		}
	}
}

// Only a real restore (a handful of files or more) says how it's going.
function fileProgress() {
	const { done, total, failed } = fileRun;
	if (total < 5) return;
	if (done < total) toast(`Bringing back ${done} of ${total} files…`, 60000);
	else if (failed) toast(`${total - failed} of ${total} files are back. The rest will try again on the next sync.`, 4000);
	else toast("All your notes are home.", 2500);
}

/** Resolves to { ok, changed }. Runs one at a time; a call that arrives
 *  mid-sync waits for it and then runs once more. */
function sync() {
	if (syncRun) {
		syncAgain = true;
		return syncRun;
	}
	syncRun = (async () => {
		let result;
		do {
			syncAgain = false;
			result = await syncOnce();
		} while (syncAgain);
		return result;
	})().finally(() => {
		syncRun = null;
	});
	return syncRun;
}

async function syncOnce() {
	if (!state.driveBackup || !navigator.onLine) {
		renderData();
		return { ok: false, changed: 0 };
	}
	let changed = 0;
	try {
		// This runs unattended and never shows Google's UI: tokens renew
		// quietly through /api/google-token. If that is no longer possible it
		// throws "needs_sign_in" and local changes stay queued until sign-in.
		const remote = await pullRemote();
		let remoteStale = true;
		if (remote === "same") remoteStale = false;
		else if (remote) ({ changed, remoteStale } = await mergeRemote(remote));
		// Notes first: show what came in before any file moves.
		if (changed) renderThread({ keepScroll: true });
		// Files go up before the notes that point at them, so another device
		// never sees a note whose file isn't on Drive for longer than a sync.
		let missing = [];
		try {
			missing = await pushFiles();
		} catch (e) {
			if (isNeedsSignIn(e)) throw e;
			/* the notes still sync; files are tried again next time */
		}
		if (remoteStale || state.pendingBackup) {
			const gen = dirtyGen;
			const saved = await drive.uploadBackup(payload());
			await seenRemote(saved && saved.modifiedTime);
			if (gen === dirtyGen) {
				state.pendingBackup = false;
				await db.setSetting("pendingBackup", false);
			}
		} else if (remote && remote !== "same") await seenRemote(remote.modifiedTime);
		// Files this device lacks come down in the background; the next sync
		// (a save, say) doesn't wait for them.
		fetchFiles(missing);
		renderData();
		return { ok: true, changed };
	} catch (e) {
		// Stay pending; we'll try again when back online, on the next save or pull.
		if (isNeedsSignIn(e)) showSignInNeeded();
		renderData();
		return { ok: false, changed };
	}
}
window.addEventListener("online", sync);

function isNeedsSignIn(e) {
	return !!e && e.message === "needs_sign_in";
}
// Google can no longer renew access quietly (revoked, or signed in with the
// old 1-hour flow): bring back the sign-in button. Only shown in this case.
function showSignInNeeded() {
	if (!state.googleLinked || state.needsSignIn) return;
	state.needsSignIn = true;
	renderProfile();
}
// Coming back to the app (switching tabs, reopening the PWA) picks up changes
// made on other devices.
document.addEventListener("visibilitychange", () => {
	if (document.visibilityState === "visible" && isSignedIn()) sync();
});

// ---- Pull to sync -----------------------------------------------------------
//
// Drag the thread down while it is at the top. Past the threshold, letting go
// syncs with Google Drive; the star spins until it is done.

const pull = { startY: 0, startX: 0, dist: 0, active: false, busy: false };
const PULL_MAX = 110;
const PULL_TRIGGER = 70;
const PULL_HOLD = 56; // where the star rests while syncing

function setPull(px) {
	home.style.setProperty("--pull", px + "px");
	home.style.setProperty("--pull-p", String(Math.min(1, px / PULL_TRIGGER)));
}

function releasePull(to) {
	home.classList.add("home--pull-release");
	setPull(to);
	if (!to) setTimeout(() => home.classList.remove("home--pull-release"), 550);
}

thread.addEventListener(
	"touchstart",
	(e) => {
		if (pull.busy || e.touches.length !== 1 || thread.scrollTop > 0 || editor.classList.contains("editor--open")) return;
		pull.startY = e.touches[0].clientY;
		pull.startX = e.touches[0].clientX;
		pull.dist = 0;
		pull.active = true;
	},
	{ passive: true },
);

thread.addEventListener(
	"touchmove",
	(e) => {
		if (!pull.active) return;
		const dy = e.touches[0].clientY - pull.startY;
		const dx = e.touches[0].clientX - pull.startX;
		if (dy <= 0 || thread.scrollTop > 0 || (pull.dist === 0 && Math.abs(dx) > dy)) {
			if (pull.dist) setPull(0);
			pull.active = pull.dist > 0;
			pull.dist = 0;
			return;
		}
		if (e.cancelable) e.preventDefault(); // keep the page itself from bouncing
		cancelPress();
		home.classList.remove("home--pull-release");
		// Rubber-band: the further you pull, the slower it follows.
		pull.dist = PULL_MAX * (1 - Math.exp(-dy / (PULL_MAX * 1.6)));
		setPull(pull.dist);
	},
	{ passive: false },
);

async function endPull() {
	if (!pull.active) return;
	pull.active = false;
	const fired = pull.dist >= PULL_TRIGGER * 0.92;
	pull.dist = 0;
	if (!fired) {
		releasePull(0);
		return;
	}
	if (!state.driveBackup) {
		releasePull(0);
		toast("Turn on Google Drive backup (Settings > Data) to sync");
		return;
	}
	if (!navigator.onLine) {
		releasePull(0);
		toast("You are offline. Your notes will sync when you are back online.");
		return;
	}
	await refreshFromDrive();
}

/** Syncs with Drive while the pull-to-sync star spins. Used by the pull
 *  gesture and on every fresh app open ({ onOpen: true }), which stays quiet
 *  unless something actually changed or needs the user's attention. */
async function refreshFromDrive({ onOpen = false } = {}) {
	if (pull.busy) return;
	pull.busy = true;
	releasePull(PULL_HOLD);
	home.classList.add("home--syncing");
	const started = Date.now();
	const { ok, changed } = await sync();
	// Let the spin read as a spin even when the sync is instant.
	await new Promise((r) => setTimeout(r, Math.max(0, 600 - (Date.now() - started))));
	home.classList.remove("home--syncing");
	releasePull(0);
	pull.busy = false;
	if (!ok && state.needsSignIn) toast("Sign in with Google again (Profile > Log-in/Sign up) to keep syncing.");
	else if (!ok && !onOpen) toast("Could not reach Google Drive. Check your connection and try again.");
	else if (changed) toast(`Synced ${changed} note${changed === 1 ? "" : "s"}`);
	else if (!onOpen) toast("Up to date");
}
thread.addEventListener("touchend", endPull);
thread.addEventListener("touchcancel", endPull);

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

let searchTimer = 0;
function syncSearchState() {
	searchWrap.classList.toggle("search--filled", !!searchInput.value);
}
searchInput.addEventListener("input", () => {
	syncSearchState();
	clearTimeout(searchTimer);
	searchTimer = setTimeout(() => {
		state.query = searchInput.value;
		searchHistory(state.query);
		renderThread();
	}, 120);
});
searchInput.addEventListener("keydown", (e) => {
	if (e.key === "Enter") searchInput.blur();
});
searchClear.addEventListener("click", () => {
	searchInput.value = "";
	state.query = "";
	searchHistory("");
	syncSearchState();
	renderThread();
	searchInput.blur();
});

// A search is a step in the browser's history, so Back clears it the way it
// leaves a page. The first query adds the step; typing more updates it in
// place, so one Back always returns to the notes as they were. Emptying the
// box (or ×) takes the step back out.
let searchLeaving = false; // our own history.back() is on its way
let searchHref = location.href; // to tell a step within home from a page change
window.addEventListener("hashchange", () => (searchHref = location.href));

function searchHistory(q) {
	if (searchLeaving) return; // popstate picks this query up once the back lands
	const inSearch = !!(history.state && history.state.search);
	if (q.trim() && !inSearch) history.pushState({ search: q }, "");
	else if (q.trim()) history.replaceState({ ...history.state, search: q }, "");
	else if (inSearch) {
		searchLeaving = true;
		history.back();
	}
}

function showSearch(q) {
	clearTimeout(searchTimer);
	searchInput.value = q;
	state.query = q;
	syncSearchState();
	renderThread();
}

window.addEventListener("popstate", () => {
	const samePage = location.href === searchHref;
	searchHref = location.href;
	if (searchLeaving) {
		searchLeaving = false;
		// Typed again while the step was going: give the new query its own.
		if (state.query.trim()) searchHistory(state.query);
		return;
	}
	if (parseHash().path !== "home") return; // the search waits under the open page
	const q = (history.state && history.state.search) || "";
	// Coming home from another page keeps the search, unless this step has its own.
	if (q !== state.query && (samePage || q)) showSearch(q);
});

// ---------------------------------------------------------------------------
// Biometric lock wall
// ---------------------------------------------------------------------------

const lockWall = $("#lock-wall");
const lockUnlock = $("#lock-unlock");
const BIO_UNLOCKED_KEY = "bioUnlocked";

lockUnlock.addEventListener("click", async () => {
	lockUnlock.disabled = true;
	try {
		await bio.verify();
		lockWall.hidden = true;
		sessionStorage.setItem(BIO_UNLOCKED_KEY, "1");
	} catch (_) {
		toast("Authentication failed. Try again.");
	}
	lockUnlock.disabled = false;
});

// ---------------------------------------------------------------------------
// Shared into the app (manifest share_target; sw.js stores what came in)
// ---------------------------------------------------------------------------

let sharedSaving = null;

/** Save what another app shared straight away, as a new note of its own. */
function saveSharedNote() {
	// One at a time: a second call (the page shown again) waits for the first.
	if (!sharedSaving) sharedSaving = saveSharedOnce().finally(() => (sharedSaving = null));
	return sharedSaving;
}

async function saveSharedOnce() {
	const sharedParam = new URLSearchParams(location.search).get("shared");
	if (sharedParam !== null) history.replaceState(null, "", location.pathname + location.hash);
	// Too big for the server to pass on (only when the service worker wasn't there to take it).
	if (sharedParam === "too-big") toast("That was too big to share in. Open the app once, then share it again", 4000);
	const shared = await db.getSetting("sharedDraft", null).catch(() => null);
	if (!shared) return;
	try {
		await saveShared(shared);
	} catch (_) {
		toast("Could not save what was shared");
	}
	// Cleared even when saving failed, so a bad share isn't retried (and
	// merged into the next one) on every open.
	await db.setSetting("sharedDraft", null);
}

async function saveShared(shared) {
	const metas = [];
	for (const f of shared.files || []) {
		const blob = await att.blobFor(f.id).catch(() => null);
		if (!blob) continue;
		const file = new File([blob], f.name || "Shared file", { type: f.type || blob.type || "" });
		// A file the browser can't measure is still kept, as a plain file.
		metas.push(await att.describe(file, f.id).catch(() => ({ id: f.id, name: file.name, type: file.type, size: file.size, kind: "file" })));
	}
	let title = (shared.title || "").trim();
	let text = (shared.text || "").trim();
	// Apps often share "Some headline https://link" as one piece of text. The
	// link alone becomes the note (so a YouTube or Wikipedia link turns into
	// its card) and the words before it its title.
	const split = /^([^\n]{1,200}?)[\s:–—-]*\n*\s*(https?:\/\/\S+)$/.exec(text);
	if (split && !/https?:\/\//.test(split[1])) {
		if (!title) title = split[1].trim().replace(/^["“]|["”]$/g, "");
		text = split[2];
	}
	if (title && title === text) title = "";
	const body = trimMarkdown(text);
	if (metas.length || !isEmptyMarkdown(body)) {
		const now = new Date();
		const note = {
			id: uid(),
			title,
			body: isEmptyMarkdown(body) ? "" : body,
			createdAt: now.toISOString(),
			updatedAt: now.toISOString(),
			dayKey: dayKey(now),
		};
		if (metas.length) note.attachments = metas;
		// The note owns the files before the share lets go of them.
		await db.putNote(note);
		state.notes.unshift(note);
		renderThread();
		markDirty({ now: true });
		resolveArticle(note.id);
		// A locked app says only that it's saved; the full screen waits for no one.
		if (!lockWall.hidden) toast(metas.length ? `Saved ${metas.length} shared file${metas.length === 1 ? "" : "s"}` : "Saved");
		else showKept(note.id);
	}
}

// "Good find!": what was shared is a card already. It closes by itself after
// KEPT_MS (held down, it waits); "+ Add details" opens the card.
const KEPT_MS = 4500;
const kept = $("#kept");
let keptNoteId = null;
// The close runs on its own timer (the bar only shows it), paused while held.
let keptTimer = 0;
let keptLeft = 0;
let keptFrom = 0;

function runKeptTimer() {
	clearTimeout(keptTimer);
	keptFrom = Date.now();
	keptTimer = setTimeout(closeKept, keptLeft);
}

function holdKept(on) {
	if (kept.hidden) return;
	kept.classList.toggle("is-held", on);
	if (on) {
		clearTimeout(keptTimer);
		keptLeft = Math.max(0, keptLeft - (Date.now() - keptFrom));
	} else runKeptTimer();
}

function showKept(id) {
	keptNoteId = id;
	keptLeft = KEPT_MS;
	runKeptTimer();
	kept.style.setProperty("--kept-time", `${KEPT_MS}ms`);
	kept.classList.remove("is-closing", "is-held");
	// Restart the drawing and the timer when one share follows another.
	kept.hidden = true;
	void kept.offsetWidth;
	kept.hidden = false;
	$("#kept-details").focus({ preventScroll: true });
}

function closeKept() {
	clearTimeout(keptTimer);
	if (kept.hidden || kept.classList.contains("is-closing")) return;
	kept.classList.add("is-closing");
	setTimeout(() => {
		kept.hidden = true;
		kept.classList.remove("is-closing", "is-held");
	}, 400);
}

kept.addEventListener("pointerdown", () => holdKept(true));
kept.addEventListener("pointerup", () => holdKept(false));
kept.addEventListener("pointercancel", () => holdKept(false));
kept.addEventListener("click", (e) => {
	if (e.target.closest("#kept-details")) return;
	closeKept();
});
kept.addEventListener("keydown", (e) => {
	if (e.key === "Escape") closeKept();
});
$("#kept-details").addEventListener("click", () => {
	const id = keptNoteId;
	closeKept();
	if (id) go(`note/${id}`);
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function boot() {
	await loadState();
	// Links saved from now on may use Firecrawl; older ones never do.
	await firecrawlSince();
	// Linked before, but no refresh token on this device (e.g. signed in with
	// the old 1-hour flow): getAccessToken() would throw needs_sign_in.
	state.needsSignIn = state.googleLinked && !hasRefreshToken();
	restoreDraft(); // a draft parked before the trip to Google's sign-in
	setAvatar();
	refreshCollapsedHint();
	renderProfile();
	renderThread();
	render();
	saveSharedNote();
	resolvePendingArticles();
	rem.startClock();
	// Coming back from Google's sign-in syncs as part of connecting; any
	// other fresh open refreshes from Drive (with the pull-to-sync spinner)
	// to pick up what was saved on other devices.
	resumeGoogleSignIn().then((wasSignIn) => {
		if (wasSignIn) return;
		if (state.driveBackup && navigator.onLine) refreshFromDrive({ onOpen: true });
		else sync();
	});
	registerSW({ immediate: true });
	const alreadyUnlocked = sessionStorage.getItem(BIO_UNLOCKED_KEY) === "1";
	if (state.biometricEnabled && state.bioSupported && !alreadyUnlocked) lockWall.hidden = false;
}

boot();
// A page restored from the back/forward cache skips boot; pick up a share there too.
window.addEventListener("pageshow", (e) => {
	if (e.persisted) saveSharedNote();
});
