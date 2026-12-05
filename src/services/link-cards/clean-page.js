// A page's main content, without the page around it.
//
// Firecrawl (or the server) hands over the page as the site sent it; Defuddle
// (the library behind Obsidian's Web Clipper) finds the article in it. Then
// cleanContent() takes out what both can leave behind: ads, "read next" and
// "related" lists, share and subscribe boxes, the site's header and footer,
// and lines like "Advertisement" or "Skip to content".
import { withWidth } from "../../utils/picture-width.js";

/**
 * The article Defuddle finds on a page: { content (HTML), title, author,
 * published, image, site, language, description, words }, or null. Nothing is
 * fetched: Defuddle only reads the HTML it's given.
 */
export async function defuddle(html, url) {
	if (!html) return null;
	try {
		const { default: Defuddle } = await import("defuddle");
		const doc = new DOMParser().parseFromString(html, "text/html");
		const base = doc.createElement("base");
		base.href = url;
		doc.head.prepend(base);
		keepPictureWidths(doc);
		const shared = sharedNotes(doc);
		const r = new Defuddle(doc, { url, useAsync: false, includeReplies: false }).parse();
		if (!r || !r.content) return null;
		return {
			content: shared ? linkSharedNotes(r.content, shared) : r.content,
			title: (r.title || "").trim(),
			author: (r.author || "").trim(),
			published: r.published && !isNaN(Date.parse(r.published)) ? r.published : "",
			image: r.image || "",
			site: (r.site || "").trim(),
			language: (r.language || "").split(/[-_]/)[0].toLowerCase(),
			description: (r.description || "").trim(),
			words: r.wordCount || 0,
		};
	} catch (_) {
		return null;
	}
}

// Defuddle takes off inline styles, and with them the size a site sets on a
// picture; a pixel width stays on the picture's address (utils/picture-width.js).
function keepPictureWidths(doc) {
	doc.querySelectorAll("img[src][style]").forEach((img) => {
		const width = /^([\d.]+)px$/.exec(img.style.width)?.[1];
		const src = img.getAttribute("src");
		if (Number(width) >= 1 && !src.startsWith("data:")) img.setAttribute("src", withWidth(src, Math.round(width)));
	});
}

const NOTE_MARK = /^[[(]?(\d{1,4})[\])]?$/;
const HEADING = /^H[1-6]$/;

/** The list that `el` (a heading, or a box around the list) starts, if any. */
function listAfter(el) {
	if (!el || el.closest("li")) return null;
	const inside = (box) => (box.matches("ol, ul") ? box : box.querySelector("ol, ul"));
	if (!HEADING.test(el.tagName)) return inside(el);
	for (let next = el.nextElementSibling; next && !HEADING.test(next.tagName); next = next.nextElementSibling) {
		const list = inside(next);
		if (list) return list;
	}
	return null;
}

// Some sites point every footnote mark at one "References" heading, and keep
// the list outside the article, where Defuddle leaves it. Taken before Defuddle
// reads the page: the marks' shared address, and a copy of the list.
function sharedNotes(doc) {
	const marks = [...doc.querySelectorAll('sup a[href^="#"]')].filter((a) => NOTE_MARK.test(a.textContent.trim()));
	for (const href of new Set(marks.map((a) => a.getAttribute("href")))) {
		const list = listAfter(doc.getElementById(href.slice(1)));
		if (list) return { href, list: list.cloneNode(true) };
	}
	return null;
}

// The list back in the article, in the shape Defuddle gives footnotes: each
// mark links to its own note (`#fn:2` in a `#footnotes` box).
function linkSharedNotes(html, { href, list }) {
	const box = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html").body.firstElementChild;
	const items = [...list.children].filter((el) => el.matches("li"));
	const marks = [...box.querySelectorAll("sup a[href]")].filter((a) => a.getAttribute("href").endsWith(href));
	let linked = false;
	marks.forEach((a) => {
		const n = NOTE_MARK.exec(a.textContent.trim())?.[1];
		if (!items[n - 1]) return;
		a.setAttribute("href", `#fn:${n}`);
		linked = true;
	});
	if (!linked) return html;
	const already = [...box.querySelectorAll("ol, ul")].find((el) => said(el) === said(list));
	const notes = box.ownerDocument.createElement("div");
	notes.id = "footnotes";
	const ol = box.ownerDocument.createElement("ol");
	items.forEach((li, i) => {
		li.id = `fn:${i + 1}`;
		ol.append(li);
	});
	notes.append(ol);
	if (already) already.replaceWith(notes);
	else box.append(notes);
	return box.innerHTML;
}

