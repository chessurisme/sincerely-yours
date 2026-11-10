// Book and film cards, from free public sources (no keys, fine for an app
// that may be paid for someday):
//   - Books: Open Library (openlibrary.org) by ISBN or id; Google Books
//     (keyless) when Open Library doesn't know it; the page's own JSON-LD
//     (Goodreads) for the ISBN and as a last resort.
//   - Films: Wikidata by IMDb id (title, year, directors, cast, genres,
//     runtime), the English Wikipedia article for the plot; the poster in
//     full size from the film's page (IMDb, Letterboxd, TMDB) or Wikimedia
//     Commons, Wikipedia's small one only when there's nothing better.
import { ArticleError, fetchPage, getJSON } from "./page.js";
import { imdbIdIn, isbnOf, jsonLd, ldOf } from "./structured.js";

// ---- Which links -----------------------------------------------------------------

const BOOK_RES = [
	[/^https?:\/\/(?:www\.)?openlibrary\.org\/(works|books)\/(OL\d+[WM])/i, (m) => ({ olKey: `/${m[1].toLowerCase()}/${m[2]}` })],
	[/^https?:\/\/(?:www\.)?openlibrary\.org\/isbn\/([\dX-]{10,17})/i, (m) => ({ isbn: m[1].replace(/-/g, "") })],
	[/^https?:\/\/(?:www\.)?goodreads\.com\/(?:\w+\/)?book\/show\/\d+/i, () => ({ page: true })],
	[/^https?:\/\/books\.google\.[a-z.]+\/books\?(?:[^#]*&)?id=([\w-]+)/i, (m) => ({ googleId: m[1] })],
	[/^https?:\/\/(?:www\.)?google\.[a-z.]+\/books\/edition\/[^/]*\/([\w-]+)/i, (m) => ({ googleId: m[1] })],
	// Amazon's book pages use the ISBN-10 as the product id.
	[/^https?:\/\/(?:www\.)?amazon\.[a-z.]+\/(?:[^/]+\/)?(?:dp|gp\/product)\/(\d{9}[\dX])(?=[/?#]|$)/i, (m) => ({ isbn: m[1] })],
	[/^https?:\/\/(?:www\.)?(?:isbnsearch\.org\/isbn|isbndb\.com\/book)\/([\dX-]{10,17})/i, (m) => ({ isbn: m[1].replace(/-/g, "") })],
];

/** The book a link is about: { kind: "book", url, isbn?, olKey?, googleId?, page? }, or null. */
export function bookLinkOf(url) {
	for (const [re, f] of BOOK_RES) {
		const m = re.exec(url);
		if (m) return { kind: "book", url, ...f(m) };
	}
	return null;
}

const MOVIE_RES = [
	[/^https?:\/\/(?:www\.|m\.)?imdb\.com\/(?:[a-z]{2}\/)?title\/(tt\d{6,9})/i, (m) => ({ imdbId: m[1] })],
	[/^https?:\/\/(?:www\.)?letterboxd\.com\/film\/[\w-]+/i, () => ({ page: true })],
	[/^https?:\/\/(?:www\.)?themoviedb\.org\/(?:movie|tv)\/\d+/i, () => ({ page: true })],
];

/** The film a link is about: { kind: "movies", url, imdbId?, page? }, or null. */
export function movieLinkOf(url) {
	for (const [re, f] of MOVIE_RES) {
		const m = re.exec(url);
		if (m) return { kind: "movies", url, ...f(m) };
	}
	return null;
}

const host = (url) => new URL(url).hostname.replace(/^www\./, "");
const httpsOnly = (src) => (typeof src === "string" && /^https?:\/\//.test(src) ? src.replace(/^http:/, "https:") : "");

// ---- Books -----------------------------------------------------------------------

const OL = "https://openlibrary.org";

async function olAuthors(refs) {
	const keys = (refs || []).map((r) => (r.author ? r.author.key : r.key)).filter(Boolean).slice(0, 4);
	const names = await Promise.all(keys.map((k) => getJSON(`${OL}${k}.json`, "Open Library").then((a) => a.name || a.personal_name || "").catch(() => "")));
	return names.filter(Boolean);
}

/** A book from Open Library: an edition (by ISBN or key) and its work. Null when Open Library doesn't have it. */
async function fromOpenLibrary({ isbn, olKey }) {
	let edition = null;
	let work = null;
	try {
		if (isbn) edition = await getJSON(`${OL}/isbn/${isbn}.json`, "Open Library");
		else if (olKey && olKey.startsWith("/books/")) edition = await getJSON(`${OL}${olKey}.json`, "Open Library");
		else if (olKey) work = await getJSON(`${OL}${olKey}.json`, "Open Library");
	} catch (e) {
		if (e.permanent) return null;
		throw e;
	}
	if (edition && !work && edition.works && edition.works[0]) work = await getJSON(`${OL}${edition.works[0].key}.json`, "Open Library").catch(() => null);
	const e = edition || {};
	const w = work || {};
	const description = typeof w.description === "string" ? w.description : (w.description && w.description.value) || (typeof e.description === "string" ? e.description : "");
	const cover = (e.covers || w.covers || []).find((c) => c > 0);
	const authors = await olAuthors(e.authors || w.authors);
	return {
		title: [e.title || w.title, e.subtitle].filter(Boolean).join(": "),
		description,
		image: cover ? `https://covers.openlibrary.org/b/id/${cover}-L.jpg` : isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false` : "",
		url: `${OL}${(w.key || e.key || olKey || "").replace(/^\/?/, "/")}`,
		book: {
			authors,
			isbn13: (e.isbn_13 || [])[0] || (isbn && isbn.length === 13 ? isbn : ""),
			isbn10: (e.isbn_10 || [])[0] || (isbn && isbn.length === 10 ? isbn : ""),
			publisher: (e.publishers || [])[0] || "",
			published: e.publish_date || w.first_publish_date || "",
			pages: Number.isInteger(e.number_of_pages) ? e.number_of_pages : null,
			subjects: (w.subjects || []).slice(0, 12),
		},
	};
}

/** A book found on Open Library by its title (and author), as fromOpenLibrary() gives it; null when there's no match. */
async function searchOpenLibrary(title, author) {
	const q = new URLSearchParams({ title: title.replace(/\s*\(.*\)\s*$/, ""), limit: "1", fields: "key,cover_i,isbn" });
	if (author) q.set("author", author);
	const data = await getJSON(`${OL}/search.json?${q}`, "Open Library").catch(() => null);
	const doc = data && data.docs && data.docs[0];
	if (!doc || !doc.key) return null;
	const book = await fromOpenLibrary({ olKey: doc.key }).catch(() => null);
	if (book && !book.image && doc.cover_i) book.image = `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`;
	// A work has many editions; any ISBN of it is better than none.
	const isbns = (doc.isbn || []).map(String);
	if (book) {
		book.book.isbn13 ||= isbns.find((i) => /^97[89]\d{10}$/.test(i)) || "";
		book.book.isbn10 ||= isbns.find((i) => /^\d{9}[\dX]$/.test(i)) || "";
	}
	return book;
}

/** A book from Google Books (no key needed for a few lookups). Null when it isn't there. */
async function fromGoogleBooks({ isbn, googleId }) {
	const url = googleId ? `https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(googleId)}` : `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`;
	const data = await getJSON(url, "Google Books").catch((e) => (e.permanent ? null : Promise.reject(e)));
	const v = data && (data.volumeInfo ? data : (data.items || [])[0]);
	if (!v || !v.volumeInfo) return null;
	const i = v.volumeInfo;
	const ids = Object.fromEntries((i.industryIdentifiers || []).map((x) => [x.type, x.identifier]));
	const thumb = i.imageLinks && (i.imageLinks.large || i.imageLinks.medium || i.imageLinks.thumbnail);
	return {
		title: [i.title, i.subtitle].filter(Boolean).join(": "),
		description: (i.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
		image: httpsOnly(thumb).replace(/&edge=curl/, "").replace(/zoom=\d/, "zoom=0"),
		url: i.canonicalVolumeLink || i.infoLink || "",
		book: {
			authors: i.authors || [],
			isbn13: ids.ISBN_13 || "",
			isbn10: ids.ISBN_10 || "",
			publisher: i.publisher || "",
			published: i.publishedDate || "",
			pages: Number.isInteger(i.pageCount) ? i.pageCount : null,
			subjects: (i.categories || []).slice(0, 12),
		},
	};
}

/**
 * A book card: Open Library first, then Google Books, then the page's own
 * details. Its text is the book's description. Throws ArticleError.
 */
export async function fetchBook(link) {
	let { isbn, olKey, googleId } = link;
	let page = null;
	// Goodreads names the book in its links ("/book/show/43145.Ella_Minnow_Pea"):
	// enough to find it when the page turns the server away.
	const slug = (/\/book\/show\/\d+[.-]([^/?#]+)/.exec(link.url) || [])[1];
	const slugTitle = slug ? decodeURIComponent(slug).replace(/[_-]+/g, " ").trim() : "";
	if (link.page || (!isbn && !olKey && !googleId)) {
		const data = await fetchPage(link.url).catch((e) => (slugTitle ? null : Promise.reject(e)));
		const doc = new DOMParser().parseFromString(data ? data.html : "", "text/html");
		const b = ldOf(jsonLd(doc), "Book");
		isbn = isbnOf(b) || isbn;
		const og = doc.querySelector('meta[property="og:image"]');
		page = b && {
			title: b.name || "",
			description: (doc.querySelector('meta[property="og:description"], meta[name="description"]') || { content: "" }).content,
			image: httpsOnly((og && og.content) || [].concat(b.image || [])[0]),
			url: data ? data.url : link.url,
			book: { authors: [].concat(b.author || []).map((a) => a.name || a).filter((a) => typeof a === "string"), isbn13: isbn.length === 13 ? isbn : "", isbn10: isbn.length === 10 ? isbn : "", publisher: "", published: "", pages: Number(b.numberOfPages) || null, subjects: [] },
		};
	}
	// By ISBN or id; an edition Open Library hasn't got is found by its title
	// and author instead; Google Books when it's busy is simply skipped.
	const found =
		(isbn || olKey ? await fromOpenLibrary({ isbn, olKey }) : null) ||
		(page && page.title ? await searchOpenLibrary(page.title, page.book.authors[0]) : slugTitle ? await searchOpenLibrary(slugTitle) : null) ||
		(isbn || googleId ? await fromGoogleBooks({ isbn, googleId }).catch(() => null) : null);
	// The page's own edition wins for its cover and numbers; the catalogue fills in the rest.
	if (found && page) for (const k of ["isbn13", "isbn10", "pages"]) found.book[k] = page.book[k] || found.book[k];
	const book = found ? { ...found, image: (page && page.image) || found.image || "", description: found.description || (page && page.description) || "" } : page;
	if (!book || !book.title) throw new ArticleError("No book found for that link", true);
	return {
		kind: "book",
		type: "book",
		via: "api",
		source: found && found.url && found.url.includes("openlibrary") ? "Open Library" : found ? "Google Books" : host(link.url),
		license: "",
		title: book.title,
		description: book.book.authors.join(", "),
		url: link.url,
		image: book.image,
		book: book.book,
		tags: book.book.subjects.filter((s) => s.length < 30).slice(0, 4),
		body: book.description ? book.description.replace(/\r/g, "").trim() : null,
	};
}

// ---- Films -----------------------------------------------------------------------

const SPARQL = "https://query.wikidata.org/sparql";

async function wikidata(query) {
	const data = await getJSON(`${SPARQL}?format=json&query=${encodeURIComponent(query)}`, "Wikidata", { headers: { Accept: "application/sparql-results+json" } });
	return (data.results && data.results.bindings) || [];
}

const split = (v) => (v && v.value ? v.value.split("|").filter(Boolean) : []);

/** A film's facts from Wikidata by its IMDb id; null when Wikidata hasn't got it. */
async function filmFacts(imdbId) {
	const [row] = await wikidata(`SELECT ?item ?itemLabel (MIN(?date) AS ?released) (SAMPLE(?minutes) AS ?runtime) (SAMPLE(?article) AS ?wiki) (SAMPLE(?posterFile) AS ?poster)
  (GROUP_CONCAT(DISTINCT ?dirLabel; separator="|") AS ?dirs) (GROUP_CONCAT(DISTINCT ?genreLabel; separator="|") AS ?genres) WHERE {
  ?item wdt:P345 "${imdbId}".
  OPTIONAL { ?item wdt:P577 ?date. }
  OPTIONAL { ?item wdt:P2047 ?minutes. }
  OPTIONAL { ?item wdt:P57 ?dir. ?dir rdfs:label ?dirLabel. FILTER(LANG(?dirLabel) = "en") }
  OPTIONAL { ?item wdt:P136 ?genre. ?genre rdfs:label ?genreLabel. FILTER(LANG(?genreLabel) = "en") }
  OPTIONAL { ?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>. }
  OPTIONAL { ?item wdt:P3383 ?posterFile. }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
} GROUP BY ?item ?itemLabel LIMIT 1`);
	if (!row || !row.item) return null;
	// Wikidata keeps the cast unordered; the best known (most Wikipedias) come first.
	const cast = await wikidata(`SELECT ?actorLabel ?links WHERE {
  ?item wdt:P345 "${imdbId}"; wdt:P161 ?actor.
  ?actor wikibase:sitelinks ?links.
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
} ORDER BY DESC(?links) LIMIT 8`).catch(() => []);
	const released = row.released ? row.released.value : "";
	return {
		title: row.itemLabel ? row.itemLabel.value : "",
		wikidataId: row.item.value.split("/").pop(),
		year: released ? new Date(released).getUTCFullYear() : null,
		released,
		runtime: row.runtime ? Math.round(Number(row.runtime.value)) || null : null,
		directors: split(row.dirs),
		// Wikidata names genres as "comedy film", "drama film".
		genres: split(row.genres).map((g) => g.replace(/\s+film$/i, "")).slice(0, 6),
		cast: cast.map((c) => c.actorLabel && c.actorLabel.value).filter((n) => n && !/^Q\d+$/.test(n)),
		wiki: row.wiki ? decodeURIComponent(row.wiki.value.split("/wiki/")[1] || "").replace(/_/g, " ") : "",
		// A poster on Wikimedia Commons (free to use, so kept in full size): asked for 1000 px wide.
		poster: row.poster ? `${httpsOnly(row.poster.value)}?width=1000` : "",
	};
}

/**
 * The film's English Wikipedia article: its lead (the plot in short) and its
 * picture (usually the poster). A film poster there is non-free, so it's kept
 * small (about 250 px wide): only a last resort for the card.
 */
async function filmArticle(title) {
	if (!title) return {};
	const api = `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&redirects=1&prop=extracts|pageimages&exintro=1&explaintext=1&piprop=thumbnail&pithumbsize=600&pilicense=any&titles=${encodeURIComponent(title)}`;
	const data = await getJSON(api, "Wikipedia").catch(() => null);
	const page = data && data.query && data.query.pages && data.query.pages[0];
	return page ? { extract: page.extract || "", poster: (page.thumbnail && page.thumbnail.source) || "" } : {};
}

/**
 * A poster link asked for in a big size. Letterboxd's are cut to 230 × 345
 * in the link, TMDB's to a width, Amazon's (IMDb) to a box; each can be asked
 * for bigger the same way.
 */
function bigPoster(src) {
	return httpsOnly(src)
		.replace(/(\/film-poster\/.*)-0-\d+-0-\d+-crop\./, "$1-0-1000-0-1500-crop.")
		.replace(/(image\.tmdb\.org|media\.themoviedb\.org)\/t\/p\/[\w]+\//, "$1/t/p/w780/")
		.replace(/(m\.media-amazon\.com\/images\/M\/[^.]+)\._V1_[^.]*\./, "$1._V1_SX1000_.");
}

/** The poster on a film's IMDb page, in full size; "" when the page can't be read (IMDb often turns servers away). */
async function imdbPoster(imdbId) {
	try {
		const data = await fetchPage(`https://www.imdb.com/title/${imdbId}/`);
		const doc = new DOMParser().parseFromString(data.html, "text/html");
		const ld = ldOf(jsonLd(doc), "Movie") || ldOf(jsonLd(doc), "TVSeries");
		return bigPoster((ld && [].concat(ld.image || [])[0]) || (doc.querySelector('meta[property="og:image"]') || {}).content);
	} catch (_) {
		return "";
	}
}

/**
 * A film card: Wikidata's facts by IMDb id (found in the link, or on the
 * Letterboxd / TMDB page), Wikipedia's poster and plot, and the page's own
 * JSON-LD where there is one. Throws ArticleError.
 */
export async function fetchMovie(link) {
	let imdbId = link.imdbId || "";
	let ld = null;
	let ogImage = "";
	if (link.page) {
		const data = await fetchPage(link.url);
		imdbId ||= imdbIdIn(data.html);
		const doc = new DOMParser().parseFromString(data.html, "text/html");
		ld = ldOf(jsonLd(doc), "Movie") || ldOf(jsonLd(doc), "TVSeries");
		ogImage = httpsOnly((doc.querySelector('meta[property="og:image"]') || {}).content);
	}
	const facts = imdbId ? await filmFacts(imdbId) : null;
	if (!facts && !ld) throw new ArticleError("No film found for that link", true);
	const [article, imdbImage] = await Promise.all([filmArticle(facts && facts.wiki), !link.page && imdbId ? imdbPoster(imdbId) : ""]);
	const ldNames = (v) => [].concat(v || []).map((p) => p && (p.name || p)).filter((p) => typeof p === "string");
	const movie = {
		year: (facts && facts.year) || (ld && Number(String(ld.dateCreated || ld.datePublished || "").slice(0, 4))) || null,
		directors: (facts && facts.directors.length ? facts.directors : ldNames(ld && ld.director)).slice(0, 4),
		cast: (facts && facts.cast.length ? facts.cast : ldNames(ld && ld.actors)).slice(0, 8),
		genres: facts && facts.genres.length ? facts.genres : ldNames(ld && ld.genre),
		runtime: (facts && facts.runtime) || null,
		imdbId,
		wikidataId: (facts && facts.wikidataId) || "",
	};
	// A series (the page says so): its own kind of card, with how long it ran.
	const series = !!ld && [].concat(ld["@type"] || []).includes("TVSeries");
	if (series) {
		const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
		movie.seasons = n(ld.numberOfSeasons) || (Array.isArray(ld.containsSeason) ? ld.containsSeason.length : null);
		movie.episodes = n(ld.numberOfEpisodes);
		movie.endYear = Number(String(ld.endDate || "").slice(0, 4)) || null;
	}
	// The biggest poster wins: the page's own (its JSON-LD image is the poster;
	// Letterboxd's og:image is often a still), IMDb's, Commons', then Wikipedia's small one.
	const isTmdb = /themoviedb\.org/.test(link.url);
	const poster = bigPoster(ld && [].concat(ld.image || [])[0]) || (isTmdb ? bigPoster(ogImage) : "") || imdbImage || (facts && facts.poster) || article.poster || ogImage;
	const plot = article.extract || (ld && ld.description) || "";
	return {
		kind: "movies",
		// Kept as a film (kind) so older versions of the app still show it; newer ones read its type.
		type: series ? "tv" : "movies",
		via: "api",
		source: link.page ? host(link.url) : "Wikidata",
		license: article.extract ? "CC BY-SA 4.0" : "",
		title: (facts && facts.title) || (ld && ld.name) || (series ? "Series" : "Film"),
		description: [movie.year, movie.directors[0] && `Directed by ${movie.directors[0]}`].filter(Boolean).join(" · "),
		url: link.url,
		image: poster,
		movie,
		tags: movie.genres.map((g) => g.toLowerCase()).slice(0, 4),
		body: plot ? plot.trim() : null,
	};
}
