// Social posts the browser extension saves (extension/): a post from
// Instagram, Facebook, Mastodon, Bluesky, X, Threads, LinkedIn, TikTok or
// Tumblr becomes a card like a Substack Note's, with the site's own color
// along its top. Each site is a card type of its own ("instagram-post"), so
// the search finds them with type:instagram-post (or type:instagram).
//
// A post's pictures (and a video's thumbnail) are kept in the note as files:
// the sites' picture addresses stop working after a while. A video itself is
// not kept: its card shows the thumbnail, and playing it opens the post on
// its site.
import { escapeMd } from "../services/link-cards/wikipedia.js";

/** The sites, by the name the extension sends: their name, card type and where their posts live. */
export const SOCIAL = {
	instagram: { name: "Instagram", type: "instagram-post", hosts: /^(?:www\.)?instagram\.com$/ },
	facebook: { name: "Facebook", type: "facebook-post", hosts: /^(?:(?:www|m|web)\.)?facebook\.com$|^fb\.watch$/ },
	// Mastodon is many servers, each at its own address.
	mastodon: { name: "Mastodon", type: "mastodon-post", hosts: /^[a-z0-9.-]+\.[a-z]{2,}$/i },
	bluesky: { name: "Bluesky", type: "bluesky-post", hosts: /^bsky\.app$/ },
	x: { name: "X", type: "x-post", hosts: /^(?:(?:www|mobile)\.)?(?:x|twitter)\.com$/ },
	threads: { name: "Threads", type: "threads-post", hosts: /^(?:www\.)?threads\.(?:net|com)$/ },
	linkedin: { name: "LinkedIn", type: "linkedin-post", hosts: /^(?:www\.)?linkedin\.com$/ },
	tiktok: { name: "TikTok", type: "tiktok-post", hosts: /^(?:www\.|m\.)?tiktok\.com$/ },
	tumblr: { name: "Tumblr", type: "tumblr-post", hosts: /^(?:www\.)?tumblr\.com$|^[\w-]+\.tumblr\.com$/ },
};

export const SOCIAL_TYPES = Object.values(SOCIAL).map((s) => s.type);

/** The site a card type is from ("x-post" → "x"), or "". */
export function platformOfType(type) {
	return Object.keys(SOCIAL).find((k) => SOCIAL[k].type === type) || "";
}

/** A social post's card: its words, pictures and author kept in `post`. */
export function isSocialPost(n) {
	return !!(n && n.article && SOCIAL_TYPES.includes(n.article.type) && n.article.post && typeof n.article.post === "object");
}

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * What the extension said about a post, checked: { platform, url, author,
 * handle, text, publishedAt, video, roles }, or null when it isn't a post
 * from one of the sites. `roles` says what each file sent along is: a
 * "picture" or the video's "thumbnail".
 */
export function socialPostOf(card) {
	if (!card || card.from !== "social" || !Object.hasOwn(SOCIAL, card.platform)) return null;
	let url;
	try {
		url = new URL(card.url);
	} catch (_) {
		return null;
	}
	if (url.protocol !== "https:" || !SOCIAL[card.platform].hosts.test(url.hostname)) return null;
	const date = str(card.publishedAt, 40);
	return {
		platform: card.platform,
		url: url.href,
		author: str(card.author, 120),
		handle: str(card.handle, 120).replace(/^@/, "").replace(/[^\w.@-]/g, ""),
		text: str(card.text, 8000),
		publishedAt: date && !isNaN(Date.parse(date)) ? new Date(date).toISOString() : "",
		video: card.video === true,
		roles: Array.isArray(card.roles) ? card.roles.slice(0, 40).map((r) => (r === "thumbnail" ? "thumbnail" : "picture")) : [],
	};
}

/** Plain words as markdown: each line kept, nothing read as markup. */
export function plainToMarkdown(text) {
	return (text || "")
		.replace(/\r\n?/g, "\n")
		.split(/\n{2,}/)
		.map((p) =>
			p
				.split("\n")
				.map((l) => escapeMd(l.trim()))
				.filter(Boolean)
				.join("\\\n"),
		)
		.filter(Boolean)
		.join("\n\n");
}

/** The card's title: the post's first words (its hashtags left off the end), or who posted it. */
export function socialTitle(post) {
	const name = SOCIAL[post.platform].name;
	const line = (post.text || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
	const words = line.replace(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u, "").trim();
	if (words) return words.length > 100 ? `${words.slice(0, 99).replace(/\s+\S*$/, "")}…` : words;
	const who = post.handle ? `@${post.handle}` : post.author;
	return who ? `${who} on ${name}` : `${name} post`;
}

/**
 * The article of a social post's card, from the post and the files that came
 * with it (`metas`, in the order sent; their roles in post.roles).
 */
export function socialArticle(post, metas, now) {
	const site = SOCIAL[post.platform];
	const pictures = [];
	let thumbnail = null;
	metas.forEach((m, i) => {
		if (!m || m.kind !== "image") return;
		if (post.roles[i] === "thumbnail" && !thumbnail) thumbnail = m;
		else pictures.push(m);
	});
	// A video whose thumbnail didn't come: its first picture stands in.
	if (post.video && !thumbnail && pictures.length) thumbnail = pictures.shift();
	const md = plainToMarkdown(post.text);
	return {
		kind: site.type,
		type: site.type,
		via: "page",
		source: site.name,
		provider: post.handle ? `@${post.handle}` : site.name,
		license: "",
		title: socialTitle(post),
		description: post.text.replace(/\s+/g, " ").slice(0, 600),
		url: post.url,
		link: post.url,
		image: "",
		byline: post.author || (post.handle ? `@${post.handle}` : ""),
		publishedAt: post.publishedAt,
		fetchedAt: now,
		post: {
			platform: post.platform,
			author: post.author,
			handle: post.handle,
			text: md,
			images: pictures.slice(0, 20).map((m) => ({ fileId: m.id, width: m.w || 0, height: m.h || 0 })),
			...(post.video ? { video: { fileId: thumbnail ? thumbnail.id : "", width: (thumbnail && thumbnail.w) || 0, height: (thumbnail && thumbnail.h) || 0 } } : {}),
		},
	};
}