// The page's own parts, never its article.
const CHROME = [
	"script", "style", "noscript", "template", "iframe", "form", "button", "input", "select", "textarea",
	"nav", "header", "footer", "aside", "dialog",
	"[role=navigation]", "[role=banner]", "[role=contentinfo]", "[role=complementary]", "[role=dialog]", "[aria-hidden=true]",
	"[hidden]", "ins.adsbygoogle", "[data-ad]", "[data-ad-slot]", "[data-testid*=ad-]",
].join(", ");

// A class or id that names one of those parts, as a whole word ("post-share",
// "related_articles"), so "header" or "loaded" or "shadow" don't count.
const CHROME_NAME = /(?:^|[\s_-])(?:ads?|adv|advert\w*|ad-?slot|ad-?unit|ad-?container|sponsor\w*|promo\w*|newsletter|subscribe|subscription|signup|paywall|related|recommend\w*|read-?next|up-?next|more-?(?:stories|articles|posts|from)|next-?(?:article|post|story)|prev-?(?:article|post|story)|you-?may-?(?:also-?)?like|trending|popular|most-?read|share|sharing|social|follow-?us|cookie\w*|consent|gdpr|ccpa|onetrust|cookiebot|cybotcookiebot|didomi|usercentrics|truste|osano|cmp|qc-?cmp\d*|sp_message\w*|privacy-?(?:banner|notice|bar|policy|settings|links?)|legal|terms(?:-?(?:of-?(?:use|service)|and-?conditions|links?))?|copyright|comments?|disqus|breadcrumbs?|popup|modal|byline-?share|outbrain|taboola|zergnet|author-?bio|tags?-?list)(?:[\s_-]|$)/i;

// The site's small print: cookie notices, privacy and terms links, copyright
// lines. A short line (LEGAL_LINE), or a paragraph about cookies and consent
// (COOKIE_NOTICE), never an article's own sentence about them.
const LEGAL_WORD = String.raw`privacy(?: policy| notice)?|terms(?: of (?:use|service))?|cookies?(?: policy| settings)?|legal|contact(?: us)?|about(?: us)?|sitemap|accessibility|careers|advertise(?: with us)?|help|do not sell my (?:personal )?info(?:rmation)?`;
const LEGAL_LINE = new RegExp(
	String.raw`^(?:privacy(?: policy| notice| statement| settings| preferences| center| choices)?|your privacy (?:choices|rights)|cookies?(?: policy| notice| settings| preferences| statement| consent)?|manage (?:cookies|consent|preferences|my cookies)|cookies? and privacy(?: settings)?|accept(?: all)?(?: cookies)?|reject(?: all)?(?: cookies)?|decline(?: all)?|allow(?: all)?(?: cookies)?|necessary cookies only|terms(?: of (?:use|service|sale))?|terms (?:and|&) conditions|terms,? privacy(?: (?:and|&) cookies)?|legal(?: notices?| information)?|imprint|impressum|accessibility statement|do not sell(?: or share)? my personal information|(?:©|\(c\)|copyright ©?)\s*\d{4}.*|all rights reserved.*|(?:${LEGAL_WORD})(?:\s*[|·•,/–-]\s*(?:${LEGAL_WORD}))+)[:.!]?$`,
	"i",
);
const COOKIE_NOTICE = /\b(?:we|this (?:site|website)|our (?:site|website|partners))\b[^.]{0,80}\b(?:use|uses|store|collect)\b[^.]{0,40}\bcookies?\b|\bby (?:continuing|clicking|using)\b[^.]{0,120}\b(?:cookies?|privacy policy|terms of (?:use|service))\b|\b(?:accept|consent to) (?:the use of |our )?cookies\b/i;

/** A line of the site's small print: privacy, terms, cookies, copyright. */
export function isLegal(t) {
	return (t.length < 160 && LEGAL_LINE.test(t)) || (t.length < 600 && COOKIE_NOTICE.test(t));
}

