import { noted, report } from "../models/problems.js";
import { saveNoteChange } from "../models/note-commands.js";
// Link cards: a note that is only a link (Wikipedia, YouTube, GitHub or an
// article anywhere else) becomes a card for what's behind it. This fetches
// the card (services/link-cards/) and shows its progress on the thread.
import * as attFiles from "../services/attachments.js";
import { withAiCaptions } from "../models/captions.js";
import { db } from "../models/db.js";
import { articleInFlight } from "../models/link-fetches.js";
import { mediumTitle, mendMedium } from "../models/medium-mend.js";
import { normalizeArticle } from "../models/note-schema.js";
import { isPrivate } from "../models/private-cards.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { normalizeTags } from "../models/tags.js";
import { cacheCard, cachedCard, mayUseFirecrawl } from "../services/link-cards/firecrawl.js";
import { cardLink, linkSourceName } from "../services/link-cards/links.js";
import { mediumStory } from "../services/link-cards/link-kinds.js";
import { isTrackJunk } from "../models/music-tracks.js";
import { ArticleError } from "../services/link-cards/page.js";
import { maySummarize, summariesSince, summarizeCard, withCodTag } from "../services/link-cards/summarize.js";
import { toast } from "../views/components/sheet.js";
import { renderThread } from "../views/thread/thread.js";
import { findTile } from "../views/thread/virtual.js";
import { markDirty } from "./sync.js";
import { withVersion } from "../models/versions.js";

/** What the card says while it loads: a step, like "Reading Wikipedia…". */
function markFetching(id, step) {
	if (step) articleInFlight.set(id, step);
	// A card on a card shows in the reader's Cards tab: its row wears the same ring.
	for (const row of document.querySelectorAll(`[data-child-id="${CSS.escape(id)}"]`)) {
		if (step) row.dataset.fetching = step;
		else delete row.dataset.fetching;
	}
	// It may be parked off the page (views/thread/virtual.js).
	const tile = findTile(id);
	if (!tile) return;
	if (step) tile.dataset.fetching = step;
	else delete tile.dataset.fetching;
}

/** Why a link couldn't be read, in a few plain words for the card. */
function failReason(e) {
	const m = String(e.message || "");
	if (/40[34]|410|no such|answered 404/i.test(m)) return "The page wasn't found";
	if (/415|not a web page/i.test(m)) return "It isn't a page the app can read";
	if (/no text|no article/i.test(m)) return "There's no article on this page";
	if (/blocked|403|429/i.test(m)) return "The site wouldn't let the app in";
	return "The page couldn't be read";
}

// A link that failed for a hiccup (no answer, a server timing out) is tried
// again on its own, a little later each time, instead of waiting for the app
// to be opened again or come back online.
const RETRY_AFTER = [8000, 30000, 120000];
const retries = new Map(); // note id → { tries, timer }

function retrySoon(id) {
	const r = retries.get(id) || { tries: 0, timer: 0 };
	if (r.timer || r.tries >= RETRY_AFTER.length) return;
	r.timer = setTimeout(() => {
		r.timer = 0;
		resolveArticle(id);
	}, RETRY_AFTER[r.tries]);
	r.tries++;
	retries.set(id, r);
}

/**
 * `retry`: try a link that failed for good before (linkChecked), say since
 * the app learned to read it. `manual`: the person asked (Try again): it may
 * use Firecrawl if the note has tries left. `refresh`: read a card's link
 * again and replace what it shows (the card's long-press Refresh).
 */
// Why the last Refresh of an album or playlist found no songs, in a few plain words.
let songsWhy = "";

/** Whether a card is an album or playlist with no song list it can show (none, or only PLAY ALL, Shuffle and times). */
function songless(n) {
	const a = n && n.article;
	if (!a || !["album", "playlist"].includes(a.type)) return false;
	const tracks = (a.music && Array.isArray(a.music.tracks) && a.music.tracks) || [];
	return !tracks.some((t) => t && typeof t.title === "string" && !isTrackJunk(t.title));
}

