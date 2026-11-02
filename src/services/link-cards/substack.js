// Substack Notes: the short posts on substack.com/@name/note/c-123 (not a
// publication's articles, which are web articles). Read for free through
// /api/article: Substack's own JSON for the note first, and when that is
// turned away, the note's page, which carries the same JSON in its
// `window._preloads`, or at least its text in the page's description.
import { imageAsDataURL } from "./image-data.js";
import { ArticleError, fetchPage } from "./page.js";
import { decodeEntities } from "./web.js";
import { escapeMd } from "./wikipedia.js";

// substack.com/@name/note/c-123 and substack.com/note/c-123 (on www. or open.).
const NOTE_RE = /^https?:\/\/(?:(?:www|open)\.)?substack\.com\/(?:@([\w.-]+)\/)?note\/c-(\d+)(?=[/?#]|$)/i;

/** The Substack Note a URL is, as a card link, or null. */
export function substackNoteLinkOf(url) {
	const m = NOTE_RE.exec(url);
	return m ? { kind: "substack-note", handle: m[1] || "", id: m[2], url } : null;
}

/** The note's own object somewhere in Substack's JSON: the one with its id and its text. */
function findComment(v, id, depth = 0) {
	if (!v || typeof v !== "object" || depth > 8) return null;
	if (!Array.isArray(v) && String(v.id) === id && (typeof v.body === "string" || v.body_json)) return v;
	for (const x of Array.isArray(v) ? v : Object.values(v)) {
		const hit = findComment(x, id, depth + 1);
		if (hit) return hit;
	}
	return null;
}

/** Text with its marks (bold, italic, code, a link) as markdown. */
function markedText(node) {
	let t = escapeMd(node.text || "");
	if (!t.trim()) return t;
	for (const mark of node.marks || []) {
		const type = mark && mark.type;
		if (type === "bold" || type === "strong") t = `**${t}**`;
		else if (type === "italic" || type === "em") t = `*${t}*`;
		else if (type === "code") t = `\`${node.text}\``;
		else if (type === "strikethrough" || type === "strike") t = `~~${t}~~`;
		else if (type === "link" && /^https?:\/\//i.test((mark.attrs && mark.attrs.href) || "")) t = `[${t}](<${mark.attrs.href}>)`;
	}
	return t;
}

/** What's inside a block, as one line of markdown. */
function inline(nodes) {
	return (nodes || [])
		.map((n) => {
			if (!n) return "";
			if (n.type === "text") return markedText(n);
			if (n.type === "hard_break" || n.type === "hardBreak") return "\\\n";
			// @someone, or any other inline piece that carries a name.
			const label = n.attrs && (n.attrs.label || n.attrs.name);
			if (n.type === "mention" || n.type === "substack_mention") return label ? escapeMd(`@${String(label).replace(/^@/, "")}`) : "";
			return n.content ? inline(n.content) : "";
		})
		.join("");
}

/** Substack's rich text for a note (a ProseMirror document) as markdown. */
export function noteJsonToMarkdown(doc) {
	const block = (n) => {
		if (!n) return "";
		const kids = n.content || [];
		switch (n.type) {
			case "doc":
				return kids.map((k) => block(k)).filter(Boolean).join("\n\n");
			case "paragraph":
				return inline(kids);
			case "heading":
				return `${"#".repeat(Math.min(6, Math.max(1, (n.attrs && n.attrs.level) || 2)))} ${inline(kids)}`;
			case "blockquote":
				return kids.map((k) => block(k)).filter(Boolean).join("\n\n").split("\n").map((l) => `> ${l}`).join("\n");
			case "bullet_list":
			case "bulletList":
			case "ordered_list":
			case "orderedList": {
				const ordered = /ordered/.test(n.type);
				return kids
					.map((li, i) => {
						const mark = ordered ? `${i + 1}. ` : "- ";
						const text = (li.content || []).map((k) => block(k)).filter(Boolean).join("\n");
						return mark + text.split("\n").join(`\n${" ".repeat(mark.length)}`);
					})
					.join("\n");
			}
			case "horizontal_rule":
			case "horizontalRule":
				return "---";
			default:
				return kids.length ? kids.map((k) => block(k)).filter(Boolean).join("\n\n") : inline([n]);
		}
	};
	return doc && typeof doc === "object" ? block(doc).trim() : "";
}

/** Plain text as markdown: each line kept, nothing read as markup. */
function plainToMarkdown(text) {
	return (text || "")
		.split(/\n{2,}/)
		.map((p) => p.split("\n").map(escapeMd).join("\\\n"))
		.filter((p) => p.trim())
		.join("\n\n");
}

/** A picture on Substack's CDN, at most `w` wide (Substack resizes its own pictures). */
export function substackImage(src, w = 800) {
	if (!/^https:\/\//i.test(src || "")) return "";
	if (/^https:\/\/substackcdn\.com\/image\/fetch\//i.test(src)) return src;
	return `https://substackcdn.com/image/fetch/w_${w},c_limit,f_auto,q_auto:good,fl_progressive:steep/${encodeURIComponent(src)}`;
}

/** The pictures and links a note carries, from its attachments. */
function attachmentsOf(c) {
	const images = [];
	const links = [];
	for (const a of Array.isArray(c.attachments) ? c.attachments : []) {
		if (!a || typeof a !== "object") continue;
		const src = a.imageUrl || a.image_url || (a.type === "image" && a.url) || "";
		if ((a.type === "image" || !a.type) && /^https:\/\//i.test(src)) {
			images.push({ src, width: Number(a.imageWidth || a.width) || 0, height: Number(a.imageHeight || a.height) || 0 });
			continue;
		}
		// A link to a page, or a Substack post: its name and where it goes.
		const meta = a.linkMetadata || a.link_metadata || {};
		const post = a.post || {};
		const url = meta.url || a.url || post.canonical_url || "";
		const title = meta.title || post.title || "";
		if (/^https?:\/\//i.test(url)) links.push({ url, title: String(title || url).trim(), image: meta.image || post.cover_image || "" });
	}
	return { images, links };
}

/** Substack's JSON hidden in a note's page (`window._preloads = JSON.parse("…")`), or null. */
function preloads(html) {
	const m = /window\._preloads\s*=\s*JSON\.parse\(("(?:[^"\\]|\\.)*")\)/.exec(html || "");
	if (!m) return null;
	try {
		return JSON.parse(JSON.parse(m[1]));
	} catch (_) {
		return null;
	}
}

function metaContent(doc, key) {
	const el = doc.querySelector(`meta[property="${key}"], meta[name="${key}"]`);
	return el ? decodeEntities(el.getAttribute("content") || "").trim() : "";
}

/** The note's first words, for its title until Gemini (or the user) names it. */
function firstWords(text, max = 80) {
	const line = (text || "").split(/\n/).map((l) => l.trim()).find(Boolean) || "";
	if (line.length <= max) return line;
	const cut = line.slice(0, max);
	return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.6)).replace(/[\s,.;:!?-]+$/, "")}…`;
}

/** Markdown back to plain words, for the description and the title. */
function plainWords(md) {
	return md
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\\\n/g, "\n")
		.replace(/\\([!-/:-@[-`{-~])/g, "$1")
		.replace(/[*_`~]+/g, "")
		.replace(/^\s*(?:>|#{1,6})\s?/gm, "")
		.trim();
}

/**
 * A Substack Note as a substack-note card: its text, pictures, author and
 * date, with the text as the note's body so the reader shows it (and it
 * can be highlighted); the pictures show there as a carousel. Throws ArticleError.
 */
export async function fetchSubstackNote(link) {
	const noteUrl = link.handle ? `https://substack.com/@${link.handle}/note/c-${link.id}` : `https://substack.com/note/c-${link.id}`;
	let c = null;
	let page = null;
	try {
		const data = await fetchPage(`https://substack.com/api/v1/reader/comment/${link.id}`);
		c = findComment(JSON.parse(data.html), link.id);
	} catch (_) {
		// Turned away, changed or unreadable: the page says whether the note is there.
	}
	if (!c) {
		// Substack's API said no (it turns some servers away): the page itself.
		try {
			const data = await fetchPage(noteUrl);
			c = findComment(preloads(data.html), link.id);
			if (!c) page = new DOMParser().parseFromString(data.html, "text/html");
		} catch (e) {
			if (e instanceof ArticleError) throw e.permanent && !e.blocked ? new ArticleError("That note isn't there", true) : e;
			throw new ArticleError("Could not reach Substack", false);
		}
	}

	let md = "";
	let name = "";
	let handle = link.handle;
	let photo = "";
	let date = "";
	let images = [];
	let links = [];
	const counts = {};
	if (c) {
		md = noteJsonToMarkdown(c.body_json) || plainToMarkdown(c.body);
		name = String(c.name || (c.user && c.user.name) || "").trim();
		handle = String(c.handle || (c.user && c.user.handle) || handle || "").trim();
		photo = c.photo_url || (c.user && c.user.photo_url) || "";
		date = c.date || c.created_at || "";
		({ images, links } = attachmentsOf(c));
		for (const [k, from] of [["likes", "reaction_count"], ["restacks", "restacks"], ["replies", "children_count"]]) if (Number.isFinite(c[from])) counts[k] = c[from];
	} else {
		// Only the page's description is left: the note's words, without its pictures.
		const text = metaContent(page, "og:description") || metaContent(page, "description");
		md = plainToMarkdown(text);
		// "Jane Doe (@jane)", "Jane Doe on Substack" or "Note by Jane Doe".
		const t = metaContent(page, "og:title").replace(/\s*[|–-]\s*Substack$/i, "");
		const who = /^(?:Note by\s+)?(.+?)\s*(?:\(@([\w.-]+)\))?\s*(?:on Substack)?(?::.*)?$/i.exec(t) || [];
		name = (who[1] || "").trim();
		handle ||= who[2] || "";
		date = metaContent(page, "article:published_time");
	}
	if (!md && !images.length) throw new ArticleError("That note couldn't be read", true);

	const text = plainWords(md);
	const author = name || (handle ? `@${handle}` : "");
	// The pictures stay out of the body: the reader shows them as a carousel.
	const body = [md, ...links.map((l) => `[${escapeMd(l.title)}](<${l.url}>)`)].filter(Boolean).join("\n\n");
	const lead = images[0] ? substackImage(images[0].src, 600) : "";
	return {
		kind: "substack-note",
		type: "substack-note",
		via: c ? "api" : "page",
		provider: handle ? `@${handle}` : "Substack",
		source: "Substack",
		license: "",
		title: firstWords(text) || (author ? `Note by ${author}` : "Substack Note"),
		description: text.replace(/\s+/g, " ").slice(0, 600),
		url: noteUrl,
		image: lead ? (await imageAsDataURL(lead)) || lead : "",
		byline: author,
		publishedAt: isNaN(Date.parse(date)) ? "" : date,
		post: {
			author: name,
			handle,
			photo: /^https:\/\//i.test(photo) ? photo : "",
			text: md,
			images: images.slice(0, 20).map((p) => ({ src: substackImage(p.src, 1456), width: p.width, height: p.height })),
			links: links.slice(0, 10),
			...counts,
		},
		body,
	};
}
