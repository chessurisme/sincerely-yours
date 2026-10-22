// Link cards. A note whose whole body is one link becomes a card for what's
// behind it:
//   - Wikipedia: the article — text, every picture with its caption, and the
//     description (CC BY-SA, credited).
//   - YouTube: the video — title, channel, thumbnail; it plays in the reader.
//   - GitHub: the repository — its README, stars, forks, language, licence.
//   - Any other page: the article on it (Readability) — text, cover image,
//     author and date. Pages that aren't articles stay a plain link.
// Wikipedia, YouTube and GitHub are asked straight from the browser (they
// allow it); other pages go through /api/article, since sites don't let a
// browser read them from another origin. Everything is kept in the note, so
// the card works offline and syncs like any other note.
import { DOMParser as PMDOMParser } from "prosemirror-model";
import { fileToDataURL } from "./image-compress.js";
import { schema, serializeMarkdown } from "./editor-markdown.js";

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
	return { wikipedia: "Wikipedia", youtube: "YouTube", github: "GitHub" }[link.kind] || link.host;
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
function articleHTMLToMarkdown(html, baseUrl) {
	const box = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html").body.firstElementChild;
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
 * The article on any other web page: its text (Readability), cover image,
 * where it's from, author and date. Throws ArticleError; a page with no
 * article on it (a home page, a shop) is a permanent one, so it stays a link.
 */
export async function fetchWeb({ url }) {
	let data;
	try {
		const res = await fetch("/api/article", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url }),
		});
		// 400 / 404 / 415: no such page, or not a web page; anything else: try again later.
		if (!res.ok) throw new ArticleError(`The page answered ${res.status}`, [400, 404, 413, 415].includes(res.status));
		data = await res.json();
	} catch (e) {
		if (e instanceof ArticleError) throw e;
		throw new ArticleError("Could not reach the page", false);
	}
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
	const { Readability } = await import("@mozilla/readability");
	const parsed = new Readability(doc, { charThreshold: 400 }).parse();
	if (!parsed || !parsed.content || (parsed.length || 0) < 400) throw new ArticleError("There's no article on that page", true);
	const body = articleHTMLToMarkdown(parsed.content, data.url);
	if (!body) throw new ArticleError("The article has no text", true);
	const description = (metaContent(doc, "og:description", "description") || parsed.excerpt || "").trim();
	return {
		kind: "web",
		source: platform || parsed.siteName || siteName || host,
		license: "",
		title: (parsed.title || metaContent(doc, "og:title") || host).trim(),
		description: /\p{L}/u.test(description) ? description : "", // some sites set "..."
		url: /^https?:/.test(canonical) ? canonical : data.url,
		lang: (parsed.lang || doc.documentElement.lang || "").split(/[-_]/)[0].toLowerCase(),
		// Kept in the note when the site lets us read it, so the card shows
		// offline; otherwise its address, which still shows while online.
		image: (await imageAsDataURL(cover)) || cover,
		byline: (parsed.byline || metaContent(doc, "author", "article:author") || "").trim(),
		publication: platform ? parsed.siteName || siteName : "",
		publishedAt: parsed.publishedTime || published || "",
		body,
	};
}

/** The card details behind a link from cardLink(). Throws ArticleError. */
export function fetchCard(link) {
	if (link.kind === "youtube") return fetchYouTube(link);
	if (link.kind === "github") return fetchGitHub(link);
	if (link.kind === "web") return fetchWeb(link);
	return fetchWikipedia(link);
}
