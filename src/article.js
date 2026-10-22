// Link cards. A note whose whole body is one link becomes a card for what's
// behind it:
//   - Wikipedia: the article — text, every picture with its caption, and the
//     description (CC BY-SA, credited).
//   - YouTube: the video — title, channel, thumbnail; it plays in the reader.
//   - GitHub: the repository — its README, stars, forks, language, licence.
//   - Any other page: read by Firecrawl (cards/firecrawl.js) when the link is
//     new enough and credits allow: the article or page, a summary, tags,
//     cover, author and date. Otherwise, for free: the article on it
//     (Readability), or for a page that isn't an article, its title,
//     description and picture.
// Wikipedia, YouTube and GitHub are asked straight from the browser (they
// allow it); other pages go through /api/article, since sites don't let a
// browser read them from another origin. Everything is kept in the note, so
// the card works offline and syncs like any other note.
import { DOMParser as PMDOMParser } from "prosemirror-model";
import { fileToDataURL } from "./image-compress.js";
import { schema, serializeMarkdown } from "./editor-markdown.js";
import { firecrawl, FirecrawlUnavailable } from "./cards/firecrawl.js";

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

// github.com/owner/repo, with anything after it (a branch, a file, .git).
const GH_RE = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9-]+)\/([\w.-]+?)(?:\.git)?(?=[/?#]|$)/i;
// First path parts that are GitHub's own pages, not users.
const GH_RESERVED = /^(about|apps|collections|contact|customer-stories|enterprise|events|explore|features|login|marketplace|new|notifications|orgs|organizations|pricing|pulls|issues|search|security|settings|signup|sponsors|topics|trending|users)$/i;

/** The GitHub repository a note points at, when the note is nothing but the link; otherwise null. */
export function githubLink(md) {
	const text = loneUrl(md);
	const m = text && GH_RE.exec(text);
	if (!m || GH_RESERVED.test(m[1])) return null;
	return { kind: "github", owner: m[1], repo: m[2], url: text };
}

/** Any other web page a note is nothing but a link to; otherwise null. */
export function webLink(md) {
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
	return wikipediaLink(md) || youtubeLink(md) || githubLink(md) || webLink(md);
}

/** Where a card is loading from, for "Loading from …". */
export function linkSourceName(link) {
	return { wikipedia: "Wikipedia", youtube: "YouTube", github: "GitHub" }[link.kind] || (mediumStory(link.url) ? "Medium" : link.host);
}

/** Plain text that markdown (and the app's ==highlight== / ++underline++) leaves alone. */
function escapeMd(line) {
	return line
		.replace(/([\\`*_[\]<>|~])/g, "\\$1")
		.replace(/==/g, "=\\=")
		.replace(/\+\+/g, "+\\+")
		.replace(/^(\s*)(#{1,6}\s|[-+]\s|\d+[.)]\s|>)/, "$1\\$2");
}

/** `![](src "caption")`, the editor's captioned picture. */
function imageMd(src, caption) {
	const url = src.replace(/[()\s]/g, (c) => ({ "(": "%28", ")": "%29" })[c] || "%20");
	const title = (caption || "").replace(/\s+/g, " ").trim().replace(/(["\\])/g, "\\$1");
	return title ? `![](${url} "${title}")` : `![](${url})`;
}

/**
 * Wikipedia's plain-text extract ("== Heading ==" sections, one paragraph per
 * line) as markdown, minus the reference-only sections at the end. Pictures
 * (markdown lines, by section number: 0 is the lead) go at the top of their
 * section, as they sit in the article.
 */
export function extractToMarkdown(extract, imagesBySection = new Map()) {
	const out = [...(imagesBySection.get(0) || [])];
	let skipping = 0; // heading level being dropped, or 0
	let section = 0;
	for (const raw of extract.split("\n")) {
		const line = raw.trim();
		if (!line) continue;
		const h = /^(={2,6})\s*(.+?)\s*\1$/.exec(line);
		if (h) {
			const level = h[1].length;
			section++;
			if (skipping && level > skipping) continue;
			skipping = DROP_SECTIONS.test(h[2]) ? level : 0;
			if (!skipping) out.push(`${"#".repeat(Math.min(level, 6))} ${escapeMd(h[2])}`, ...(imagesBySection.get(section) || []));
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

/** An image's data URL, compressed like any note's picture; "" when it can't be read (offline, or the site doesn't allow it). */
export async function imageAsDataURL(url) {
	if (!/^https:\/\//i.test(url || "")) return "";
	try {
		const res = await fetch(url);
		if (!res.ok) return "";
		const blob = await res.blob();
		// A page where a picture should be (an error page, a sign-in wall) isn't one.
		if (blob.type && !blob.type.startsWith("image/")) return "";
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
	const body = extractToMarkdown(page.extract || "", await wikipediaImages(lang, page.title));
	if (!body) throw new ArticleError("The article has no text", true);
	return {
		kind: "wikipedia",
		source: "Wikipedia",
		license: "CC BY-SA 4.0",
		title: page.title,
		description: page.description || "",
		url: page.fullurl || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`,
		lang,
		image: "", // the pictures are in the text, each with its caption
		body,
	};
}

/**
 * Every picture in a Wikipedia article with its caption, as markdown lines
 * grouped by section number. The pictures stay on Wikimedia's servers (a
 * whole article's worth would make the note huge); the service worker keeps
 * the ones you've seen for offline. No pictures is fine: an empty map.
 */
async function wikipediaImages(lang, title) {
	const bySection = new Map();
	try {
		const res = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/media-list/${encodeURIComponent(title.replace(/ /g, "_"))}`, {
			headers: { "Api-User-Agent": "SincerelyYours/1.0 (personal journal web app)" },
		});
		if (!res.ok) return bySection;
		const data = await res.json();
		for (const item of data.items || []) {
			if (item.type !== "image" || item.showInGallery === false || !item.srcset || !item.srcset.length) continue;
			// The sharpest size the article itself offers (2x when there is one).
			const src = `https:${item.srcset[item.srcset.length - 1].src}`.replace(/\?utm_[^#]*$/, "");
			// Footnote marks ("[12]", "[citation needed]") mean nothing without the references.
			const caption = ((item.caption && item.caption.text) || "").replace(/\[(?:\d+|[a-z]|note \d+|citation needed)\]/gi, "");
			const section = item.section_id || 0;
			bySection.set(section, [...(bySection.get(section) || []), imageMd(src, caption)]);
		}
	} catch (_) {
		// No pictures; the text alone still makes the card.
	}
	return bySection;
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

async function githubJSON(path, what) {
	let res;
	try {
		res = await fetch(`https://api.github.com${path}`, { headers: { Accept: "application/vnd.github+json" } });
	} catch (_) {
		throw new ArticleError("Could not reach GitHub", false);
	}
	if (res.status === 404 || res.status === 451) throw new ArticleError(`No such ${what}`, true);
	// 403 / 429: GitHub's hourly limit for anonymous requests; try again later.
	if (!res.ok) throw new ArticleError(`GitHub answered ${res.status}`, false);
	return res.json();
}

/** A base64 file from GitHub's contents API as text. */
function decodeBase64(b64) {
	const bin = atob(b64.replace(/\s/g, ""));
	return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/**
 * A README's relative links and pictures, pointed at GitHub: pictures at the
 * raw file, links at the file's page. Absolute URLs and #anchors are left be.
 */
function absolutizeReadme(md, rawBase, pageBase) {
	const fix = (path, base) => {
		if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(path)) return path;
		try {
			return new URL(path, base).href;
		} catch (_) {
			return path;
		}
	};
	return md
		.replace(/(!?)\[([^\]]*)\]\(\s*<?([^)\s>]+)>?/g, (all, bang, text, path) => `${bang}[${text}](${fix(path, bang ? rawBase : pageBase)}`)
		.replace(/(<img\b[^>]*?\ssrc=["'])([^"']+)/gi, (all, head, path) => head + fix(path, rawBase))
		.replace(/(<source\b[^>]*?\ssrcset=["'])([^"'\s]+)/gi, (all, head, path) => head + fix(path, rawBase))
		.replace(/(<a\b[^>]*?\shref=["'])([^"']+)/gi, (all, head, path) => head + fix(path, pageBase));
}

/**
 * A GitHub repository's card details: its README as the text, and the facts
 * GitHub keeps about it (stars, forks, language, licence, topics…).
 * Throws ArticleError.
 */
export async function fetchGitHub({ owner, repo }) {
	const r = await githubJSON(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, "repository");
	let body = "";
	try {
		const readme = await githubJSON(`/repos/${r.full_name}/readme`, "README");
		const dir = readme.path.includes("/") ? readme.path.replace(/[^/]+$/, "") : "";
		const ref = encodeURIComponent(r.default_branch);
		body = absolutizeReadme(
			decodeBase64(readme.content || ""),
			`https://raw.githubusercontent.com/${r.full_name}/${ref}/${dir}`,
			`https://github.com/${r.full_name}/blob/${ref}/${dir}`,
		).trim();
	} catch (e) {
		if (!e.permanent) throw e; // no README is fine; GitHub being down isn't
	}
	if (!body) body = escapeMd(r.description || "This repository has no README.");
	const lic = r.license;
	return {
		kind: "github",
		source: "GitHub",
		license: lic ? (lic.spdx_id && lic.spdx_id !== "NOASSERTION" ? lic.spdx_id : lic.name) : "",
		title: r.name,
		description: r.description || "",
		url: r.html_url,
		image: "",
		repo: {
			owner: r.owner.login,
			fullName: r.full_name,
			stars: r.stargazers_count,
			forks: r.forks_count,
			watchers: r.subscribers_count ?? r.watchers_count,
			issues: r.open_issues_count,
			language: r.language || "",
			topics: r.topics || [],
			homepage: r.homepage || "",
			branch: r.default_branch,
			archived: !!r.archived,
			fork: !!r.fork,
			createdAt: r.created_at,
			pushedAt: r.pushed_at,
		},
		body,
	};
}

// Platforms whose name the card shows instead of the publication's own.
function platformName(host, doc) {
	if (/(^|\.)substack\.com$/.test(host) || doc.querySelector('link[href*="substackcdn.com"], script[src*="substackcdn.com"], img[src*="substackcdn.com"]')) return "Substack";
	if (/(^|\.)medium\.com$/.test(host) || doc.querySelector('meta[property="al:android:package"][content="com.medium.reader"]')) return "Medium";
	return "";
}

function metaContent(doc, ...names) {
	for (const n of names) {
		const el = doc.querySelector(`meta[property="${n}"], meta[name="${n}"]`);
		const v = el && el.getAttribute("content");
		if (v && v.trim()) return v.trim();
	}
	return "";
}

/**
 * Readability's article HTML as the editor's markdown, through the editor's
 * own schema, so what a note can't hold (scripts, embeds, styles) never gets
 * in. A figure's caption becomes its picture's caption.
 */
export function articleHTMLToMarkdown(html, baseUrl) {
	const box = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html").body.firstElementChild;
	// Sites wrap pictures in a link to the full-size file (Substack does); in a
	// note they're plain pictures that open in the viewer instead.
	box.querySelectorAll("a").forEach((a) => {
		if (a.querySelector("img") && !a.textContent.trim()) a.replaceWith(...a.childNodes);
	});
	box.querySelectorAll("figure").forEach((fig) => {
		const img = fig.querySelector("img");
		const cap = fig.querySelector("figcaption");
		if (img && cap) img.setAttribute("title", cap.textContent.replace(/\s+/g, " ").trim());
		if (cap) cap.remove();
	});
	const abs = (v) => {
		try {
			const u = new URL(v, baseUrl).href;
			return /^https?:/.test(u) ? u : "";
		} catch (_) {
			return "";
		}
	};
	box.querySelectorAll("img").forEach((img) => {
		const src = abs(img.getAttribute("src") || img.getAttribute("data-src") || "");
		if (src) img.setAttribute("src", src);
		else img.remove();
	});
	box.querySelectorAll("a[href]").forEach((a) => {
		const href = abs(a.getAttribute("href"));
		if (href) a.setAttribute("href", href);
		else a.removeAttribute("href");
	});
	return serializeMarkdown(PMDOMParser.fromSchema(schema).parse(box)).trim();
}

/**
 * A page (or feed) fetched by /api/article, as { url (after redirects), html }.
 * Throws ArticleError; `blocked` on it means the site turned the server away
 * (a bot check), not that the page is missing.
 */
async function fetchPage(url) {
	try {
		const res = await fetch("/api/article", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url }),
		});
		if (!res.ok) {
			const info = await res.json().catch(() => ({}));
			// 400 / 404 / 415: no such page, or not a web page; anything else: try again later.
			const err = new ArticleError(`The page answered ${info.status || res.status}`, [400, 404, 413, 415].includes(res.status));
			err.blocked = info.status === 403 || info.status === 429;
			throw err;
		}
		return await res.json();
	} catch (e) {
		if (e instanceof ArticleError) throw e;
		throw new ArticleError("Could not reach the page", false);
	}
}

/**
 * The Internet Archive's latest copy of a page, exactly as the site served it
 * (Wayback's "id_" mode adds nothing of its own), as { url (the original), html }.
 * For sites that turn servers away, Medium among them. Throws ArticleError;
 * a page the Archive never saved is a permanent one.
 */
async function fetchArchived(url) {
	const now = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
	try {
		const data = await fetchPage(`https://web.archive.org/web/${now}id_/${url}`);
		return { url, html: data.html };
	} catch (e) {
		// The Archive being busy (429) is worth another try later; no copy (404) isn't.
		if (e.blocked) e.permanent = false;
		throw e;
	}
}

/** Decodes the entities a feed leaves in its text ("Smith &amp; Diction"). */
function decodeEntities(text) {
	return text.includes("&") ? new DOMParser().parseFromString(text, "text/html").documentElement.textContent : text;
}

// Substack's page around a post: the "more posts" list (it reads "No posts"
// until Substack's script fills it in), subscribe and share boxes, the
// like/comment bar, the footer.
const SUBSTACK_CHROME = [
	".portable-archive",
	".post-footer",
	".post-ufi",
	".footer-wrap",
	".subscription-widget-wrap",
	".subscription-widget-wrap-editor",
	".subscription-widget",
	'[data-component-name="SubscribeWidgetToDOM"]',
	'[data-component-name="ButtonCreateButton"]',
	".button-wrapper",
	".captioned-button-wrap",
	".comments-section",
].join(", ");

// Leftover lines a page's chrome can still leave at the end of an article.
const LEFTOVER_LINES = /^(?:no posts|share|subscribe(?: now)?|leave a comment|ready for more\??|continue reading on .+)$/i;

/** The article's markdown minus such leftovers at its end. */
export function trimLeftovers(md) {
	const blocks = md.trim().split(/\n{2,}/);
	while (blocks.length > 1 && LEFTOVER_LINES.test(blocks[blocks.length - 1].replace(/[\\*_[\]»›]/g, "").replace(/\(https?:[^)]*\)/g, "").trim())) blocks.pop();
	return blocks.join("\n\n").trim();
}

// ---- A byline in the text ---------------------------------------------------------
//
// Pages with little metadata often open the article with a line like
// "By Jane Doe · March 3, 2024 · 5 min read". When the first lines of the
// text are only that (an author after "by", a date, a reading time), they
// are the article's details, not its text.

const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DATE_RES = [
	new RegExp(`^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\\s+)?(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}$`, "i"), // March 3, 2024
	new RegExp(`^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})\\.?,?\\s+\\d{4}$`, "i"), // 3 March 2024
	/^\d{4}-\d{2}-\d{2}(?:[t\s][\d:.]+z?)?$/i, // 2024-03-03
];
const DATE_LEAD = /^(?:published|posted|updated|last updated|written|originally published)(?:\s+on)?:?\s+/i;
const READ_TIME = /^\d+\s*(?:min(?:ute)?s?|m)\.?\s+read$/i;
// "by Jane Doe", "Written by Jane Doe", "By: Jane Doe", "by Jane Doe on March 3, 2024"
const BY_RE = /^(?:written\s+|posted\s+|words\s+)?by:?\s+(.+?)(?:\s+(?:on|in)\s+(.+))?$/i;
// Lowercase words a name may hold ("Ludwig van Beethoven", "Ana de la Cruz", "Jane and John").
const NAME_PARTICLES = /^(?:and|&|de|da|del|della|der|den|di|du|la|le|van|von|bin|ibn|al|el|y|e|of)$/i;

/** Whether text reads as a name (or names): one to six capitalised words, not a sentence. */
function isName(text) {
	const words = text.replace(/,/g, " ").split(/\s+/).filter(Boolean);
	if (!words.length || words.length > 6 || NAME_PARTICLES.test(words[0])) return false;
	// A sentence's full stop, but not an initial's ("Jane Q.").
	if (/[.!?]$/.test(text) && !/(?:^|\s)\p{Lu}\.$/u.test(text)) return false;
	return words.every((w) => NAME_PARTICLES.test(w) || /^@?\p{Lu}[\p{L}\p{M}'’.\-]*$/u.test(w));
}

/** A date written out ("March 3, 2024", "3 March 2024", "2024-03-03") as ISO, or "". */
function parseLooseDate(text) {
	const written = text.replace(DATE_LEAD, "").trim();
	if (!DATE_RES.some((re) => re.test(written))) return "";
	// Date.parse wants it plain: no weekday, no "3rd", a date-only ISO day read as local.
	const t = written.replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/i, "").replace(/(\d)(st|nd|rd|th)\b/i, "$1");
	const ms = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(t) ? `${t}T00:00:00` : t);
	if (isNaN(ms)) return "";
	const year = new Date(ms).getFullYear();
	return year >= 1990 && year <= new Date().getFullYear() + 1 ? new Date(ms).toISOString() : "";
}

/** One line's author and date, or null when the line is anything more than those. */
function bylineLine(block) {
	// As plain text: no emphasis, links as their words, no headings marks.
	const text = block
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\\([!-/:-@[-`{-~])/g, "$1")
		.replace(/^#+\s+|[*_`]/g, "")
		.replace(/\s+/g, " ")
		.trim();
	if (!text || text.length > 160) return null;
	let byline = "";
	let date = "";
	for (const part of text.split(/\s*[·•|]\s*|\s+[—–-]\s+/).filter(Boolean)) {
		const by = BY_RE.exec(part);
		if (by && isName(by[1].trim()) && !byline) {
			byline = by[1].trim();
			if (by[2]) {
				date = parseLooseDate(by[2]);
				if (!date) return null;
			}
			continue;
		}
		// "@Jane Doe": the author as a handle, next to a date.
		if (/^@/.test(part) && isName(part) && !byline) {
			byline = part.slice(1);
			continue;
		}
		const d = !date && parseLooseDate(part);
		if (d) {
			date = d;
			continue;
		}
		if (READ_TIME.test(part)) continue;
		return null;
	}
	return byline || date ? { byline, date } : null;
}

/**
 * The author and date an article's text opens with, and the text without
 * them: { byline, date, body }. Looks at the first few lines only (pictures
 * and blank lines aside) and stops at the first that is real text.
 */
export function splitByline(md) {
	const blocks = (md || "").split(/\n{2,}/);
	let byline = "";
	let date = "";
	const drop = new Set();
	for (let i = 0, seen = 0; i < blocks.length && seen < 3; i++) {
		const b = blocks[i].trim();
		if (!b || /^(?:<br\s*\/?>|!\[[^\]]*\]\([^)]*\))$/i.test(b)) continue;
		seen++;
		const found = bylineLine(b);
		if (!found) break;
		byline ||= found.byline;
		date ||= found.date;
		drop.add(i);
	}
	if (!drop.size) return { byline: "", date: "", body: md };
	return { byline, date, body: blocks.filter((_, i) => !drop.has(i)).join("\n\n").trim() };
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

// Medium stories are read through Freedium, a mirror that serves Medium's
// stories as plain pages. Only the reading goes through it: the card links
// to Medium, credits Medium, and its pictures load from Medium's own server.
const FREEDIUM = "https://freedium-mirror.cfd/";

/** Freedium's copy of a Medium picture ("/img/700/<id>") on Medium's own image server. */
function mediumImage(src) {
	const m = /\/img\/\d+\/(.+)$/.exec(src || "");
	return m ? `https://miro.medium.com/v2/resize:fit:1400/${m[1]}` : src || "";
}

/** A Medium story read through Freedium, shaped like fetchWeb()'s result. Throws ArticleError. */
async function fetchFreedium({ url }) {
	const data = await fetchPage(FREEDIUM + url);
	const doc = new DOMParser().parseFromString(data.html, "text/html");
	const prose = doc.querySelector(".prose");
	if (!prose || prose.textContent.trim().length < 200) throw new ArticleError("Freedium has no copy of that story", false);
	prose.querySelectorAll("svg, source, script, style, button").forEach((el) => el.remove());
	const subtitle = decodeEntities(((/subtitle:"((?:[^"\\]|\\.)*)"/.exec(data.html) || [])[1] || metaContent(doc, "description")).replace(/\\(.)/g, "$1")).trim();
	// A story that opens with its own subtitle: it shows under the title already.
	const opening = prose.firstElementChild;
	const plain = (t) => t.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/…$/, "").trim().slice(0, 60);
	if (opening && /^H[1-6]$/.test(opening.tagName) && subtitle && plain(opening.textContent).startsWith(plain(subtitle).slice(0, 40))) opening.remove();
	prose.querySelectorAll("img").forEach((img) => {
		img.setAttribute("src", mediumImage(img.getAttribute("src")));
		const caption = (img.getAttribute("data-caption") || "").trim();
		if (caption) img.setAttribute("title", caption);
		// Freedium writes "None" where Medium had no description.
		if (img.getAttribute("alt") === "None") img.setAttribute("alt", "");
	});
	const body = trimLeftovers(articleHTMLToMarkdown(prose.innerHTML, url));
	if (!body) throw new ArticleError("The story has no text", true);
	const header = doc.querySelector("header");
	const author = header && [...header.querySelectorAll("p")].map((p) => p.textContent.trim()).find((t) => /^By /.test(t));
	const published = (/publishedAt:"([^"]+)"/.exec(data.html) || [])[1] || "";
	const coverImg = doc.querySelector('img[alt="Post cover image"]');
	const coverSrc = coverImg ? mediumImage(coverImg.getAttribute("src")) : "";
	const cover = /^https:\/\//.test(coverSrc) ? coverSrc : "";
	const title = ((header && header.querySelector("h1")) || doc.querySelector("h1") || {}).textContent || "";
	return {
		kind: "web",
		source: "Medium",
		license: "",
		title: title.trim() || doc.title.replace(/\s*-\s*Freedium$/, "").trim() || "Medium story",
		description: subtitle,
		url,
		lang: "",
		image: (await imageAsDataURL(cover)) || cover,
		byline: author ? author.replace(/^By\s+/, "") : "",
		publication: "",
		publishedAt: isNaN(Date.parse(published)) ? "" : published,
		body,
	};
}

const CONTENT_NS = "http://purl.org/rss/1.0/modules/content/";
const DC_NS = "http://purl.org/dc/elements/1.1/";

/** A Medium story from its feed, shaped like fetchWeb()'s result. Throws ArticleError. */
async function fetchMedium({ id, feed, url }) {
	if (!feed) throw new ArticleError("That link has no Medium feed", true);
	const data = await fetchPage(feed);
	const xml = new DOMParser().parseFromString(data.html, "application/xml");
	if (xml.querySelector("parsererror")) throw new ArticleError("Medium's feed couldn't be read", false);
	const field = (el, name, ns) => ((ns ? el.getElementsByTagNameNS(ns, name)[0] : el.getElementsByTagName(name)[0]) || {}).textContent || "";
	const item = [...xml.getElementsByTagName("item")].find((it) => `${field(it, "guid")} ${field(it, "link")}`.includes(id));
	// Not among the feed's latest stories: there's no other way in, so it stays a link.
	if (!item) throw new ArticleError("That story isn't in its Medium feed", true);
	// A writer's feed has the whole story; some publications' only a preview.
	const full = field(item, "encoded", CONTENT_NS);
	const html = full || field(item, "description");
	const box = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html").body.firstElementChild;
	box.querySelectorAll('img[src*="/_/stat"], img[width="1"], .medium-feed-link').forEach((el) => el.remove());
	box.querySelectorAll(".medium-feed-item").forEach((el) => el.replaceWith(...el.childNodes));
	box.querySelectorAll("p").forEach((p) => {
		if (/^(?:continue reading on .+|.+ was originally published in .+ on medium.*)$/is.test(p.textContent.trim())) p.remove();
	});
	// The story's own subtitle, when it opens with one.
	let description = "";
	const first = box.firstElementChild;
	if (first && /^H[3-4]$/.test(first.tagName) && first.textContent.trim() !== field(item, "title").trim()) {
		description = first.textContent.trim();
		first.remove();
	}
	// The first picture is the story's cover; it shows above the text, so it
	// isn't repeated in it (unless it has a caption worth keeping).
	const coverImg = box.querySelector("img");
	const cover = coverImg ? coverImg.getAttribute("src") || "" : "";
	const coverFig = coverImg && coverImg.closest("figure, p");
	if (coverFig && coverFig === box.firstElementChild && !coverFig.querySelector("figcaption")) coverFig.remove();
	let body = trimLeftovers(articleHTMLToMarkdown(box.innerHTML, url));
	if (!body) throw new ArticleError("The story has no text", true);
	const link = field(item, "link").split("?")[0];
	// Only the start of the story: say so, and where the rest is.
	if (!full) body += `\n\n*Medium's feed has only the start of this story. [Read the rest on Medium](${/^https:\/\//.test(link) ? link : url}).*`;
	// "Stories by X on Medium" is a writer's feed; anything else names the publication.
	const channel = decodeEntities((xml.querySelector("channel > title") || {}).textContent || "");
	const publication = /^Stories by .+ on Medium$/i.test(channel) ? "" : channel.replace(/\s*-\s*Medium$/i, "").trim();
	const published = new Date(field(item, "pubDate"));
	return {
		kind: "web",
		source: "Medium",
		license: "",
		title: decodeEntities(field(item, "title")).trim() || "Medium story",
		description,
		url: /^https:\/\//.test(link) ? link : url,
		lang: "",
		image: (await imageAsDataURL(cover)) || cover,
		byline: decodeEntities(field(item, "creator", DC_NS)).trim(),
		publication,
		publishedAt: isNaN(published) ? "" : published.toISOString(),
		body,
	};
}

/**
 * The article on any other web page: its text (Readability), cover image,
 * where it's from, author and date. Throws ArticleError; a page with no
 * article on it (a home page, a shop) is a permanent one, so it stays a link.
 */
export async function fetchWeb({ url }, opts = {}) {
	if (opts.firecrawl && !mediumStory(url)) {
		try {
			opts.tried && opts.tried();
			return await webFromFirecrawl(url);
		} catch (e) {
			// No such page: the card stays a link. Anything else (credits low,
			// a site Firecrawl won't read, a hiccup): the free ways below.
			if (e.status === 404) throw new ArticleError("The page answered 404", true);
			if (!(e instanceof FirecrawlUnavailable) && e instanceof ArticleError && e.permanent) throw e;
		}
	}
	const medium = mediumStory(url);
	if (medium) {
		// Freedium first; if it's down, Medium's own feed (its latest stories),
		// then the Archive's copy of the page.
		try {
			return await fetchFreedium(medium);
		} catch (_) {}
		try {
			return await fetchMedium(medium);
		} catch (e) {
			if (!e.permanent) throw e;
			return articleFromPage(await fetchArchived(medium.url));
		}
	}
	let data;
	try {
		data = await fetchPage(url);
	} catch (e) {
		if (!e.blocked) throw e;
		// The site turned the server away (a bot check): the Archive's copy of the page.
		data = await fetchArchived(url);
	}
	return articleFromPage(data);
}

/** Absolute https addresses of the pictures in some HTML, in order, without repeats. */
function picturesIn(html, baseUrl) {
	const box = new DOMParser().parseFromString(html || "", "text/html");
	const out = [];
	for (const img of box.querySelectorAll("img")) {
		const raw = img.getAttribute("src") || img.getAttribute("data-src") || "";
		try {
			const src = new URL(raw, baseUrl).href;
			// Tracking pixels and icons aren't pictures anyone would pick.
			const w = Number(img.getAttribute("width")) || 0;
			if (/^https:\/\//.test(src) && !/\.svg(\?|$)|pixel|spacer|1x1/i.test(src) && !(w && w < 80) && !out.includes(src)) out.push(src);
		} catch (_) {}
	}
	return out.slice(0, 40);
}

const META_DATE = (m) => m["article:published_time"] || m.publishedTime || "";

/**
 * A page's main content as Firecrawl gives it, tidied for a note: spacer
 * and tracking pictures go, and tables used for layout (old sites put the
 * whole page in one) give way to what's in their cells. Tables of data stay.
 */
export function tidyPageHTML(html) {
	const box = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html").body.firstElementChild;
	box.querySelectorAll("img").forEach((img) => {
		const src = img.getAttribute("src") || "";
		const w = Number(img.getAttribute("width")) || 0;
		const h = Number(img.getAttribute("height")) || 0;
		if (/1x1|trans_|spacer|pixel|\/blank\./i.test(src) || (w && w <= 40) || (h && h <= 40)) img.remove();
	});
	const layout = (t) => {
		const cells = [...t.rows].flatMap((r) => [...r.cells]).filter((c) => c.textContent.trim());
		return !!t.querySelector("table") || cells.length < 2 || cells.some((c) => c.textContent.trim().length > 300 || c.querySelector("p, h1, h2, h3, ul, ol, blockquote"));
	};
	// Innermost first, so a layout table inside another unwraps cleanly.
	[...box.querySelectorAll("table")].reverse().forEach((t) => {
		if (!t.isConnected || !layout(t)) return;
		const cells = [...t.rows].flatMap((r) => [...r.cells]);
		t.replaceWith(...cells.flatMap((c) => [...c.childNodes, document.createElement("br")]));
	});
	return toParagraphs(box.innerHTML);
}

/**
 * Text written as lines with blank lines between them ("<br><br>", as old
 * pages do) made into paragraphs. Each run of breaks closes the paragraph
 * and opens the next; the HTML parser carries open <font> and <b> tags over
 * into the new one, the way a browser shows them.
 */
function toParagraphs(html) {
	if (!/<br\s*\/?>\s*<br/i.test(html)) return html;
	const doc = new DOMParser().parseFromString(`<p>${html.replace(/(?:<br\s*\/?>\s*){2,}/gi, "</p><p>")}</p>`, "text/html");
	doc.body.querySelectorAll("p").forEach((p) => {
		if (!p.textContent.trim() && !p.querySelector("img")) p.remove();
	});
	return doc.body.innerHTML;
}

/**
 * A page read by Firecrawl: an article (its text, with summary and tags) or,
 * for anything else, a webpage card (its main content and pictures, so its
 * cover can be changed). Throws FirecrawlUnavailable, or an Error with
 * `status`, for fetchWeb() to fall back on.
 */
async function webFromFirecrawl(url) {
	const data = await firecrawl(url, { formats: ["html"], json: "card" });
	const j = data.json || {};
	const m = data.metadata || {};
	const finalUrl = /^https?:/.test(data.url || "") ? data.url : url;
	const host = new URL(finalUrl).hostname.replace(/^www\./, "");
	const type = j.type === "article" ? "article" : "webpage";
	const html = tidyPageHTML(data.html);
	let body = trimLeftovers(articleHTMLToMarkdown(html, finalUrl).replace(/^(?:<br\s*\/?>\s*)+|(?:\s*<br\s*\/?>)+$/g, ""));
	const lead = splitByline(body);
	body = lead.body;
	if (type === "article" && body.length < 200) throw Object.assign(new Error("No article on the page"), { status: 0 });
	const abs = (v) => {
		try {
			return v ? new URL(v, finalUrl).href : "";
		} catch (_) {
			return "";
		}
	};
	const onPage = picturesIn(html, finalUrl);
	// The page's own cover first; the one the model names only if it's really on the page.
	const cover = [m.ogImage, m["og:image"], onPage.includes(abs(j.coverImage)) ? j.coverImage : ""].map(abs).find((v) => /^https:\/\//.test(v)) || "";
	const pictures = [...new Set([cover, ...onPage].filter(Boolean))];
	const description = (m.ogDescription || m.description || "").trim();
	const published = j.publishedAt || META_DATE(m) || lead.date || "";
	return {
		kind: "web",
		type,
		via: "firecrawl",
		source: (m.ogSiteName || m["og:site_name"] || "").trim() || host,
		license: "",
		title: (j.title || m.ogTitle || m.title || host).trim(),
		description: /\p{L}/u.test(description) ? description : "",
		summary: (j.summary || "").trim(),
		tags: Array.isArray(j.tags) ? j.tags : [],
		url: finalUrl,
		lang: (m.language || "").split(/[-_]/)[0].toLowerCase(),
		image: (await imageAsDataURL(cover)) || cover,
		pictures,
		byline: (j.author || m.author || m["article:author"] || lead.byline || "").trim(),
		publication: (j.publication || "").trim(),
		publishedAt: isNaN(Date.parse(published)) ? "" : published,
		// A webpage with no text of its own keeps its link as its text.
		body: body || null,
	};
}

/**
 * A page that isn't an article, as a webpage card for free: its title,
 * description and picture from its own tags, and the link as its text.
 */
async function webpageFromPage(data, doc) {
	const host = new URL(data.url).hostname.replace(/^www\./, "");
	let cover = "";
	try {
		const og = metaContent(doc, "og:image:secure_url", "og:image", "twitter:image", "twitter:image:src");
		if (og) cover = new URL(og, data.url).href;
	} catch (_) {}
	const description = metaContent(doc, "og:description", "description", "twitter:description");
	const canonical = metaContent(doc, "og:url");
	return {
		kind: "web",
		type: "webpage",
		via: "page",
		source: metaContent(doc, "og:site_name") || host,
		license: "",
		title: (metaContent(doc, "og:title", "twitter:title") || doc.title || host).trim(),
		description: /\p{L}/u.test(description) ? description : "",
		url: /^https?:/.test(canonical) ? canonical : data.url,
		lang: (doc.documentElement.lang || "").split(/[-_]/)[0].toLowerCase(),
		image: /^https:\/\//.test(cover) ? (await imageAsDataURL(cover)) || cover : "",
		pictures: picturesIn(doc.body ? doc.body.innerHTML : "", data.url).slice(0, 20),
		body: null,
	};
}

/** The article on a fetched page ({ url, html }), as fetchWeb() returns it. Throws ArticleError. */
async function articleFromPage(data) {
	const doc = new DOMParser().parseFromString(data.html, "text/html");
	const base = doc.createElement("base");
	base.href = data.url;
	doc.head.prepend(base);
	const host = new URL(data.url).hostname.replace(/^www\./, "");
	const platform = platformName(host, doc);
	const siteName = metaContent(doc, "og:site_name");
	const canonical = metaContent(doc, "og:url");
	let cover = "";
	try {
		const og = metaContent(doc, "og:image:secure_url", "og:image", "twitter:image", "twitter:image:src");
		if (og) cover = new URL(og, data.url).href;
	} catch (_) {}
	const published = metaContent(doc, "article:published_time");
	if (platform === "Substack") doc.querySelectorAll(SUBSTACK_CHROME).forEach((el) => el.remove());
	const { Readability } = await import("@mozilla/readability");
	// Readability takes the document apart; the webpage card needs it whole.
	const page = doc.cloneNode(true);
	// A site's home page ("/", "/en-US/") is a webpage, however much text it has.
	const path = new URL(data.url).pathname.split("/").filter(Boolean);
	if (!path.length || (path.length === 1 && /^[a-z]{2}(?:[-_][a-z]{2})?$/i.test(path[0]))) return webpageFromPage(data, page);
	const parsed = new Readability(doc, { charThreshold: 400 }).parse();
	if (!parsed || !parsed.content || (parsed.length || 0) < 400) return webpageFromPage(data, page);
	// An opening "By Jane Doe · March 3, 2024" line is the article's details, for pages that give few.
	const lead = splitByline(trimLeftovers(articleHTMLToMarkdown(parsed.content, data.url)));
	const body = lead.body;
	if (!body) throw new ArticleError("The article has no text", true);
	const description = (metaContent(doc, "og:description", "description") || parsed.excerpt || "").trim();
	return {
		kind: "web",
		type: "article",
		via: "page",
		source: platform || parsed.siteName || siteName || host,
		license: "",
		title: (parsed.title || metaContent(doc, "og:title") || host).trim(),
		description: /\p{L}/u.test(description) ? description : "", // some sites set "..."
		url: /^https?:/.test(canonical) ? canonical : data.url,
		lang: (parsed.lang || doc.documentElement.lang || "").split(/[-_]/)[0].toLowerCase(),
		// Kept in the note when the site lets us read it, so the card shows
		// offline; otherwise its address, which still shows while online.
		image: (await imageAsDataURL(cover)) || cover,
		byline: (parsed.byline || metaContent(doc, "author", "article:author") || lead.byline || "").trim(),
		publication: platform ? parsed.siteName || siteName : "",
		publishedAt: parsed.publishedTime || published || lead.date || "",
		body,
	};
}

/**
 * The card details behind a link from cardLink(). Throws ArticleError.
 * `opts.firecrawl`: the link may be read with Firecrawl; `opts.tried()` is
 * called when it is.
 */
export function fetchCard(link, opts = {}) {
	if (link.kind === "youtube") return fetchYouTube(link);
	if (link.kind === "github") return fetchGitHub(link);
	if (link.kind === "web") return fetchWeb(link, opts);
	return fetchWikipedia(link);
}
