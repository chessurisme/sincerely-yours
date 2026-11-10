// The metadata at the end of a card, and the facts under a link card's title.
import { FACT_TYPES } from "../../models/note.js";
import { eventCountdown, kindFacts as factsOfKind, listingPrice } from "../../services/link-cards/structured-kinds.js";
import * as att from "../../models/attachments.js";
import { noteLabel, shortId } from "../../models/note-links.js";
import { SOCIAL_TYPES } from "../../models/social.js";
import { state } from "../../models/state.js";
import { cardEmotions } from "../../services/feelings.js";
import { cardAiState, missingParts } from "../../services/fill-card.js";
import { cardCount, cardStrings, cardText, fullDate, originalPriceLabel, plural, priceLabel } from "../../utils/format.js";
import { toast } from "../components/sheet.js";

/** The line of facts under a link card's title: a repository's stars and forks, an article's author. */
/** A card's facts for its reader: its own (by kind), then the ones the AI found in its text. */
export function articleFacts(a) {
	return [...kindFacts(a), ...(Array.isArray(a.facts) ? a.facts : [])];
}

// (Named apart from this file's own kindFacts.)
function kindFacts(a) {
	// An event's day and place, a home's rooms, a job's pay… (services/link-cards/structured-kinds.js).
	if (FACT_TYPES.includes(a.type)) return [a.type === "listing" && a.listing ? listingPrice(a.listing) : "", ...factsOfKind(a), a.type === "event" && a.event ? eventCountdown(a.event) : ""].filter(Boolean);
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
	if ((a.type === "movies" || a.type === "tv") && a.movie) return [a.type === "tv" && cardCount(a.movie.seasons) ? `${cardCount(a.movie.seasons)} season${cardCount(a.movie.seasons) === 1 ? "" : "s"}` : "", cardCount(a.movie.year) ? String(cardCount(a.movie.year)) : "", cardStrings(a.movie.directors).slice(0, 2).join(", "), cardCount(a.movie.runtime) ? `${cardCount(a.movie.runtime)} min` : ""].filter(Boolean);
	if (a.type === "product" && a.product) return [cardText(a.product.brand), priceLabel(a.product), cardText(a.product.availability), ratingLabel(a.product), soldLabel(a.product)].filter(Boolean);
	if (a.type === "recipe" && a.recipe) return [cardText(a.recipe.totalTime) || [cardText(a.recipe.prepTime), cardText(a.recipe.cookTime)].filter(Boolean).join(" + "), cardText(a.recipe.servings) ? `Serves ${cardText(a.recipe.servings)}` : "", a.byline].filter(Boolean);
	if (["reddit", "hn", "stack"].includes(a.type)) return [a.provider, a.byline].filter(Boolean);
	if (a.type === "substack-note" || SOCIAL_TYPES.includes(a.type)) return [a.byline, a.publishedAt && !isNaN(new Date(a.publishedAt)) ? new Date(a.publishedAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : ""].filter(Boolean);
	return [];
}

/** A shop product's stars out of 5 ("4.9 ★"), or "". */
function ratingLabel(p) {
	return Number.isFinite(p.rating) && p.rating > 0 && p.rating <= 5 ? `${p.rating.toFixed(1)} ★` : "";
}

/** How many a shop says it sold ("2,829 sold"), or "". */
function soldLabel(p) {
	return cardCount(p.sold) ? `${cardCount(p.sold).toLocaleString()} sold` : "";
}

/** The metadata rows a link card adds after its source. */
export function articleMetaRows(a) {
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
		if (a.byline) rows.push([a.type === "reddit" || a.type === "substack-note" || SOCIAL_TYPES.includes(a.type) ? "Posted By" : "Author", a.byline]);
		if (a.publication) rows.push(["Publication", a.publication]);
		if (a.publishedAt && !isNaN(new Date(a.publishedAt))) rows.push(["Published", fullDate(a.publishedAt)]);
	}
	rows.push(...typeMetaRows(a));
	if (a.license) rows.push(["License", a.license]);
	return rows;
}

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
	if ((a.type === "movies" || a.type === "tv") && m) {
		add("Seasons", cardCount(m.seasons) ? String(cardCount(m.seasons)) : "");
		add("Episodes", cardCount(m.episodes) ? String(cardCount(m.episodes)) : "");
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
		add("Original Price", originalPriceLabel(p));
		add("Store", cardText(p.store));
		const options = cardStrings(p.options);
		add("Options", options.length ? `${options.join(", ")}${cardCount(p.optionsMore) ? ` and ${cardCount(p.optionsMore)} more` : ""}` : "");
		add("Availability", cardText(p.availability));
		add("Rating", ratingLabel(p));
		add("Reviews", cardCount(p.reviews) ? cardCount(p.reviews).toLocaleString() : "");
		add("Sold", cardCount(p.sold) ? cardCount(p.sold).toLocaleString() : "");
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
	if (SOCIAL_TYPES.includes(a.type) && a.post) {
		const p = a.post;
		add("Posted On", cardText(a.source));
		add("Handle", cardText(p.handle) ? `@${cardText(p.handle)}` : "");
		add("Pictures", Array.isArray(p.images) && p.images.length ? p.images.length.toLocaleString() : "");
		add("Video", p.video ? `Plays on ${cardText(a.source)}` : "");
	}
	if (a.type === "substack-note" && a.post) {
		const p = a.post;
		add("Handle", cardText(p.handle) ? `@${cardText(p.handle)}` : "");
		add("Pictures", Array.isArray(p.images) && p.images.length ? p.images.length.toLocaleString() : "");
		add("Likes", cardCount(p.likes) ? cardCount(p.likes).toLocaleString() : "");
		add("Restacks", cardCount(p.restacks) ? cardCount(p.restacks).toLocaleString() : "");
		add("Replies", cardCount(p.replies) ? cardCount(p.replies).toLocaleString() : "");
	}
	return rows;
}

