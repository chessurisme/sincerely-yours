// Which link a note is: each kind of card link, read from the note's text.
import { chatProvider } from "./chat.js";
import { mediaLinkOf } from "./files.js";
import { fontLinkOf } from "./font.js";
import { bookLinkOf, movieLinkOf } from "./media.js";
import { mediumStory } from "./medium.js";
import { musicLinkOf } from "./music.js";
import { substackNoteLinkOf } from "./substack.js";
import { MORE_SOURCES, moreSiteLinkOf } from "./more-sites.js";

const WIKI_RE = /^https?:\/\/([a-z][a-z0-9-]*)(?:\.m)?\.wikipedia\.org\/(?:wiki\/([^?#\s]+)|w\/index\.php\?(?:[^#\s]*&)?title=([^&#\s]+))/i;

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
function wikipediaLink(md) {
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
function youtubeLink(md) {
	const text = loneUrl(md);
	const m = text && YT_RE.exec(text);
	return m ? { kind: "youtube", id: m[1], url: text, short: /\/shorts\//i.test(text) } : null;
}

// github.com/owner/repo, with anything after it (a branch, a file, .git).
const GH_RE = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9-]+)\/([\w.-]+?)(?:\.git)?(?=[/?#]|$)/i;
// First path parts that are GitHub's own pages, not users.
const GH_RESERVED = /^(about|apps|collections|contact|customer-stories|enterprise|events|explore|features|login|marketplace|new|notifications|orgs|organizations|pricing|pulls|issues|search|security|settings|signup|sponsors|topics|trending|users)$/i;

/** The GitHub repository a note points at, when the note is nothing but the link; otherwise null. */
function githubLink(md) {
	const text = loneUrl(md);
	const m = text && GH_RE.exec(text);
	if (!m || GH_RESERVED.test(m[1])) return null;
	return { kind: "github", owner: m[1], repo: m[2], url: text };
}

// bitbucket.org/workspace/repo, with anything after it.
const BB_RE = /^https?:\/\/(?:www\.)?bitbucket\.org\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?=[/?#]|$)/i;
const BB_RESERVED = /^(account|dashboard|product|repo|site|snippets|support|blog|enterprise|pricing|signup|login|socialauth|-)$/i;

/** The Bitbucket repository a note points at, when the note is nothing but the link; otherwise null. */
function bitbucketLink(md) {
	const text = loneUrl(md);
	const m = text && BB_RE.exec(text);
	if (!m || BB_RESERVED.test(m[1])) return null;
	return { kind: "bitbucket", workspace: m[1], repo: m[2], url: text };
}

/** Any other web page a note is nothing but a link to; otherwise null. */
function webLink(md) {
	const text = loneUrl(md);
	if (!text) return null;
	try {
		const url = new URL(text);
		if (!url.hostname.includes(".")) return null;
		return { kind: "web", url: text, host: url.hostname.replace(/^www\./, "") };
	} catch (_) {
		return null;
	}
}

/** Whichever kind of card a lone link in the note can become, or null. */
export function cardLink(md) {
	return wikipediaLink(md) || musicLink(md) || youtubeLink(md) || moreSiteLink(md) || githubLink(md) || bitbucketLink(md) || chatLink(md) || redditLink(md) || substackNoteLink(md) || mediaLink(md) || fontLink(md) || bookLink(md) || movieLink(md) || webLink(md);
}

/** A GitLab project, a gist, a Hacker News post, a Stack Exchange question or a place on a map a note is nothing but a link to; otherwise null. */
function moreSiteLink(md) {
	const text = loneUrl(md);
	return text ? moreSiteLinkOf(text) : null;
}

/** A song, album or playlist (Spotify, Apple Music, Deezer, SoundCloud, Bandcamp, YouTube Music) a note is nothing but a link to; otherwise null. */
function musicLink(md) {
	const text = loneUrl(md);
	return text ? musicLinkOf(text) : null;
}

/** A typeface (Google Fonts, Fontsource) a note is nothing but a link to; otherwise null. */
function fontLink(md) {
	const text = loneUrl(md);
	return text ? fontLinkOf(text) : null;
}

/** A picture, PDF, video or carousel a note is nothing but a link to; otherwise null. */
function mediaLink(md) {
	const text = loneUrl(md);
	return text ? mediaLinkOf(text) : null;
}

/** A book (Open Library, Goodreads, Google Books, an Amazon book page) a note is nothing but a link to; otherwise null. */
function bookLink(md) {
	const text = loneUrl(md);
	return text ? bookLinkOf(text) : null;
}

/** A film (IMDb, Letterboxd, TMDB) a note is nothing but a link to; otherwise null. */
function movieLink(md) {
	const text = loneUrl(md);
	return text ? movieLinkOf(text) : null;
}

/** A shared AI chat (ChatGPT, Claude, Gemini...) a note is nothing but a link to; otherwise null. */
function chatLink(md) {
	const text = loneUrl(md);
	const chat = text && chatProvider(text);
	return chat ? { kind: "ai-chat", ...chat, url: text } : null;
}

// reddit.com/r/sub/comments/id/..., old. / new. / m., and redd.it/id.
const REDDIT_RE = /^https?:\/\/(?:(?:www|old|new|np|m)\.)?reddit\.com\/r\/(\w+)\/comments\/([a-z0-9]+)|^https?:\/\/redd\.it\/([a-z0-9]+)/i;

/** A Reddit post a note is nothing but a link to; otherwise null. */
function redditLink(md) {
	const text = loneUrl(md);
	const m = text && REDDIT_RE.exec(text);
	return m ? { kind: "reddit", subreddit: m[1] || "", id: (m[2] || m[3]).toLowerCase(), url: text } : null;
}

/** A Substack Note (not an article) a note is nothing but a link to; otherwise null. */
function substackNoteLink(md) {
	const text = loneUrl(md);
	return text ? substackNoteLinkOf(text) : null;
}

/** Where a card is loading from, for "Loading from …". */
export function linkSourceName(link) {
	if (link.kind === "ai-chat") return link.name;
	if ((link.kind === "video" || link.kind === "carousel") && link.provider !== "file") return link.provider;
	if (link.kind === "music") return link.service;
	if (link.kind === "font") return "Fontsource";
	if (link.kind === "bitbucket") return "Bitbucket";
	if (MORE_SOURCES[link.kind]) return MORE_SOURCES[link.kind];
	if (["book", "movies", "file", "video"].includes(link.kind)) return new URL(link.url).hostname.replace(/^www\./, "");
	return { wikipedia: "Wikipedia", youtube: "YouTube", github: "GitHub", reddit: "Reddit", "substack-note": "Substack" }[link.kind] || (mediumStory(link.url) ? "Medium" : link.host);
}