// Headings that start the page's own lists after the article.
const AFTER_HEADING = /^(?:related(?: articles| stories| posts| content| reading)?|read (?:next|more|also)|more (?:from|on|in|like this|stories|articles|to read|news)\b.*|up next|next (?:article|story|post)|you (?:may|might) (?:also )?(?:like|enjoy)|recommended(?: for you| reading| articles)?|popular(?: now| posts| stories)?|trending(?: now)?|most (?:read|popular)|keep reading|also on .+|further reading|latest (?:news|stories|posts|articles)|comments?|leave a (?:reply|comment)|share this(?: article| story| post)?|about the author|sign up for .+|subscribe to .+|newsletter|follow topics and authors\b.*|loading comments.*)[:.!]?$/i;

// Whole lines that are the page talking, not the article.
const JUNK_LINE = /^(?:advertisement|advertisment|sponsored(?: content)?|ad|ads|skip to (?:main )?content|skip (?:ad|advertisement)|scroll to continue(?: with content)?|continue reading(?: below| the main story)?|story continues below(?: advertisement)?|article continues below(?: advertisement)?|read more|read the full (?:story|article)|click here to .+|tap here to .+|share(?: this)?(?: article| story| post)?|share on (?:facebook|twitter|x|linkedin|whatsapp|email)|tweet|pin it|email|print|copy link|link copied|copied|follow us(?: on .+)?|subscribe(?: now| today| for free)?|sign up(?: now| for free| for our newsletter)?|sign in|log in|already a subscriber\??.*|get the (?:app|newsletter)|download the app|listen to (?:this )?(?:article|story)|\d+ min(?:ute)?s? (?:read|listen)|loading\.*|image|photo|video|play video|watch|getty images|shutterstock|accept(?: all)? cookies|we use cookies.*|this site uses cookies.*|related(?: articles| stories)?|recommended|trending|back to top|top of page|comments?|\d+ comments?|leave a comment|view comments|show comments|no comments yet)[:.!]?$/i;

/** Text without its marks, spaces folded: what a line says. */
function said(el) {
	return el.textContent.replace(/[​ ]/g, " ").replace(/\s+/g, " ").replace(/^[\s|·•›»→—–-]+|[\s|·•›»→—–-]+$/g, "").trim();
}

const BLOCK = "p, div, ul, ol, h1, h2, h3, h4, h5, h6, figure, table, blockquote, pre, section, article";

/** A box's own words before its first block inside ("<div><b>Follow us</b> on…<ul>"). */
function leadText(el) {
	let text = "";
	for (const node of el.childNodes) {
		if (node.nodeType === 1 && node.matches(BLOCK)) break;
		text += node.textContent;
	}
	return text.replace(/\s+/g, " ").trim();
}

/**
 * A page's main content (HTML) without what isn't the article: the page's
 * parts, ads and "read next" lists, junk lines, empty boxes and links, and
 * a first heading that's only the title again. Returns HTML.
 */
