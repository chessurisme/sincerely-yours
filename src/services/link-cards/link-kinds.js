// Which links are which: the address checks for files and media, books and
// films, Medium stories, music and Substack Notes. They are small and needed
// as soon as a link is typed (services/link-cards/links.js), so they live
// apart from the readers, which load the first time a link is read.

const IMAGE_EXT = /\.(?:jpe?g|png|gif|webp|avif)(?:[?#]|$)/i;
const PDF_EXT = /\.pdf(?:[?#]|$)/i;
const VIDEO_EXT = /\.(?:mp4|webm|m4v|mov)(?:[?#]|$)/i;
const COMMONS_RE = /^https?:\/\/(?:commons\.wikimedia\.org|[a-z-]+\.(?:m\.)?wikipedia\.org)\/wiki\/(File:[^?#]+)/i;
const VIDEO_RES = [
	["Vimeo", /^https?:\/\/(?:www\.|player\.)?vimeo\.com\/(?:video\/)?(\d+)/i],
	["Dailymotion", /^https?:\/\/(?:www\.)?(?:dailymotion\.com\/video|dai\.ly)\/([a-z0-9]+)/i],
	["TikTok", /^https?:\/\/(?:www\.|m\.)?tiktok\.com\/@[\w.-]+\/video\/(\d+)/i],
];
// A TED talk by its own page (with /transcript or a language after it), its
// player's address, or the short link TED's Share button gives.
const TED_RE = /^https?:\/\/(?:(?:www\.|m\.|embed\.)?ted\.com\/talks\/(?:lang\/([a-z-]+)\/)?([\w-]+)|go\.ted\.com\/[\w-]+)/i;
const PINTEREST_RE = /^https?:\/\/(?:pin\.it\/[\w]+|(?:[a-z]{2}\.|www\.)?pinterest\.[a-z.]+\/pin\/[\w-]+)/i;
const INSTAGRAM_RE = /^https?:\/\/(?:www\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/[\w-]+/i;

/** The file or media a link points at: { kind: "file" | "video" | "carousel", ... }, or null. */
export function mediaLinkOf(url) {
	const commons = COMMONS_RE.exec(url);
	if (commons) return { kind: "file", as: "commons", file: decodeURIComponent(commons[1]).replace(/_/g, " "), url };
	if (IMAGE_EXT.test(url)) return { kind: "file", as: "image", url };
	if (PDF_EXT.test(url)) return { kind: "file", as: "pdf", url };
	if (VIDEO_EXT.test(url)) return { kind: "video", provider: "file", url };
	for (const [name, re] of VIDEO_RES) {
		const m = re.exec(url);
		if (m) return { kind: "video", provider: name, id: m[1], url };
	}
	const ted = TED_RE.exec(url);
	if (ted) {
		const lang = ted[1] || (/[?&]language=([a-z-]+)/i.exec(url) || [])[1] || "";
		return { kind: "video", provider: "TED", id: (ted[2] || "").toLowerCase(), lang: lang.toLowerCase(), url }; // no id: a short link
	}
	if (PINTEREST_RE.test(url)) return { kind: "carousel", provider: "Pinterest", url };
	if (INSTAGRAM_RE.test(url)) return { kind: "carousel", provider: "Instagram", url };
	return null;
}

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

/**
 * A Medium story a link points at: { id, feed, url }, or null. Medium turns
 * away every request that isn't a browser it has checked, so stories are read
 * from Medium's own RSS feed for the writer or publication instead. Feeds
 * hold the latest stories in full; an older one isn't in it.
 */
export function mediumStory(url) {
	let u;
	try {
		u = new URL(url);
	} catch (_) {
		return null;
	}
	const host = u.hostname.replace(/^www\./, "").toLowerCase();
	const parts = u.pathname.split("/").filter(Boolean);
	const id = (/(?:^|-)([0-9a-f]{10,16})$/.exec(parts[parts.length - 1] || "") || [])[1];
	if (!id) return null;
	const clean = `${u.origin}${u.pathname}`;
	// medium.com/@writer/story-id, medium.com/publication/story-id, medium.com/p/id (no feed to read)
	if (host === "medium.com") return parts.length >= 2 ? { id, feed: parts[0] === "p" ? "" : `https://medium.com/feed/${parts[0]}`, url: clean } : null;
	// writer.medium.com/story-id
	if (/^[a-z0-9-]+\.medium\.com$/.test(host)) return { id, feed: `https://${host}/feed`, url: clean };
	return null;
}

/**
 * A link that may be a Medium story on a publication's own address (uxdesign.cc):
 * the same ID ends its path. Asked only once the site turned the server away.
 */
export function mediumElsewhere(url) {
	let u;
	try {
		u = new URL(url);
	} catch (_) {
		return null;
	}
	const id = (/-([0-9a-f]{10,12})\/?$/.exec(u.pathname) || [])[1];
	return id ? { id, feed: `${u.origin}/feed`, url: `${u.origin}${u.pathname}` } : null;
}

const TYPE_OF = { track: "music", song: "music", album: "album", playlist: "playlist" };

/** The song, album or playlist a link is: { kind: "music", service, what, id, url }, or null. */
export function musicLinkOf(url) {
	let m = /^https?:\/\/open\.spotify\.com\/(?:intl-[a-z]+\/)?(track|album|playlist)\/([A-Za-z0-9]+)/i.exec(url);
	if (m) return { kind: "music", service: "Spotify", what: TYPE_OF[m[1].toLowerCase()], id: m[2], url };
	m = /^https?:\/\/(?:geo\.)?music\.apple\.com\/([a-z]{2})\/(album|playlist|song)\/[^/]*\/((?:pl\.)?[\w.-]+)(?:\?(?:[^#]*&)?i=(\d+))?/i.exec(url);
	if (m) return { kind: "music", service: "Apple Music", what: m[4] ? "music" : TYPE_OF[m[2].toLowerCase()], id: m[4] || m[3], country: m[1], url };
	m = /^https?:\/\/(?:www\.)?deezer\.com\/(?:[a-z]{2}\/)?(track|album|playlist)\/(\d+)/i.exec(url);
	if (m) return { kind: "music", service: "Deezer", what: TYPE_OF[m[1].toLowerCase()], id: m[2], url };
	m = /^https?:\/\/(?:www\.|m\.)?soundcloud\.com\/[\w-]+\/(sets\/)?[\w-]+/i.exec(url);
	if (m) return { kind: "music", service: "SoundCloud", what: m[1] ? "playlist" : "music", url };
	m = /^https?:\/\/[\w-]+\.bandcamp\.com\/(album|track)\/[\w-]+/i.exec(url);
	if (m) return { kind: "music", service: "Bandcamp", what: m[1] === "album" ? "album" : "music", url };
	m = /^https?:\/\/music\.youtube\.com\/watch\?(?:[^#]*&)?v=([\w-]{11})/i.exec(url);
	if (m) return { kind: "music", service: "YouTube Music", what: "music", id: m[1], url };
	// The app's Share button gives "youtube.com/playlist?list=…" with no "www.".
	m = /^https?:\/\/(?:(music|www|m)\.)?youtube\.com\/(?:playlist\?(?:[^#]*&)?list=([\w-]+)|browse\/(MPREb_[\w-]+))/i.exec(url);
	if (m) {
		const album = !!m[3] || /^OLAK5uy_/.test(m[2] || "");
		return { kind: "music", service: (m[1] || "").toLowerCase() === "music" ? "YouTube Music" : "YouTube", what: album ? "album" : "playlist", id: m[2] || m[3], url };
	}
	return null;
}

// substack.com/@name/note/c-123 and substack.com/note/c-123 (on www. or open.).
const NOTE_RE = /^https?:\/\/(?:(?:www|open)\.)?substack\.com\/(?:@([\w.-]+)\/)?note\/c-(\d+)(?=[/?#]|$)/i;

/** The Substack Note a URL is, as a card link, or null. */
export function substackNoteLinkOf(url) {
	const m = NOTE_RE.exec(url);
	return m ? { kind: "substack-note", handle: m[1] || "", id: m[2], url } : null;
}
