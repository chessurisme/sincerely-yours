import { saveNoteChange } from "../models/note-commands.js";
// Shared into the app (the manifest's share_target; sw.js stores what came
// in): saved as a note of its own once the person says it was them.
import * as attFiles from "../services/attachments.js";
import { db, uid } from "../models/db.js";
import { sameData } from "../models/note-mutation.js";
import { normalizeArticle } from "../models/note-schema.js";
import { bumpNote, findDuplicate } from "../models/duplicates.js";
import { gcFiles } from "../services/file-cleanup.js";
import { socialArticle, socialPostOf } from "../models/social.js";
import { state } from "../models/state.js";
import { cardLink } from "../services/link-cards/links.js";
import { dayKey } from "../utils/dates.js";
import { isEmptyMarkdown, trimMarkdown } from "../utils/markdown.js";
import { isMarkdownFile, markdownFileToNote, MAX_MARKDOWN_BYTES } from "../models/markdown-file.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { lockWall } from "../views/elements.js";
import { renderThread } from "../views/thread/thread.js";
import { markArriving } from "../views/thread/arrivals.js";
import { showKept } from "./kept.js";
import { picturesKey } from "../services/fill-card.js";
import { readPictures } from "../services/link-cards/summarize.js";
import { resolveArticle } from "./link-cards.js";
import { go, parseHash } from "./router.js";
import { markDirty } from "./sync.js";

let sharedSaving = null;
let toTell = null; // [card, result] for the extension, sent once the share is cleared

// What apps put in the title when they have nothing to say ("Take a look! 📌"
// from Pinterest): not a title for the card.
const STOCK_TITLE = /^(?:take a look|check (?:this|it) out|look at this|look what i found|see this|have a look|shared? (?:from|via|with) .{0,40}|sent from .{0,40}|image|photo|picture|screenshot|untitled|img[_-]?\d*)$/i;

/** The title an app shared, or "" when it's only a stock line (emoji and trailing marks aside). */
function realTitle(t) {
	const bare = (t || "")
		.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
		.replace(/[\s!.:…-]+$/u, "")
		.trim();
	return !bare || STOCK_TITLE.test(bare) ? "" : t.trim();
}

/** Save what another app shared straight away, as a new note of its own. */
export function saveSharedNote() {
	// One at a time: a second call (the page shown again) waits for the first.
	if (!sharedSaving) sharedSaving = saveSharedOnce().finally(() => (sharedSaving = null));
	return sharedSaving;
}

async function saveSharedOnce() {
	const sharedParam = new URLSearchParams(location.search).get("shared");
	if (sharedParam !== null) history.replaceState(null, "", location.pathname + location.hash);
	// Too big for the server to pass on (only when the service worker wasn't there to take it).
	if (sharedParam === "too-big") toast("That was too big to share in. Open the app once, then share it again", 4000);
	if (sharedParam === "failed") toast("The share could not be stored. Please free some space and share it again.");
		const shared = await db.getSetting("sharedDraft", null).catch(() => null);
	if (!shared) return;
	toTell = null;
	// Any website can POST a form to /share-target, so nothing is saved until
	// the person says it was them. Left unanswered (the page closed), it's
	// asked again on the next open.
	// The browser extension saves in a hidden tab, so it's asked instead: only
	// the real extension knows the save it's waiting on.
	const answer = (await sentByExtension(shared.card)) ? "save" : await askToSave(shared);
	if (answer === "later") return;
	if (answer === "save") {
		try {
			await saveShared(shared);
			// What came in shows first on Cards (it arrives there as a faux card), not on Home.
			const { path } = parseHash();
			if (!path || path === "home") go("cards", { replace: true });
		} catch (_) {
			toast("Could not save what was shared. It is kept here; reopen the app to try again.");
			sendToExtension(shared.card, { ok: false });
			return;
		}
	} else tellExtension(shared.card, { ok: false, declined: true });
	// Clear only after a durable save or an explicit discard.
	let cleared = false;
	await db.commit({ settings: [["sharedDraft", null, null, undefined, (current) => { cleared = sameData(current, shared); return cleared ? null : current; }]] });
	if (!cleared) toast("Another share arrived. Reopen the app to review what is waiting.");
	// Only now does the extension hear how it went: it closes this tab when
	// it does, and a share left behind would swallow the next one.
	if (toTell) sendToExtension(...toTell);
	toTell = null;
	// A share that bumped a card already saved leaves its copies behind.
	gcFiles().catch(() => {});
}