export function cleanContent(html, title = "") {
	const box = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html").body.firstElementChild;
	const total = said(box).length || 1;
	// Something that holds most of the text is the article, whatever it's called.
	const small = (el) => said(el).length < total * 0.3;

	box.querySelectorAll(CHROME).forEach((el) => {
		if (el.isConnected && small(el)) el.remove();
	});
	box.querySelectorAll("[class], [id]").forEach((el) => {
		if (!el.isConnected || el.matches("p, h1, h2, h3, h4, h5, h6, figure, img, pre, code, table, blockquote")) return;
		const name = `${el.getAttribute("class") || ""} ${el.getAttribute("id") || ""}`;
		if (CHROME_NAME.test(name) && small(el)) el.remove();
	});

	// "Related articles", "Read next": the heading (or short line) and
	// everything after it. Only in the last part of the text, so a section of
	// the article that happens to be called "Comments" stays. From the end up,
	// so each list cut ("Most popular") leaves the one above it ("Follow
	// topics") nearer the end.
	for (const head of [...box.querySelectorAll("h2, h3, h4, h5, h6, p, div")].reverse()) {
		if (!head.isConnected) continue;
		const text = head.matches("div") ? leadText(head) : said(head);
		if (text.length > 160 || !AFTER_HEADING.test(text)) continue;
		const before = box.ownerDocument.createRange();
		before.setStart(box, 0);
		before.setEndBefore(head);
		if (before.toString().replace(/\s+/g, " ").length < said(box).length * 0.6) continue;
		// The heading's own run of siblings, up to the article's box.
		let node = head;
		while (node && node !== box) {
			while (node.nextSibling) node.nextSibling.remove();
			const parent = node.parentElement;
			if (node === head || !said(node)) node.remove();
			node = parent;
		}
	}

	// Lines that are only the page talking.
	// Whole blocks only: a word like "Video" inside a sentence stays.
	box.querySelectorAll("p, li, div, figcaption, h2, h3, h4, h5, h6, blockquote").forEach((el) => {
		if (!el.isConnected || el.querySelector("img, video, picture")) return;
		const text = said(el);
		if (text && ((text.length < 80 && JUNK_LINE.test(text)) || (isLegal(text) && small(el)))) el.remove();
	});

	// The title again, at the top: the card already shows it.
	const first = box.querySelector("h1, h2");
	const plain = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
	if (first && title && plain(said(first)) === plain(title)) {
		const range = box.ownerDocument.createRange();
		range.setStart(box, 0);
		range.setEndBefore(first);
		if (!range.toString().trim()) first.remove();
	}

	// Links that go nowhere, and boxes left with nothing in them.
	box.querySelectorAll("a").forEach((a) => {
		if (!said(a) && !a.querySelector("img, picture, video")) a.remove();
	});
	[...box.querySelectorAll("div, section, span, p, li, ul, ol, figure, article, main")].reverse().forEach((el) => {
		if (!said(el) && !el.querySelector("img, picture, video, svg, table, hr, br, pre, iframe")) el.remove();
	});
	return box.innerHTML;
}

// A markdown block as plain text: links as their words, no marks.
const plainMd = (b) =>
	b
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\\([!-/:-@[-`{-~])/g, "$1")
		.replace(/^#+\s+|^[-*]\s+|[*_`]/gm, "")
		.replace(/\s+/g, " ")
		.trim();
const same = (a, b) => !!a && !!b && a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// Only a link (or links): "Pay what you like", "Fork on GitHub", an author's name.
const linkOnly = (b) => /^(?:\s*\[[^\]]*\]\([^)]*\)\s*[·|,]?)+$/.test(b) && plainMd(b).length < 60;

/**
 * Article markdown without what a page leaves at its edges: at the top, the
 * title again, the author's name or picture's letter, "Posted ..." lines and
 * lone links (a "By ..." line stays, for splitByline); at the end, lone
 * links, rules and junk lines.
 */
export function trimEdges(md, { title = "", author = "" } = {}) {
	const blocks = (md || "").trim().split(/\n{2,}/);
	const junkTop = (b) => {
		const t = plainMd(b);
		if (!t) return !/!\[/.test(b);
		return t.length <= 2 || same(t, title) || same(t, author) || linkOnly(b) || JUNK_LINE.test(t) || isLegal(t) || (/^(?:posted|published|updated|last updated)\b/i.test(t) && t.length < 80);
	};
	for (let i = 0, seen = 0; i < blocks.length && seen < 8; seen++) {
		if (junkTop(blocks[i])) blocks.splice(i, 1);
		else if (/^(?:written\s+)?by\b/i.test(plainMd(blocks[i])) && plainMd(blocks[i]).length < 120) i++;
		else break;
	}
	while (blocks.length > 1) {
		const b = blocks[blocks.length - 1].trim();
		const t = plainMd(b);
		if (/^(?:-{3,}|\*{3,}|_{3,}|<br\s*\/?>)$/.test(b) || (!t && !/!\[/.test(b)) || linkOnly(b) || (t.length < 80 && (JUNK_LINE.test(t) || AFTER_HEADING.test(t) || /^getting the conversation ready/i.test(t))) || isLegal(t)) blocks.pop();
		else break;
	}
	return blocks.join("\n\n").trim();
}

/** The words in some HTML, spaces folded: to compare how much text two readings kept. */
export function textLength(html) {
	return new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html").body.textContent.replace(/\s+/g, " ").trim().length;
}
