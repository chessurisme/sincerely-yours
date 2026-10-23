// Medium stories, read from Medium's RSS feeds or a mirror.
import { trimLeftovers } from "../../utils/article-text.js";
import { imageAsDataURL } from "./image-data.js";
import { ArticleError, fetchPage } from "./page.js";
import { articleHTMLToMarkdown, decodeEntities, metaContent } from "./web.js";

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
export async function fetchFreedium({ url }) {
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
export async function fetchMedium({ id, feed, url }) {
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