/** Whether the extension named in `card` says it sent this share (extension/background.js). */
function sentByExtension(card) {
	const ext = card && card.ext;
	if (!/^[a-p]{32}$/.test(ext || "") || !card.key || !(window.chrome && chrome.runtime && chrome.runtime.sendMessage)) return Promise.resolve(false);
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(false), 3000);
		try {
			chrome.runtime.sendMessage(ext, { type: "check", key: String(card.key) }, (r) => {
				void chrome.runtime.lastError;
				clearTimeout(timer);
				resolve(!!(r && r.mine === true));
			});
		} catch (_) {
			clearTimeout(timer);
			resolve(false);
		}
	});
}

/**
 * Asks whether to save what came in through the share door, showing what it
 * is. Resolves "save", "discard", or "later" (the page went away unanswered).
 */
function askToSave(shared) {
	return new Promise((resolve) => {
		const content = document.createElement("div");
		content.className = "share-ask";
		const title = (shared.title || "").trim();
		const text = (shared.text || "").trim();
		const files = (shared.files || []).length;
		const line = (t) => {
			const p = document.createElement("p");
			p.className = "sheet__text";
			p.textContent = t;
			content.appendChild(p);
		};
		if (title) line(title.slice(0, 200));
		if (text) line(text.length > 280 ? `${text.slice(0, 280)}…` : text);
		if (files) line(`${files} file${files === 1 ? "" : "s"}`);
		let done = false;
		const finish = (v) => {
			if (done) return;
			done = true;
			window.removeEventListener("pagehide", away);
			resolve(v);
		};
		const away = () => finish("later");
		window.addEventListener("pagehide", away);
		showSheet({
			title: "Save what was shared?",
			text: "Only save it if you shared it just now.",
			content,
			actions: [
				{ label: "Save", style: "dark", onClick: () => finish("save") },
				{ label: "Don't save", style: "outline", onClick: () => finish("discard") },
			],
			onDismiss: () => finish("later"),
		});
	});
}

/**
 * Files dropped on the app (controllers/drop-upload.js): each saved straight
 * away as a card of its own, as a share would be. Resolves to how many were saved.
 */
export async function saveDroppedFiles(files) {
	let saved = 0;
	for (const file of files) {
		const id = uid();
		try {
			await db.putFile({ id, name: file.name, type: file.type, size: file.size, blob: file });
			await saveShared({ files: [{ id, name: file.name, type: file.type }] }, { announce: files.length === 1 });
			saved++;
		} catch (_) {
			/* the others still go in */
		}
	}
	gcFiles().catch(() => {});
	return saved;
}

