// Link cards. A note whose whole body is one link to a site the app knows
// becomes a card for what's behind it:
//   - Wikipedia: the article — text, lead image, description (CC BY-SA, credited).
//   - YouTube: the video — title, channel, thumbnail; it plays in the reader.
// Both are asked for straight from the browser (these sites allow it; no
// server of ours in between) and kept in the note, so the card works offline
// and syncs like any other note.
import { fileToDataURL } from "./image-compress.js";

const WIKI_RE = /^https?:\/\/([a-z][a-z0-9-]*)(?:\.m)?\.wikipedia\.org\/(?:wiki\/([^?#\s]+)|w\/index\.php\?(?:[^#\s]*&)?title=([^&#\s]+))/i;

// Sections that are only lists of links once the references are gone.
const DROP_SECTIONS = /^(references|notes|citations|sources|footnotes|external links|see also|further reading|bibliography|works cited|notes and references)$/i;

/**
 * The URL a note consists of — typed, pasted, as <url> or as [text](url) —
 * or null when the note has anything else in it. The editor escapes markdown
 * punctuation as it saves (a typed link comes back as "https\://…"), and
 * any ASCII punctuation may carry such a backslash, so all of them are undone.
 */
function loneUrl(md) {
	if (!md) return null;
	let text = md.trim().replace(/\\([!-/:-@[-`{-~])/g, "$1");
	const md1 = /^\[[^\]]*\]\((\S+?)\)$/.exec(text);
	if (md1) text = md1[1];
	text = text.replace(/^<(.+)>$/, "$1");
	return /^https?:\/\/\S+$/i.test(text) ? text : null;
}

/** The Wikipedia article a note points at, when the note is nothing but the link; otherwise null. */
export function wikipediaLink(md) {
	const text = loneUrl(md);
	if (!text) return null;
	const m = WIKI_RE.exec(text);
	if (!m) return null;
	let title;
	try {
		title = decodeURIComponent(m[2] || m[3]).replace(/_/g, " ");
	} catch (_) {
		return null;
	}
	if (!title || /^(special|file|category|talk|user|wikipedia|help|template|portal):/i.test(title)) return null;
	return { kind: "wikipedia", lang: m[1].toLowerCase(), title, url: text };
}

// watch?v=ID, youtu.be/ID, /shorts/ID, /embed/ID, /live/ID — on www., m. or music.
const YT_RE = /^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i;

/** The YouTube video a note points at, when the note is nothing but the link; otherwise null. */
export function youtubeLink(md) {
	const text = loneUrl(md);
	const m = text && YT_RE.exec(text);
	return m ? { kind: "youtube", id: m[1], url: text, short: /\/shorts\//i.test(text) } : null;
}

/** Whichever kind of card a lone link in the note can become, or null. */
export function cardLink(md) {
	return wikipediaLink(md) || youtubeLink(md);
}

/** Plain text that markdown (and the app's ==highlight== / ++underline++) leaves alone. */
function escapeMd(line) {
	return line
		.replace(/([\\`*_[\]<>|~])/g, "\\$1")
		.replace(/==/g, "=\\=")
		.replace(/\+\+/g, "+\\+")
		.replace(/^(\s*)(#{1,6}\s|[-+]\s|\d+[.)]\s|>)/, "$1\\$2");
}

/**
 * Wikipedia's plain-text extract ("== Heading ==" sections, one paragraph per
 * line) as markdown, minus the reference-only sections at the end.
 */
export function extractToMarkdown(extract) {
	const out = [];
	let skipping = 0; // heading level being dropped, or 0
	for (const raw of extract.split("\n")) {
		const line = raw.trim();
		if (!line) continue;
		const h = /^(={2,6})\s*(.+?)\s*\1$/.exec(line);
		if (h) {
			const level = h[1].length;
			if (skipping && level > skipping) continue;
			skipping = DROP_SECTIONS.test(h[2]) ? level : 0;
			if (!skipping) out.push(`${"#".repeat(Math.min(level, 6))} ${escapeMd(h[2])}`);
			continue;
		}
		// The extract drops pronunciation templates, leaving "(; German: …)" or "()".
		if (!skipping) out.push(escapeMd(line.replace(/\(\s*[;,]\s*/g, "(").replace(/\s*\(\s*\)/g, "")));
	}
	// Drop headings left with nothing under them (their content was all tables
	// or lists): walking backwards, a heading is kept only if what follows it is
	// text or a deeper heading that was itself kept.
	const level = (l) => (/^(#+) /.exec(l) || ["", ""])[1].length;
	const kept = [];
	for (let i = out.length - 1; i >= 0; i--) {
		const lv = level(out[i]);
		if (lv) {
			const next = kept[0];
			if (!next || (level(next) && level(next) <= lv)) continue;
		}
		kept.unshift(out[i]);
	}
	return kept.join("\n\n");
}

async function imageAsDataURL(url) {
	if (!url) return "";
	try {
		const res = await fetch(url);
		if (!res.ok) return "";
		const blob = await res.blob();
		return await fileToDataURL(new File([blob], "lead", { type: blob.type || "image/jpeg" }));
	} catch (_) {
		return "";
	}
}

export class ArticleError extends Error {
	constructor(message, permanent) {
		super(message);
		this.permanent = permanent; // true: the page isn't there; false: try again later (offline, server trouble)
	}
}

/**
 * The article behind a link, as { title, description, url, lang, image, body }.
 * Throws ArticleError.
 */
export async function fetchWikipedia({ lang, title }) {
	const api = new URL(`https://${lang}.wikipedia.org/w/api.php`);
	Object.entries({
		action: "query",
		format: "json",
		formatversion: "2",
		origin: "*", // anonymous CORS
		redirects: "1",
		titles: title,
		prop: "extracts|pageimages|info|description|pageprops",
		explaintext: "1",
		exsectionformat: "wiki",
		piprop: "thumbnail",
		pithumbsize: "720",
		inprop: "url",
		ppprop: "disambiguation",
	}).forEach(([k, v]) => api.searchParams.set(k, v));
	let data;
	try {
		const res = await fetch(api, { headers: { "Api-User-Agent": "SincerelyYours/1.0 (personal journal web app)" } });
		if (!res.ok) throw new ArticleError(`Wikipedia answered ${res.status}`, res.status === 404);
		data = await res.json();
	} catch (e) {
		if (e instanceof ArticleError) throw e;
		throw new ArticleError("Could not reach Wikipedia", false);
	}
	const page = data && data.query && data.query.pages && data.query.pages[0];
	if (!page || page.missing || page.invalid) throw new ArticleError("No such article", true);
	if (page.pageprops && "disambiguation" in page.pageprops) throw new ArticleError("That link is a disambiguation page", true);
	const body = extractToMarkdown(page.extract || "");
	if (!body) throw new ArticleError("The article has no text", true);
	const image = page.thumbnail ? await imageAsDataURL(page.thumbnail.source) : "";
	return {
		kind: "wikipedia",
		source: "Wikipedia",
		license: "CC BY-SA 4.0",
		title: page.title,
		description: page.description || "",
		url: page.fullurl || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`,
		lang,
		image,
		body,
	};
}

/**
 * A YouTube video's card details: { title, description (the channel), url,
 * videoId, image }. Uses YouTube's public oEmbed endpoint; the thumbnail is
 * the full-size one when the video has it, the standard one otherwise.
 * Throws ArticleError.
 */
export async function fetchYouTube({ id, short }) {
	const watch = `https://www.youtube.com/watch?v=${id}`;
	let data;
	try {
		const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`);
		// 400 / 401 / 403 / 404: no such video, private, or not embeddable.
		if (!res.ok) throw new ArticleError(`YouTube answered ${res.status}`, res.status >= 400 && res.status < 500);
		data = await res.json();
	} catch (e) {
		if (e instanceof ArticleError) throw e;
		throw new ArticleError("Could not reach YouTube", false);
	}
	// A Short has a tall thumbnail of its own ("oar"); the usual ones are 16:9.
	const image =
		(short && (await imageAsDataURL(`https://i.ytimg.com/vi/${id}/oardefault.jpg`))) ||
		(await imageAsDataURL(`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`)) ||
		(await imageAsDataURL(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`));
	return {
		kind: "youtube",
		source: "YouTube",
		license: "",
		title: data.title || "YouTube video",
		description: data.author_name || "",
		url: watch,
		videoId: id,
		image,
		body: null, // the note keeps its link as its text
	};
}

/** The card details behind a link from cardLink(). Throws ArticleError. */
export function fetchCard(link) {
	return link.kind === "youtube" ? fetchYouTube(link) : fetchWikipedia(link);
}
