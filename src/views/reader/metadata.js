// The metadata at the end of a card, and the facts under a link card's title.
import { report } from "../../models/problems.js";
import { cardType, FACT_TYPES } from "../../models/note.js";
import { eventCountdown, kindFacts as factsOfKind, listingPrice } from "../../services/link-cards/structured-kinds.js";
import * as attView from "../attachments.js";
import { noteLabel, shortId } from "../../models/note-links.js";
import { SOCIAL_TYPES } from "../../models/social.js";
import { state } from "../../models/state.js";
import { isPrivate } from "../../models/private-cards.js";
import { currentReaderNote } from "../../models/reader-session.js";
import { cardCount, cardStrings, cardText, clock, fullDate, originalPriceLabel, plural, priceLabel, readingTime } from "../../utils/format.js";
import { toast } from "../components/sheet.js";

/** "1 file · 46.1 MB", or "3 files · 2.4 MB". */
function filesLabel(list) {
	const bytes = list.reduce((sum, a) => sum + (a.size || 0), 0);
	return [`${list.length} file${list.length === 1 ? "" : "s"}`, attView.sizeLabel(bytes)].filter(Boolean).join(" · ");
}

/** How long music or a video plays: "3:45", or "1 hr 12 min"; "" when it isn't known. */
function playTime(seconds) {
	const s = Math.round(seconds || 0);
	return s >= 3600 ? `${Math.floor(s / 3600)} hr ${Math.floor((s % 3600) / 60)} min` : clock(s);
}

// Cards to look at or listen to, not read: how many words they have says nothing.
const WATCHED = ["video", "ted"];
const LOOKED_AT = ["image", "gallery", "carousel", ...WATCHED];
const HEARD = ["music", "album", "playlist", "audio"];

// Lengths a kept video told once it was open here: { note id: seconds }. Not saved: only looking isn't an edit.
const heard = new Map();
export const hearLength = (id, seconds) => heard.set(id, seconds);

/** How many seconds a video card plays, or 0 when it isn't known. */
export function videoSeconds(n) {
	const s = n.article ? n.article.media?.duration : n.attachments?.[0]?.duration;
	return (Number.isFinite(s) && s > 0 ? s : heard.get(n.id)) || 0;
}

/** About this card's Length row, as [[label, value]] or []: words and reading time, or how long a recording or video plays. */
export function lengthRow(n, words) {
	const type = cardType(n);
	// A link's tracks say their length with its other facts (articleMetaRows).
	const plays = type === "audio" ? playTime(n.attachments[0].duration) : WATCHED.includes(type) ? playTime(videoSeconds(n)) : "";
	if (plays) return [["Length", plays]];
	// A card of files and no words says how much it holds, not "0 words".
	if (!words && n.attachments?.length) return [["Files", filesLabel(n.attachments)]];
	if (LOOKED_AT.includes(type) || HEARD.includes(type)) return [];
	return [["Length", words ? `${words.toLocaleString()} word${words === 1 ? "" : "s"} · ${readingTime(words)}` : "No words"]];
}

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
		add("Size", cardCount(md.bytes) ? attView.sizeLabel(md.bytes) : "");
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
	if ((a.type === "video" || a.type === "ted") && md && a.kind !== "youtube") {
		add(a.type === "ted" ? "Speaker" : "Channel", cardText(md.author));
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
		add("Length", playTime(total));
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
		} catch (e) {
			report("A card's ID could not be copied", e, { level: "warn", part: "Copy" });
			toast("Could not copy on this browser");
		}
	});
	return b;
}

/** The note a card was made from, as a link that opens it. */
/** Cards as a row of links in About this card: Linked From, Note on. Private ones say only "Private card". */
export function cardLinks(notes) {
	const wrap = document.createElement("span");
	wrap.className = "reader__links";
	for (const n of notes) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "reader__from";
		const hidden = isPrivate(n) && !isPrivate(currentReaderNote());
		b.textContent = hidden ? "Private card" : noteLabel(n);
		if (!hidden) b.dataset.openNote = n.id;
		else b.disabled = true;
		wrap.append(b);
	}
	return wrap;
}

/** Index entries as links in About this card. */
export function indexLinks(indexes) {
	const wrap = document.createElement("span");
	wrap.className = "reader__links";
	for (const x of indexes) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "reader__from";
		b.textContent = x.name;
		b.dataset.openIndex = x.id;
		wrap.append(b);
	}
	return wrap;
}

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