async function saveShared(shared, { announce = true } = {}) {
	const metas = [];
	for (const f of shared.files || []) {
		const blob = await attFiles.blobFor(f.id).catch(() => null);
		if (!blob) continue;
		// A picture shared from a website often comes as "application/octet-stream":
		// find what it really is, and keep it as that.
		const file = await attFiles.withRealType(new File([blob], f.name || "Shared file", { type: f.type || blob.type || "" }));
		if (file.type !== (f.type || blob.type || "")) await db.putFile({ id: f.id, name: file.name, type: file.type, size: file.size, blob: file }).catch(() => {});
		// A file the browser can't measure is still kept, as a plain file.
		metas.push(await attFiles.describe(file, f.id).catch(() => ({ id: f.id, name: file.name, type: file.type, size: file.size, kind: "file" })));
	}
	// A post sent by the extension (extension/): a social post's card.
	if (socialPostOf(shared.card)) return saveSocial(shared, metas);
	// From an older copy of the extension, which only knew Instagram.
	if (instagramPost(shared.card) && metas.length) return saveInstagram(shared, metas);
	// A Markdown file is a note: its words become the note, not a file card.
	const notes = await saveMarkdownFiles(metas, { announce });
	if (notes.length) {
		metas.splice(0, metas.length, ...metas.filter((m) => !notes.includes(m.id)));
		// Only the file came in (its app put just its name alongside): done.
		if (!metas.length && (!realTitle(shared.text) || isMarkdownFile({ name: (shared.text || "").trim() }))) {
			tellExtension(shared.card, { ok: true, already: false });
			return;
		}
	}
	let title = realTitle(shared.title);
	let text = (shared.text || "").trim();
	// Pinterest's whole text can be its stock line: nothing to keep.
	if (!realTitle(text) && !/https?:\/\//.test(text)) text = "";
	// Apps often share "Some headline https://link" as one piece of text. The
	// link alone becomes the note (so a YouTube or Wikipedia link turns into
	// its card) and the words before it its title.
	const split = /^([^\n]{1,200}?)[\s:–—-]*\n*\s*(https?:\/\/\S+)$/.exec(text);
	if (split && !/https?:\/\//.test(split[1])) {
		if (!title) title = realTitle(split[1].replace(/^["“]|["”]$/g, ""));
		text = split[2];
	}
	if (title && title === text) title = "";
	const body = trimMarkdown(text);
	if (metas.length || !isEmptyMarkdown(body)) {
		const now = new Date();
		const twin = findDuplicate(state.notes, { title, body: isEmptyMarkdown(body) ? "" : body, attachments: metas });
		if (twin) {
			// Already a card: bump that one to the top, and let go of the copies.
			let bumped = bumpNote(twin, now);
			bumped = await saveNoteChange(bumped, { base: twin });
			renderThread();
			markDirty({ now: true });
			if (!lockWall.hidden || !announce) toast("Already saved, so it moved to the top");
			else showKept(bumped.id);
			// A page the extension sent: it says so on that page.
			tellExtension(shared.card, { ok: true, already: true, noteId: bumped.id });
			return;
		}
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
		await saveNoteChange(note);
		markArriving([note.id]); // it shows first as a faux card (views/thread/arrivals.js)
		renderThread();
		markDirty({ now: true });
		resolveArticle(note.id);
		// A picture shared with no title of its own gets one from what it shows.
		const picture = metas.length === 1 && metas[0].kind === "image" ? metas[0] : null;
		if (!title && picture && isEmptyMarkdown(note.body)) nameSharedPicture(note.id, picture.id);
		// A locked app says only that it's saved; the full screen waits for no one.
		if (!lockWall.hidden) toast(metas.length ? `Saved ${metas.length} shared file${metas.length === 1 ? "" : "s"}` : "Saved");
		else if (announce) showKept(note.id, () => askWhy(note.id));
		tellExtension(shared.card, { ok: true, already: false, noteId: note.id });
	} else tellExtension(shared.card, { ok: false });
}

/**
 * Saves each Markdown file in `metas` as a note of its own (models/markdown-file.js).
 * Resolves to the ids of the files that became notes; the rest stay files.
 */
async function saveMarkdownFiles(metas, { announce }) {
	const done = [];
	for (const m of metas) {
		if (!isMarkdownFile(m)) continue;
		const blob = await attFiles.blobFor(m.id).catch(() => null);
		const text = blob && blob.size <= MAX_MARKDOWN_BYTES ? await blob.text().catch(() => null) : null;
		if (text == null || text.includes("\u0000")) continue; // not really text
		const { title, body } = markdownFileToNote(m.name, text);
		if (!title && isEmptyMarkdown(body)) continue;
		done.push(m.id);
		const now = new Date();
		const twin = findDuplicate(state.notes, { title, body, attachments: [] });
		if (twin) {
			let bumped = bumpNote(twin, now);
			bumped = await saveNoteChange(bumped, { base: twin });
			renderThread();
			markDirty({ now: true });
			toast("Already saved, so it moved to the top");
			continue;
		}
		const note = { id: uid(), title, body: trimMarkdown(body), createdAt: now.toISOString(), updatedAt: now.toISOString(), dayKey: dayKey(now) };
		await saveNoteChange(note);
		markArriving([note.id]); // it shows first as a faux card (views/thread/arrivals.js)
		renderThread();
		markDirty({ now: true });
		if (!lockWall.hidden || !announce) toast(title ? `Saved "${title.slice(0, 60)}" as a note` : "Saved as a note");
		else showKept(note.id);
	}
	return done;
}

/**
 * A social post the extension sent (Instagram, Facebook, Mastodon, Bluesky,
 * X, Threads, LinkedIn, TikTok or Tumblr): a card like a Substack Note's,
 * with its words, its pictures kept in the note, and a video as its
 * thumbnail (models/social.js). The same post sent again moves its card to the top.
 */
/** A new link or post: once "Good find!" closes, the toast asks why it was saved (controllers/save-why.js). */
function askWhy(id) {
	const n = state.notes.find((x) => x.id === id);
	if (n && (n.article || cardLink(n.body || ""))) import("./save-why.js").then((m) => m.offerWhy(id, "Saved")).catch(() => {});
}

async function saveSocial(shared, metas) {
	const post = socialPostOf(shared.card);
	const now = new Date();
	const twin = state.notes.find((n) => (n.article && (n.article.url === post.url || n.article.link === post.url)) || (n.annotation || "").includes(post.url));
	if (twin) {
		let bumped = bumpNote(twin, now);
		bumped = await saveNoteChange(bumped, { base: twin });
		renderThread();
		markDirty({ now: true });
		if (!lockWall.hidden) toast("Already saved, so it moved to the top");
		else showKept(bumped.id);
		tellExtension(shared.card, { ok: true, already: true, noteId: bumped.id });
		return;
	}
	if (!post.text && !metas.some((m) => m.kind === "image")) throw new Error("Nothing to show");
	const at = now.toISOString();
	const a = socialArticle(post, metas, at);
	const note = { id: uid(), title: a.title, body: a.post.text, createdAt: at, updatedAt: at, dayKey: dayKey(now), article: normalizeArticle(a, at) };
	if (!note.article) throw new Error("Not a card");
	// Only the files the card shows are kept (a picture that wouldn't open is left out).
	const used = new Set([...(a.post.images || []).map((x) => x.fileId), a.post.video && a.post.video.fileId].filter(Boolean));
	const kept = metas.filter((m) => used.has(m.id));
	if (kept.length) note.attachments = kept;
	await saveNoteChange(note);
		markArriving([note.id]); // it shows first as a faux card (views/thread/arrivals.js)
	renderThread();
	markDirty({ now: true });
	sendNewCard(note.id);
	if (!lockWall.hidden) toast(`Saved from ${a.source}`);
	else showKept(note.id, () => askWhy(note.id));
	tellExtension(shared.card, { ok: true, already: false, noteId: note.id });
}

/** The Instagram extension's word on what it sent, when it's well formed: { type, url, author, caption }. */
function instagramPost(c) {
	if (!c || c.from !== "instagram" || !["carousel", "video", "image"].includes(c.type)) return null;
	if (!/^https:\/\/www\.instagram\.com\/(?:p|reel)\/[\w-]+\/$/.test(c.url || "")) return null;
	return c;
}

/**
 * An Instagram post the extension sent (extension/): a carousel stays a
 * carousel, a reel is the video kept in the note, a post is a picture card.
 * The same post sent again moves its card to the top.
 */
async function saveInstagram(shared, metas) {
	const post = instagramPost(shared.card);
	const caption = typeof post.caption === "string" ? post.caption.trim().slice(0, 4000) : "";
	const author = typeof post.author === "string" ? post.author.replace(/[^\w.]/g, "").slice(0, 30) : "";
	const title = realTitle(shared.title) || (author ? `@${author} on Instagram` : "Instagram post");
	const now = new Date();
	const twin = state.notes.find((n) => (n.article && n.article.url === post.url) || (n.annotation || "").includes(post.url));
	const pictures = metas.filter((m) => m.kind === "image");
	const media = metas.filter((m) => m.kind === "image" || m.kind === "video");
	const video = metas.find((m) => m.kind === "video");
	// Saving an old poster-only post again can restore its native motion.
	const upgrade = twin && post.type === "carousel" && media.length > 1 && (twin.article?.type !== "carousel" || media.some((m, i) => (m.kind === "video" || m.type === "image/gif") && twin.attachments?.[i]?.type !== m.type));
	if (twin && !upgrade) {
		let bumped = bumpNote(twin, now);
		bumped = await saveNoteChange(bumped, { base: twin });
		renderThread();
		markDirty({ now: true });
		if (!lockWall.hidden) toast("Already saved, so it moved to the top");
		else showKept(bumped.id);
		tellExtension(post, { ok: true, already: true, noteId: bumped.id });
		return;
	}
	const note = twin ? bumpNote(twin, now) : { id: uid(), title, body: "", createdAt: now.toISOString(), updatedAt: now.toISOString(), dayKey: dayKey(now) };
	const card = { source: "Instagram", provider: "Instagram", license: "", title, description: caption, url: post.url, link: post.url, image: "", fetchedAt: now.toISOString() };
	if ((post.type === "video" || (post.type === "carousel" && media.length === 1)) && video) {
		// The video alone, so it's a video card; the caption and link go in the note on it.
		note.attachments = [video];
		note.annotation = [caption, `[See it on Instagram](${post.url})`].filter(Boolean).join("\n\n");
	} else if (post.type === "carousel" && media.length > 1) {
		note.article = normalizeArticle({ ...card, kind: "carousel", type: "carousel", via: "page", slides: media.map((m) => ({ fileId: m.id, src: "", caption: "", ...(m.kind === "video" ? { kind: "video" } : {}) })) }, note.createdAt);
		note.attachments = media;
		note.body = twin?.body || caption;
	} else if (pictures.length) {
		const p = pictures[0];
		note.article = normalizeArticle({ ...card, kind: "image", type: "image", via: "file", media: { fileId: p.id, src: "", mime: p.type, bytes: p.size, width: p.w || 0, height: p.h || 0, exif: {}, credit: author ? `@${author}` : "" } }, note.createdAt);
		note.attachments = [p];
		note.body = caption;
	} else {
		// Nothing that could be shown (a file the browser can't open): kept as files.
		note.attachments = metas;
		note.annotation = `[See it on Instagram](${post.url})`;
	}
	if (!note.article) delete note.article;
	// An upgrade keeps the card's place and notes: its base is the card it replaces.
	await saveNoteChange(note, { base: twin || null });
	if (!twin) {
		markArriving([note.id]); // it shows first as a faux card (views/thread/arrivals.js)
		sendNewCard(note.id);
	}
	renderThread();
	markDirty({ now: true });
	if (!lockWall.hidden) toast(twin ? "Updated Instagram media" : "Saved from Instagram");
	else showKept(note.id);
	tellExtension(post, { ok: true, already: !!twin, noteId: note.id });
}

/** A new shared card is sent to the AI on its own, like a new link card (controllers/ai-fill.js). */
function sendNewCard(id) {
	import("./ai-fill.js").then((m) => m.autoFill(id)).catch(() => {});
}

/**
 * Tells the extension that sent a post how saving went, so it can close the
 * tab it saved in and say so on Instagram. Chrome lets this page reach only
 * an extension that lists the app's address (its externally_connectable).
 */
function tellExtension(card, result) {
	if (card && card.ext) toTell = [card, result];
}

function sendToExtension(card, result) {
	const ext = card && card.ext;
	if (!/^[a-p]{32}$/.test(ext || "") || !(window.chrome && chrome.runtime && chrome.runtime.sendMessage)) return;
	try {
		chrome.runtime.sendMessage(ext, { type: "saved", key: String(card.key || ""), ...result }, () => void chrome.runtime.lastError);
	} catch (_) {}
}

/**
 * Gives a shared picture's card the title Gemini sees in it, unless it got
 * one meanwhile, and the words written in it (handwriting too), for the
 * search: one look at the picture gives both.
 */
async function nameSharedPicture(noteId, fileId) {
	const blob = await attFiles.blobFor(fileId).catch(() => null);
	if (!blob) return;
	const { title, words, status } = await readPictures([blob]);
	const cur = status === "ok" && state.notes.find((n) => n.id === noteId);
	if (!cur || (cur.title && cur.pictureTextFor)) return;
	let updated = { ...cur, updatedAt: new Date().toISOString() };
	if (!cur.title && title) updated.title = title;
	if (!cur.pictureTextFor) {
		updated.pictureTextFor = picturesKey(cur);
		if (words) updated.pictureText = words;
	}
	updated = await saveNoteChange(updated, { base: cur });
	renderThread({ keepScroll: true });
	markDirty();
}
