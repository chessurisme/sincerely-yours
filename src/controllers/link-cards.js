// Link cards: a note that is only a link (Wikipedia, YouTube, GitHub or an
// article anywhere else) becomes a card for what's behind it. This fetches
// the card (services/link-cards/) and shows its progress on the thread.
import * as att from "../models/attachments.js";
import { db } from "../models/db.js";
import { articleInFlight } from "../models/link-fetches.js";
import { normalizeArticle } from "../models/note-schema.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { normalizeTags } from "../models/tags.js";
import { fetchCard } from "../services/link-cards/fetch-card.js";
import { cacheCard, cachedCard, mayUseFirecrawl } from "../services/link-cards/firecrawl.js";
import { cardLink, linkSourceName } from "../services/link-cards/links.js";
import { mediumStory } from "../services/link-cards/medium.js";
import { ArticleError } from "../services/link-cards/page.js";
import { maySummarize, summarizeCard, withCodTag } from "../services/link-cards/summarize.js";
import { toast } from "../views/components/sheet.js";
import { threadInner } from "../views/elements.js";
import { fillReader } from "../views/reader/content.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";

function markFetching(id, source) {
	const tile = threadInner.querySelector(`.tile[data-id="${id}"]`);
	if (!tile) return;
	if (source) tile.dataset.fetching = source;
	else delete tile.dataset.fetching;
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

/** `retry`: try a link that failed for good before (linkChecked), say since the app learned to read it. */
export async function resolveArticle(id, { retry = false } = {}) {
	const n = state.notes.find((x) => x.id === id);
	if (!n || n.article || (n.linkChecked && !retry) || articleInFlight.has(id) || state.offline) return;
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
		const read = (firecrawl && (await cachedCard(link.url))) || (await fetchCard(link, { firecrawl, tried }));
		if (read.via === "firecrawl") cacheCard(link.url, read);
		// A new link's card gets Gemini's summary and tags in place of its long description.
		// Gemini also gives it a plain title; a seller's "COD" becomes a tag either way.
		const a = withCodTag(!retry && (await maySummarize(n)) ? await summarizeCard(read) : read, read.title);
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
		retries.delete(id);
		if (session.note && session.note.id === id && session.mode === "read" && session.preview < 0) {
			session.note = updated;
			fillReader(updated);
		}
	} catch (e) {
		// A page that isn't there stays a plain link card for good; being offline
		// or a Wikipedia hiccup leaves it to try again later.
		const cur = state.notes.find((x) => x.id === id);
		if (!e.permanent && cur && cur.body === n.body && !cur.article) retrySoon(id);
		if (e.permanent && cur && cur.body === n.body && !cur.linkChecked) {
			retries.delete(id);
			const updated = { ...cur, linkChecked: true, updatedAt: new Date().toISOString() };
			// A picture's link the app couldn't keep a copy of (the site won't
			// hand it over, or it's too big) still shows as the picture.
			if (/\.(jpe?g|png|gif|webp|avif|bmp)$/i.test(new URL(link.url).pathname)) {
				updated.body = `![](${link.url})`;
				state.notes = state.notes.map((x) => (x.id === id ? updated : x));
				await db.putNote(updated);
				markDirty();
				return;
			}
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
export async function resolvePendingArticles() {
	for (const n of state.notes.filter((x) => !x.article && !x.linkChecked && cardLink(x.body))) {
		await resolveArticle(n.id);
	}
	// Medium links that stayed links before Medium could be read: once per device.
	if (!state.offline && !(await db.getSetting("retriedMediumLinks"))) {
		await db.setSetting("retriedMediumLinks", true);
		const medium = state.notes.filter((x) => !x.article && x.linkChecked && cardLink(x.body) && mediumStory(cardLink(x.body).url));
		for (const n of medium) await resolveArticle(n.id, { retry: true });
	}
}

export function initLinkCards() {
	window.addEventListener("sy-network", () => {
		if (!state.offline) resolvePendingArticles();
	});
}