export async function resolveArticle(id, { retry = false, manual = false, refresh = false } = {}) {
	const n = state.notes.find((x) => x.id === id);
	if (!n || (n.article && !refresh) || (n.linkChecked && !retry) || articleInFlight.has(id) || state.offline) return false;
	const link = refresh ? n.article && cardLink(n.article.link || n.article.url) : cardLink(n.body);
	if (!link) return false;
	const sourceName = linkSourceName(link);
	markFetching(id, `Reading ${sourceName}…`);
	try {
		// Firecrawl only for links saved since this device started using it,
		// never for an automatic retry of an old link; a link read before reuses that card.
		// A Refresh the user taps on an album or playlist with no songs may use it again
		// (one credit), past its two tries: only Firecrawl reads YouTube Music's song lists.
		const firecrawl = (refresh && songless(n)) || ((!retry || manual) && (await mayUseFirecrawl(n)));
		const tried = () => {
			const c = state.notes.find((x) => x.id === id);
			if (!c) return;
			const counted = { ...c, firecrawlTries: (c.firecrawlTries || 0) + 1 };
			saveNoteChange(counted, { base: c }).catch(noted("How often a link was tried could not be saved", { part: "Links" }));
		};
		// A video is never read by Firecrawl: a kept copy of one is the webpage it was before the app knew that site.
		const read = (firecrawl && !refresh && link.kind !== "video" && (await cachedCard(link.url))) || (await (await import("../services/link-cards/fetch-card.js")).fetchCard(link, { firecrawl, tried }));
		if (read.via === "firecrawl") cacheCard(link.url, read);
		songsWhy = read.songsWhy || "";
		// A new link's card gets Gemini's summary and tags in place of its long description.
		// Gemini also gives it a plain title; a seller's "COD" becomes a tag either way.
		// A card locked from the AI (its metadata's AI button) never goes, nor a private one unasked.
		const summarize = (!retry || manual) && !n.aiLocked && !isPrivate(n) && (await maySummarize(n));
		if (summarize) markFetching(id, "Writing a summary…");
		const a = withCodTag(summarize ? await summarizeCard(read) : read, read.title);
		const cur = state.notes.find((x) => x.id === id);
		if (!cur || cur.body !== n.body) return false; // edited or deleted while loading
		const now = new Date().toISOString();
		const { linkChecked, linkReason, ...rest } = cur; // it's a card now
		// A refresh keeps the card as it was among its versions.
		if (refresh) rest.versions = withVersion(cur, rest.body);
		let updated = {
			...rest,
			title: refresh ? cur.title : cur.title || a.title,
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
				const meta = await attFiles.describe(file, fileId);
				await db.putFile({ id: meta.id, name: meta.name, type: meta.type, size: meta.size, blob: file });
				attFiles.rememberBlob(meta.id, file);
				metas.push(meta);
			}
			updated.attachments = [...(cur.attachments || []), ...metas];
			// The sentences the summary wrote for them.
			updated = withAiCaptions(updated, a.captions);
		}
		updated = await saveNoteChange(updated, { base: cur });
		markDirty({ now: true });
		retries.delete(id);
		if (session.note && session.note.id === id && session.preview < 0) {
			session.note = updated;
			import("../views/reader/content.js").then((m) => m.fillReader(updated));
		}
		// A new card gets the rest of Send to AI too (the words in its pictures, its feelings…).
		if (summarize) import("./ai-fill.js").then((m) => m.autoFill(id)).catch(noted("The AI could not start on a link card", { part: "AI" }));
		return true;
	} catch (e) {
		// A page that isn't there stays a plain link card for good; being offline
		// or a Wikipedia hiccup leaves it to try again later.
		const cur = state.notes.find((x) => x.id === id);
		report("A link could not be turned into a full card", e, { level: "warn", part: "Links", next: e.permanent ? "Nothing to do. It stays a plain link." : "Nothing to do. The app tries again later." });
		if (!e.permanent && cur && cur.body === n.body && !cur.article) retrySoon(id);
		if (refresh) {
			toast(e.permanent ? `${failReason(e)}, so the card stays as it was` : "Couldn't refresh it just now. Try again later");
			return false;
		}
		if (e.permanent && cur && cur.body === n.body && (!cur.linkChecked || manual)) {
			retries.delete(id);
			let updated = { ...cur, linkChecked: true, linkReason: failReason(e), updatedAt: new Date().toISOString() };
			// A picture's link the app couldn't keep a copy of (the site won't
			// hand it over, or it's too big) still shows as the picture.
			if (/\.(jpe?g|png|gif|webp|avif|bmp)$/i.test(new URL(link.url).pathname)) {
				updated.body = `![](${link.url})`;
				updated = await saveNoteChange(updated, { base: cur });
				markDirty();
				return;
			}
			updated = await saveNoteChange(updated, { base: cur });
			markDirty();
			toast(e.hint || `That ${sourceName} link couldn't be loaded, so it stays a link`);
		} else if (!e.permanent && manual) toast("Couldn't reach the page just now. It will try again soon");
		return false;
	} finally {
		articleInFlight.delete(id);
		renderThread({ keepScroll: true });
		// The reader's Cards tab names it by its new title and kind.
		document.dispatchEvent(new CustomEvent("sy-child-cards"));
	}
}