/** "Wikipedia ↗": the source's name and an icon saying it opens the original. */
export function sourceLinkParts(a) {
	const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	icon.setAttribute("class", "icon source-link__icon");
	icon.setAttribute("aria-hidden", "true");
	const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
	use.setAttribute("href", "#i-external-link");
	icon.append(use);
	return [document.createTextNode(a.source), icon];
}

export function sourceLinkEl(a) {
	const link = document.createElement("a");
	link.className = "source-link";
	link.href = a.url;
	link.setAttribute("aria-label", `Open the original on ${a.source}`);
	link.append(...sourceLinkParts(a));
	return link;
}

/** The card's ID in the metadata; a tap copies it, ready to paste into [[ ]]. */
export function idChip(n) {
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

const AI_LABEL = { send: "Send to AI", sending: "Sending…", sent: "Sent", empty: "Nothing to send", locked: "Locked" };
const PART_NAME = { summary: "summary and tags", title: "a title", words: "the words in its pictures", feelings: "feelings" };
// A tap on Send to AI waits this long first, so a slip of the finger can be undone.
const COUNTDOWN = 5;
// The cards counting down to being sent, by ID: { left, timer }.
const counting = new Map();

const current = (id, fallback) => state.notes.find((x) => x.id === id) || fallback;
const repaintAi = () => window.dispatchEvent(new Event("sy-feelings"));

function stopCountdown(id) {
	const c = counting.get(id);
	if (!c) return false;
	clearInterval(c.timer);
	counting.delete(id);
	return true;
}

/** Shows what the card's AI button can do now: send, counting down, sent, locked. */
function paintAiButton(wrap, n) {
	const [main, caret] = wrap.children;
	const c = counting.get(n.id);
	const now = c ? "counting" : cardAiState(n);
	wrap.dataset.ai = now;
	main.textContent = c ? `Sending in ${c.left}… Cancel` : AI_LABEL[now];
	main.disabled = !(now === "send" || now === "counting");
	main.setAttribute("aria-label", c ? `Sending to the AI in ${c.left} seconds. Tap to cancel` : AI_LABEL[now]);
	const feels = cardEmotions(n);
	main.title =
		now === "sent" ? (feels.length ? `Sent. Its feelings: ${feels.join(", ")}` : "Sent") :
		now === "send" ? `Send to the AI to fill in: ${missingParts(n).map((p) => PART_NAME[p]).join(", ")}` :
		now === "locked" ? "Locked: this card is never sent to the AI" : "";
	// The menu can't change a card while it's on its way.
	caret.disabled = now === "sending";
	const lock = wrap.querySelector("[data-ai-lock]");
	lock.textContent = n.aiLocked ? "Allow sending to AI" : "Never send to AI";
	lock.dataset.aiLock = n.aiLocked ? "off" : "on";
}

function closeAiMenus(except) {
	document.querySelectorAll(".reader__ai-menu:not([hidden])").forEach((m) => {
		if (m === except) return;
		m.hidden = true;
		m.previousElementSibling.setAttribute("aria-expanded", "false");
	});
}
document.addEventListener("click", (e) => {
	if (!e.target.closest(".reader__ai")) closeAiMenus();
});
document.addEventListener("keydown", (e) => {
	if (e.key === "Escape") closeAiMenus();
});

// The sending itself, and saving what comes back, is controllers/reader/extras.js's.
function sendNow(id) {
	window.dispatchEvent(new CustomEvent("sy-ai-send", { detail: { id } }));
}

/**
 * The card's "Send to AI" button, in the metadata: the AI fills in what the
 * card is missing (services/fill-card.js: a summary and tags, a picture's
 * title, its feelings), shown in Sent to AI like every call. A tap counts down from 5 first (a second tap cancels).
 * Off once nothing is missing (new words bring it back). Its ▾ menu locks the card: then it
 * never goes to the AI, from here or anywhere (controllers/reader/extras.js
 * saves the lock on the card, so it syncs).
 */
export function aiButton(n) {
	const wrap = document.createElement("span");
	wrap.className = "reader__ai";
	wrap.dataset.aiNote = n.id;
	const main = document.createElement("button");
	main.type = "button";
	main.className = "reader__ai-main";
	const caret = document.createElement("button");
	caret.type = "button";
	caret.className = "reader__ai-caret";
	caret.setAttribute("aria-label", "More AI choices");
	caret.setAttribute("aria-haspopup", "menu");
	caret.setAttribute("aria-expanded", "false");
	caret.innerHTML = `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" width="14" height="14"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
	const menu = document.createElement("div");
	menu.className = "reader__ai-menu";
	menu.setAttribute("role", "menu");
	menu.hidden = true;
	const lock = document.createElement("button");
	lock.type = "button";
	lock.setAttribute("role", "menuitem");
	lock.dataset.aiLock = "on";
	menu.append(lock);
	wrap.append(main, caret, menu);
	paintAiButton(wrap, n);

	main.addEventListener("click", () => {
		// A second tap while counting down: not sent.
		if (stopCountdown(n.id)) {
			toast("Cancelled. Nothing was sent");
			return repaintAi();
		}
		if (cardAiState(current(n.id, n)) !== "send") return;
		const c = { left: COUNTDOWN, timer: 0 };
		c.timer = setInterval(() => {
			// The card closed (the button is gone): don't send behind the reader's back.
			if (!document.querySelector(`.reader__ai[data-ai-note="${CSS.escape(n.id)}"]`)) {
				stopCountdown(n.id);
				return;
			}
			c.left--;
			if (c.left > 0) return repaintAi();
			stopCountdown(n.id);
			if (!current(n.id, n).aiLocked) sendNow(n.id);
		}, 1000);
		counting.set(n.id, c);
		repaintAi();
	});
	caret.addEventListener("click", () => {
		const open = menu.hidden;
		closeAiMenus(menu);
		menu.hidden = !open;
		caret.setAttribute("aria-expanded", String(open));
		if (open) lock.focus();
	});
	lock.addEventListener("click", () => {
		const locking = lock.dataset.aiLock === "on";
		menu.hidden = true;
		caret.setAttribute("aria-expanded", "false");
		// Locking stops a countdown too: nothing goes.
		if (locking) stopCountdown(n.id);
		window.dispatchEvent(new CustomEvent("sy-ai-lock", { detail: { id: n.id, locked: locking } }));
	});
	return wrap;
}

// A card sent or locked (here or from Settings) repaints its button wherever it shows.
window.addEventListener("sy-feelings", () => {
	document.querySelectorAll(".reader__ai[data-ai-note]").forEach((w) => {
		const n = state.notes.find((x) => x.id === w.dataset.aiNote);
		if (n) paintAiButton(w, n);
	});
});

/**
 * The words the AI read in a card's pictures (handwriting too), in the
 * metadata: folded to a count, opened to read them. They're what the
 * search finds the card by.
 */
export function pictureWordsEl(text) {
	const box = document.createElement("details");
	box.className = "reader__picture-words";
	const head = document.createElement("summary");
	const count = text.split(/\s+/).filter(Boolean).length;
	head.textContent = `${count.toLocaleString()} word${count === 1 ? "" : "s"}`;
	const body = document.createElement("p");
	body.textContent = text;
	box.append(head, body);
	return box;
}

/** The note a card was made from, as a link that opens it. */
export function fromLink(id) {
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
	b.dataset.openNote = origin.id;
	return b;
}
