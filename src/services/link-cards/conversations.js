// AI chats and Reddit threads, as cards of messages.
import { withoutFluff } from "../../models/summary.js";
import { trimLeftovers } from "../../utils/article-text.js";
import { chatMessages, chatTitle } from "./chat.js";
import { firecrawl } from "./firecrawl.js";
import { imageAsDataURL } from "./image-data.js";
import { ArticleError, fetchPage } from "./page.js";
import { articleHTMLToMarkdown, decodeEntities } from "./article-html.js";
import { fetchWeb } from "./web.js";
import { escapeMd } from "./wikipedia.js";

/** Markdown without the line breaks ("<br />", "\") a message can start or end with. */
function noEdgeBreaks(md) {
	return md.replace(/^(?:\s*(?:<br\s*\/?>|\\)\s*)+|(?:\s*(?:<br\s*\/?>|\\))+\s*$/g, "").trim();
}

/** A conversation as plain markdown, for search, copying and export: "**You**", then each turn. */
function transcript(messages, names) {
	return messages.map((m) => `**${escapeMd(names(m))}**\n\n${m.text}`).join("\n\n---\n\n");
}

/**
 * A shared AI chat, read with Firecrawl, as an ai-chat card: its messages
 * (chat.messages, shown as bubbles), a summary and tags. A link that may
 * not use Firecrawl (saved before it, or out of tries) becomes a webpage
 * card for free instead. Throws ArticleError.
 */
export async function fetchChat(link, opts = {}) {
	if (!opts.firecrawl) return fetchWeb({ url: link.url });
	let data;
	try {
		opts.tried && opts.tried();
		data = await firecrawl(link.url, { formats: ["html"], json: "summary" });
	} catch (e) {
		if (e.status === 404) throw new ArticleError("That chat isn't there", true);
		// Credits low, busy or a hiccup: try again later (tries are counted).
		throw new ArticleError(e.message || "Could not read the chat", false);
	}
	const url = /^https?:/.test(data.url || "") ? data.url : link.url;
	const messages = chatMessages(data.html, link.provider)
		.map((m) => ({ role: m.role, text: noEdgeBreaks(trimLeftovers(articleHTMLToMarkdown(m.html, url))) }))
		.filter((m) => m.text);
	// A private chat shows a sign-in page instead.
	if (!messages.length) throw new ArticleError("That chat isn't shared publicly", true);
	const j = data.json || {};
	const m = data.metadata || {};
	const firstAsk = (messages.find((x) => x.role === "user") || messages[0]).text.replace(/[*_`#>\\[\]()!]/g, "").replace(/\s+/g, " ").trim();
	return {
		kind: "ai-chat",
		type: "ai-chat",
		via: "firecrawl",
		provider: link.name,
		source: link.name,
		license: "",
		title: chatTitle(m.ogTitle || m.title, link.provider) || (j.title || "").trim() || firstAsk.slice(0, 80) || `${link.name} chat`,
		description: firstAsk,
		summary: withoutFluff(j.summary),
		tags: Array.isArray(j.tags) ? j.tags : [],
		url: link.url,
		lang: (m.language || "").split(/[-_]/)[0].toLowerCase(),
		image: "",
		chat: { provider: link.provider, messages },
		body: transcript(messages, (x) => (x.role === "user" ? "You" : link.name)),
	};
}

/** A Reddit post's own text from a feed entry's HTML: what's in Reddit's "md" box, without the "submitted by" line. */
function redditEntryHTML(html) {
	const box = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html").body.firstElementChild;
	const md = box.querySelector(".md");
	if (md) return md.innerHTML;
	// Link posts have no text: their picture (if any), not the table around it.
	const img = box.querySelector("img");
	return img ? img.outerHTML : "";
}

/**
 * A Reddit post as a reddit card, for free: Reddit's feed for the post has
 * it and its top comments (Reddit turns servers away from everything else).
 * When the feed can't be read, Reddit's oEmbed still gives its title and
 * community. Throws ArticleError.
 */
export async function fetchReddit(link) {
	const postUrl = link.subreddit ? `https://www.reddit.com/r/${link.subreddit}/comments/${link.id}/` : `https://www.reddit.com/comments/${link.id}/`;
	const messages = [];
	let title = "";
	let subreddit = link.subreddit;
	let author = "";
	let image = "";
	let posted = "";
	try {
		const data = await fetchPage(`${postUrl}.rss?limit=25`);
		const xml = new DOMParser().parseFromString(data.html, "application/xml");
		if (xml.querySelector("parsererror")) throw new ArticleError("Reddit's feed couldn't be read", false);
		const field = (el, name) => ((el.getElementsByTagName(name)[0] || {}).textContent || "").trim();
		const entries = [...xml.getElementsByTagName("entry")];
		entries.forEach((e, i) => {
			const who = field(e, "name").replace(/^\/?u\//, "");
			const content = (e.getElementsByTagName("content")[0] || {}).textContent || "";
			const text = noEdgeBreaks(trimLeftovers(articleHTMLToMarkdown(redditEntryHTML(content), postUrl)));
			if (i === 0) {
				title = decodeEntities(field(e, "title"));
				author = who;
				posted = field(e, "published") || field(e, "updated");
				const thumb = e.getElementsByTagName("media:thumbnail")[0];
				image = (thumb && thumb.getAttribute("url")) || "";
				subreddit ||= (field(e, "category") || "").replace(/^r\//, "") || ((e.getElementsByTagName("category")[0] || { getAttribute: () => "" }).getAttribute("term") || "");
			}
			if (text || i === 0) messages.push({ role: i === 0 ? "op" : "comment", author: who, text: text || "" });
		});
		if (!entries.length) throw new ArticleError("No such post", true);
	} catch (e) {
		if (e.permanent) throw e;
		// Feed unavailable (Reddit rate limits servers): the post's title and community from oEmbed.
		let o;
		try {
			const res = await fetch(`https://www.reddit.com/oembed?url=${encodeURIComponent(postUrl)}`);
			if (res.status === 404 || res.status === 400) throw new ArticleError("No such post", true);
			if (!res.ok) throw new ArticleError(`Reddit answered ${res.status}`, false);
			o = await res.json();
		} catch (e2) {
			if (e2 instanceof ArticleError) throw e2;
			throw new ArticleError("Could not reach Reddit", false);
		}
		title = o.title || "";
		author = o.author_name || "";
		subreddit ||= (/reddit\.com\/r\/(\w+)/.exec(o.html || "") || [])[1] || "";
	}
	if (!title) throw new ArticleError("No such post", true);
	const op = messages[0];
	const plain = ((op && op.text) || "").replace(/[*_`#>\\[\]()!]/g, "").replace(/\s+/g, " ").trim();
	return {
		kind: "reddit",
		type: "reddit",
		via: "page",
		provider: subreddit ? `r/${subreddit}` : "Reddit",
		source: "Reddit",
		license: "",
		title,
		description: plain,
		url: postUrl,
		image: /^https:\/\//.test(image) ? (await imageAsDataURL(image)) || image : "",
		byline: author ? `u/${author}` : "",
		publishedAt: isNaN(Date.parse(posted)) ? "" : posted,
		thread: { subreddit, author, messages },
		body: messages.length ? transcript(messages, (x) => (x.author ? `u/${x.author}` : "Reddit")) : null,
	};
}