/** Medium cards saved while their pictures' addresses led nowhere (models/medium-mend.js): put right, once per device. */
async function mendMediumCards() {
	const mended = (n) => ({ ...n, body: mendMedium(n.body), title: mediumTitle(n.title) || n.title, article: { ...n.article, title: mediumTitle(n.article.title) || n.article.title } });
	const broken = (n) => n.article && (mendMedium(n.body) !== n.body || (n.article.source === "Medium" && mediumTitle(n.title) !== (n.title || "")));
	for (const { id } of state.notes.filter(broken)) {
		const cur = state.notes.find((n) => n.id === id);
		if (cur) await saveNoteChange({ ...mended(cur), updatedAt: new Date().toISOString() }, { base: cur });
		markDirty();
	}
	await db.setSetting("mendedMedium", true);
}

/** Fetch every lone link still waiting (synced from elsewhere, or saved offline). */
export async function resolvePendingArticles() {
	// Set as the app opens: first asked while saving a card, it came out later than that card, which was then never sent.
	await summariesSince();
	for (const n of state.notes.filter((x) => !x.article && !x.linkChecked && cardLink(x.body))) {
		await resolveArticle(n.id);
	}
	// Medium links that stayed links before Medium could be read: once per device.
	if (!state.offline && !(await db.getSetting("retriedMediumLinks"))) {
		await db.setSetting("retriedMediumLinks", true);
		const medium = state.notes.filter((x) => !x.article && x.linkChecked && cardLink(x.body) && mediumStory(cardLink(x.body).url));
		for (const n of medium) await resolveArticle(n.id, { retry: true });
	}
	if (!state.offline && !(await db.getSetting("mendedMedium"))) await mendMediumCards().catch(noted("The pictures of some Medium cards could not be put right", { part: "Links" }));
	// Then the new cards the AI hasn't seen yet, once the app has settled.
	if (!state.offline) setTimeout(() => import("./ai-fill.js").then((m) => m.catchUp()).catch(noted("The AI could not catch up on waiting cards", { part: "AI" })), 15000);
}

/** The card's long-press Refresh: read its link again. */
export async function refreshCard(id) {
	if (state.offline) return toast("Refreshing needs a connection");
	toast("Refreshing the card…");
	songsWhy = "";
	if (await resolveArticle(id, { refresh: true })) toast(songsWhy ? `Card refreshed, but no songs: ${songsWhy}` : "Card refreshed");
}

export function initLinkCards() {
	// "Try again" on a link that couldn't be read (views/cards/card.js), and
	// Refresh on an album whose songs couldn't be read (views/reader/music.js).
	document.addEventListener(
		"click",
		(e) => {
			const again = e.target.closest("[data-card-refresh]");
			if (again) return refreshCard(again.dataset.cardRefresh);
			const btn = e.target.closest("[data-link-retry]");
			if (!btn) return;
			e.preventDefault();
			e.stopPropagation();
			if (state.offline) return toast("Trying again needs a connection");
			resolveArticle(btn.dataset.linkRetry, { retry: true, manual: true });
		},
		true,
	);
	window.addEventListener("sy-network", () => {
		if (!state.offline) resolvePendingArticles();
	});
}
