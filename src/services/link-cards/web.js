// Any other web page: the article on it, or the page's title, description
// and picture, read by Firecrawl or for free.
import { bareSrc } from "../../utils/picture-width.js";
import { splitByline, SUBSTACK_CHROME, trimLeftovers } from "../../utils/article-text.js";
import { cleanContent, defuddle, textLength, trimEdges } from "./clean-page.js";
import { fetchImage, fetchPdf, fetchVideo } from "./files.js";
import { firecrawl, FirecrawlUnavailable } from "./firecrawl.js";
import { imageAsDataURL } from "./image-data.js";
import { fetchFreedium, fetchMedium, mediumStory } from "./medium.js";
import { ArticleError, fetchPage } from "./page.js";
import { shopCard, shopLinkOf, shopShortLink } from "./shops.js";
import { jsonLd, ldOf, productFromLd, recipeFromLd } from "./structured.js";
import { escapeMd } from "./wikipedia.js";

// Platforms whose name the card shows instead of the publication's own.
function platformName(host, doc) {
	if (/(^|\.)substack\.com$/.test(host) || doc.querySelector('link[href*="substackcdn.com"], script[src*="substackcdn.com"], img[src*="substackcdn.com"]')) return "Substack";
	if (/(^|\.)medium\.com$/.test(host) || doc.querySelector('meta[property="al:android:package"][content="com.medium.reader"]')) return "Medium";
	return "";
}

export function metaContent(doc, ...names) {
	for (const n of names) {
		const el = doc.querySelector(`meta[property="${n}"], meta[name="${n}"]`);
		const v = el && el.getAttribute("content");
		if (v && v.trim()) return v.trim();
	}
	return "";
}

const NOTES_HEADING = /^(?:foot\s*notes?|end\s*notes?|notes?|references?|sources?)$/i;

/**
 * Links within the page mean nothing in a note. A footnote's mark becomes
 * `[1](#fn-1)` and its note an item of a numbered list under a heading
 * (utils/markdown.js shows the two as a footnote); the rest go, keeping their words.
 */
function tidyPageLinks(box) {
	const notes = box.querySelector("#footnotes");
	const items = notes ? [...notes.querySelectorAll(":scope > ol > li")] : [];
	const numbers = new Map(items.map((li, i) => [li.id, i + 1]));
	box.querySelectorAll('a[href^="#"]').forEach((a) => {
		if (notes?.contains(a)) return a.remove(); // The ↩ back to the mark.
		const n = numbers.get(a.getAttribute("href").slice(1));
		if (!n) return a.replaceWith(...a.childNodes);
		a.setAttribute("href", `#fn-${n}`);
		a.textContent = n;
	});
	if (!items.length) return;
	const heads = [...box.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter((h) => h.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING);
	if (NOTES_HEADING.test(heads.at(-1)?.textContent.trim())) return;
	const heading = box.ownerDocument.createElement("h2");
	heading.textContent = "References";
	notes.before(heading);
}

// The editor's schema and markdown writer (ProseMirror): a big download, so
// it comes in only when a link card is read (fetchCard() waits for it).
let articleTools = null;
let articleToolsLoading = null;

/** Loads what articleHTMLToMarkdown() needs. Safe to call often. */
export function loadArticleTools() {
	if (!articleToolsLoading) {
		articleToolsLoading = Promise.all([import("prosemirror-model"), import("../../models/markdown-schema.js")]).then(([pm, md]) => {
			articleTools = { PMDOMParser: pm.DOMParser, schema: md.schema, serializeMarkdown: md.serializeMarkdown };
		});
		articleToolsLoading.catch(() => (articleToolsLoading = null));
	}
	return articleToolsLoading;
}

/**
 * An article's HTML (from Defuddle or Readability) as the editor's markdown, through the editor's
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
	tidyPageLinks(box);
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
	box.querySelectorAll('a[href]:not([href^="#fn-"])').forEach((a) => {
		const href = abs(a.getAttribute("href"));
		if (href) a.setAttribute("href", href);
		else a.removeAttribute("href");
	});
	if (!articleTools) throw new Error("articleHTMLToMarkdown: call loadArticleTools() first");
	const { PMDOMParser, schema, serializeMarkdown } = articleTools;
	return serializeMarkdown(PMDOMParser.fromSchema(schema).parse(box)).trim();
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
export function decodeEntities(text) {
	return text.includes("&") ? new DOMParser().parseFromString(text, "text/html").documentElement.textContent : text;
}

const IMAGE_PATH_RE = /\.(jpe?g|png|gif|webp|avif|bmp|heic)$/i;

/**
 * The article on any other web page: its text (Defuddle, or Readability), cover image,
 * where it's from, author and date. Throws ArticleError; a page with no
 * article on it (a home page, a shop) is a permanent one, so it stays a link.
 */
export async function fetchWeb({ url }, opts = {}) {
	const shop = shopLinkOf(url);
	if (shop) return shopFromPage(url, shop, opts);
	const short = shopShortLink(url);
	if (short) return shortShopLink(url, short, opts);
	const medium = mediumStory(url);
	if (!medium) return pageCard(url, opts);
	// Medium: Freedium first; if it's down, Medium's own feed (its latest
	// stories), then the Archive's copy of the page.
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

/**
 * A Shopee or Lazada product: whatever the page gives up (Firecrawl, or its
 * own JSON-LD), with what the link says filling the gaps. The shops often
 * turn the server away; then the card is the link's own details.
 */
async function shopFromPage(url, shop, opts) {
	let page = null;
	try {
		page = await pageCard(url, { ...opts, shop: true });
	} catch (_) {}
	return asShopCard(shop, page);
}

/**
 * A shop's short link: wherever it leads, read as that product. When the
 * shop won't say (a login or bot check in the way), it's still a product
 * card of that shop, never a webpage of its sign-in page.
 */
async function shortShopLink(url, short, opts) {
	let card;
	try {
		card = await pageCard(url, opts);
	} catch (e) {
		// No such link stays a link; offline or a hiccup tries again later.
		if (!e.blocked) throw e;
	}
	return card && card.kind === "product" ? card : asShopCard(short, null);
}

/** A shop's product card from a page read some way (or null), with the link's own details filling the gaps. */
async function asShopCard(shop, page) {
	const card = shopCard(shop, page && page.kind === "product" ? page : null);
	// The link's own picture, kept in the note when the shop lets us read it.
	if (card.via === "link" && card.image) card.image = (await imageAsDataURL(card.image)) || card.image;
	return card;
}

/** Any page that isn't a Medium story: see fetchWeb(). */
async function pageCard(url, opts) {
	// The page itself, for free: it says whether the link is a file, hints
	// at what Firecrawl should ask, and is the card when Firecrawl can't be used.
	let data = null;
	let failed = null;
	try {
		data = await fetchPage(url);
	} catch (e) {
		failed = e;
		// Not a page but a file: a picture, PDF or video card.
		if (/^image\//.test(e.contentType)) return fetchImage(url);
		// A picture sent as a plain download: its name says what it is.
		if (/octet-stream|x-download/.test(e.contentType || "") && IMAGE_PATH_RE.test(new URL(url).pathname)) return fetchImage(url);
		if (/pdf/.test(e.contentType)) return fetchPdf(url);
		if (/^video\//.test(e.contentType)) return fetchVideo({ provider: "file", url });
	}
	// A short link (s.shopee.ph, s.lazada.com.ph) that led to a shop's product.
	const landed = !opts.shop && shopLinkOf((data && data.url) || (failed && failed.url) || "");
	if (landed) return shopFromPage(landed.url, landed, opts);
	// No such page (404), or another kind of file: nothing to read, unless
	// Firecrawl (which reads pages the server can't) gets a go first.
	if (failed && failed.permanent && !failed.blocked && !opts.firecrawl) throw failed;
	// Whether Firecrawl, or the page itself, failed only for a hiccup on the way.
	let hiccup = !!(failed && failed.transient);
	// A page that says it's an event, a place, a home, a job… in its own
	// words (JSON-LD) is that card, for free: no Firecrawl credit is spent on it.
	if (data && !opts.shop) {
		const own = await kindCard(data).catch(() => null);
		if (own) return own;
	}
	// A link that may use Firecrawl always goes to it, for the summary and tags.
	if (opts.firecrawl) {
		try {
			opts.tried && opts.tried();
			const card = await webFromFirecrawl(url, opts.shop ? "product" : data ? guessType(data) : "");
			// Firecrawl followed a short link the server couldn't (the shop
			// turned it away) to a shop's product: a product card, not a webpage.
			const shop = !opts.shop && shopLinkOf(card.url);
			return shop ? asShopCard(shop, card) : card;
		} catch (e) {
			// No such page: the card stays a link. Anything else (credits low,
			// a site Firecrawl won't read, a hiccup): the free ways below.
			if (e.status === 404) throw new ArticleError("The page answered 404", true);
			if (!(e instanceof FirecrawlUnavailable) && e instanceof ArticleError && e.permanent) throw e;
			if (!(e instanceof FirecrawlUnavailable) && (e.status === 0 || e.status >= 500 || e.status === 408) && e.message !== "No article on the page") hiccup = true;
		}
	}
	try {
		return await freeCard(url, data, failed, opts);
	} catch (e) {
		// Firecrawl (or the page) didn't answer this time, and the free way found
		// nothing: that's no reason to keep it as a link for good. It's tried again.
		if (hiccup && e instanceof ArticleError && e.permanent) throw Object.assign(new ArticleError(e.message, false), { transient: true });
		throw e;
	}
}

/** The card a page gives for free (no Firecrawl): see pageCard(). */
async function freeCard(url, data, failed, opts) {
	// Without Firecrawl: a recipe or product the page describes in its own JSON-LD.
	if (data) {
		const own = await structuredCard(data);
		if (own) return own;
	}
	if (!data) {
		// A shop's product isn't in the Archive's copy: the link's own details do.
		if (!failed.blocked || opts.shop) throw failed;
		// The site turned the server away (a bot check): the Archive's copy of the page.
		data = await fetchArchived(url);
	}
	return articleFromPage(data);
}

// ---- Recipes and products ---------------------------------------------------------

/** A recipe as the note's text: ingredients to tick off, equipment, numbered steps. */
function recipeMarkdown(r, intro) {
	const out = [];
	if (intro) out.push(escapeMd(intro));
	if (r.ingredients.length) out.push("## Ingredients", r.ingredients.map((i) => `- [ ] ${escapeMd(i)}`).join("\n"));
	if (r.equipment && r.equipment.length) out.push("## Equipment", r.equipment.map((i) => `- ${escapeMd(i)}`).join("\n"));
	if (r.steps.length) out.push("## Steps", r.steps.map((s, i) => `${i + 1}. ${escapeMd(s)}`).join("\n"));
	return out.join("\n\n");
}

/** Where a page is from: { source, url, lang } from its own tags. */
function pageBase(data, doc) {
	const host = new URL(data.url).hostname.replace(/^www\./, "");
	const canonical = metaContent(doc, "og:url");
	return {
		source: platformName(host, doc) || metaContent(doc, "og:site_name") || host,
		license: "",
		url: /^https?:/.test(canonical) ? canonical : data.url,
		lang: (doc.documentElement.lang || "").split(/[-_]/)[0].toLowerCase(),
	};
}

/**
 * A recipe or product card from what the page says about itself in JSON-LD,
 * for free; null when it says neither (or not enough).
 */
async function structuredCard(data) {
	if (!/html/.test(data.contentType || "text/html")) return null;
	const doc = new DOMParser().parseFromString(data.html, "text/html");
	const ld = jsonLd(doc);
	const r = recipeFromLd(ldOf(ld, "Recipe"));
	if (r) {
		return {
			kind: "recipe",
			type: "recipe",
			via: "page",
			...pageBase(data, doc),
			title: r.title || metaContent(doc, "og:title") || doc.title,
			description: r.description,
			image: (await imageAsDataURL(r.image)) || r.image,
			pictures: r.image ? [r.image] : [],
			byline: r.byline,
			publishedAt: isNaN(Date.parse(r.publishedAt)) ? "" : r.publishedAt,
			recipe: r.recipe,
			tags: r.tags.map((t) => t.toLowerCase()),
			body: recipeMarkdown(r.recipe),
		};
	}
	const p = productFromLd(ldOf(ld, "Product"));
	if (p && p.product.price != null) {
		const image = p.image || metaContent(doc, "og:image");
		return {
			kind: "product",
			type: "product",
			via: "page",
			...pageBase(data, doc),
			title: p.title,
			description: p.description,
			image: (await imageAsDataURL(image)) || image,
			pictures: [...new Set([image, ...p.product.images].filter(Boolean))],
			product: p.product,
			body: p.description ? escapeMd(p.description) : null,
		};
	}
	return null;
}

// Sites that are design: the card is the picture, with the tool's name.
const DESIGN_HOSTS = [
	[/(^|\.)figma\.com$/, "Figma"],
	[/(^|\.)dribbble\.com$/, "Dribbble"],
	[/(^|\.)behance\.net$/, "Behance"],
];

/**
 * The card a page is when it says so itself: an event, a place, a home, a
 * podcast, an app, a game, a course or a job (its JSON-LD), a research
 * paper (its citation tags), or a design (by its site). Null for any other page.
 */
async function kindCard(data) {
	if (!/html/.test(data.contentType || "text/html")) return null;
	// Quick ways out first: most pages say none of this, and the readers needn't load for them.
	if (!/application\/ld\+json|citation_title|figma\.com|dribbble\.com|behance\.net/i.test(data.html + data.url)) return null;
	const { kindFromLd, paperFromMeta } = await import("./structured-readers.js");
	const doc = new DOMParser().parseFromString(data.html, "text/html");
	const base = pageBase(data, doc);
	const host = new URL(data.url).hostname.replace(/^www\./, "");
	const design = DESIGN_HOSTS.find(([re]) => re.test(host));
	const metaAll = (name) => [...doc.querySelectorAll(`meta[name="${name}"]`)].map((m) => m.getAttribute("content") || "");
	const found =
		kindFromLd(jsonLd(doc)) ||
		paperFromMeta((name) => metaContent(doc, name), metaAll) ||
		(design && metaContent(doc, "og:image") ? { type: "design", title: metaContent(doc, "og:title") || doc.title, description: metaContent(doc, "og:description", "description"), image: metaContent(doc, "og:image"), details: { tool: design[1], author: metaContent(doc, "author", "twitter:creator"), shots: [] } } : null);
	if (!found) return null;
	const image = found.image || (found.type === "paper" ? "" : metaContent(doc, "og:image"));
	// A job's own text is the note (it's written as HTML); the others say what they are in a few lines.
	const body = found.html ? trimLeftovers(articleHTMLToMarkdown(found.html, data.url)).trim() : found.description ? escapeMd(found.description) : "";
	return {
		kind: "web",
		type: found.type,
		via: "page",
		...base,
		title: found.title || metaContent(doc, "og:title") || doc.title,
		description: found.description || "",
		image: image ? (await imageAsDataURL(image)) || image : "",
		pictures: [...new Set([image, ...((found.details && (found.details.images || found.details.screenshots)) || [])].filter(Boolean))],
		...(found.type === "paper" && found.details.authors.length ? { byline: found.details.authors.slice(0, 3).join(", ") } : {}),
		[found.type]: found.details,
		body: body || null,
	};
}

/** What a page looks like it is, from its text and tags, so Firecrawl gets the right questions: "recipe", "product" or "". */
function guessType(data) {
	const doc = new DOMParser().parseFromString(data.html || "", "text/html");
	const heads = [...doc.querySelectorAll("h1, h2, h3, h4, strong, b")].map((h) => h.textContent.trim()).join("\n");
	if (/\bingredients\b/i.test(heads) && /\b(instructions|directions|method|steps|preparation)\b/i.test(heads)) return "recipe";
	if (/product/i.test(metaContent(doc, "og:type")) || metaContent(doc, "product:price:amount", "og:price:amount") || doc.querySelector('[itemprop="price"]')) return "product";
	return "";
}

/** Absolute https addresses of the pictures in some HTML, in order, without repeats. */
function picturesIn(html, baseUrl) {
	const box = new DOMParser().parseFromString(html || "", "text/html");
	const out = [];
	for (const img of box.querySelectorAll("img")) {
		const raw = img.getAttribute("src") || img.getAttribute("data-src") || "";
		try {
			const src = bareSrc(new URL(raw, baseUrl).href);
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
function tidyPageHTML(html) {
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
async function webFromFirecrawl(url, hint = "") {
	const data = await firecrawl(url, { formats: ["rawHtml", "html"], json: hint || "card" });
	const j = data.json || {};
	const m = data.metadata || {};
	const finalUrl = /^https?:/.test(data.url || "") ? data.url : url;
	const host = new URL(finalUrl).hostname.replace(/^www\./, "");
	// Defuddle's reading of the whole page. Firecrawl's own main content often
	// still holds the menus and the cookie box, so it's more text but worse: it
	// only stands in when Defuddle found next to nothing. (A page too big to
	// send whole comes without rawHtml: Defuddle reads Firecrawl's html then.)
	const d = (await defuddle(data.rawHtml, finalUrl)) || (await defuddle(data.html, finalUrl));
	const found = d ? textLength(d.content) : 0;
	const main = d && (found >= 250 || found >= textLength(data.html) * 0.5) ? d.content : data.html;
	const dm = d || {};
	const strs = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()) : []);
	const recipe = { servings: j.servings || "", prepTime: j.prepTime || "", cookTime: j.cookTime || "", totalTime: j.totalTime || "", ingredients: strs(j.ingredients), equipment: strs(j.equipment), steps: strs(j.steps) };
	const isRecipe = (hint === "recipe" || j.type === "recipe") && recipe.ingredients.length && recipe.steps.length;
	const isProduct = (hint === "product" || j.type === "product") && Number.isFinite(j.price);
	const type = isRecipe ? "recipe" : isProduct ? "product" : j.type === "article" ? "article" : "webpage";
	const title = (j.title || m.ogTitle || m.title || dm.title || host).trim();
	const html = tidyPageHTML(cleanContent(main, title));
	const author = (j.author || m.author || m["article:author"] || dm.author || "").trim();
	let body = trimEdges(trimLeftovers(articleHTMLToMarkdown(html, finalUrl).replace(/^(?:<br\s*\/?>\s*)+|(?:\s*<br\s*\/?>)+$/g, "")), { title, author });
	const lead = splitByline(body);
	body = lead.body;
	if (type === "article" && body.length < 200 && !isRecipe) throw Object.assign(new Error("No article on the page"), { status: 0 });
	const abs = (v) => {
		try {
			return v ? new URL(v, finalUrl).href : "";
		} catch (_) {
			return "";
		}
	};
	const onPage = picturesIn(html, finalUrl);
	// The page's own cover first; the one the model names only if it's really on the page.
	const cover = [m.ogImage, m["og:image"], dm.image, onPage.includes(abs(j.coverImage)) ? j.coverImage : ""].map(abs).find((v) => /^https:\/\//.test(v)) || "";
	const pictures = [...new Set([cover, ...onPage].filter(Boolean))];
	const description = (m.ogDescription || m.description || dm.description || "").trim();
	const published = j.publishedAt || META_DATE(m) || dm.published || lead.date || "";
	if (isRecipe) body = recipeMarkdown(recipe);
	const product = isProduct
		? { brand: (j.brand || "").trim(), price: j.price, currency: (j.currency || "").trim().toUpperCase(), availability: (j.availability || "").trim(), images: strs(j.images).map(abs).filter((v) => /^https:\/\//.test(v)).slice(0, 12) }
		: null;
	// A product or dish without a cover of its own: its first picture on the page.
	const shown = cover || (isProduct ? product.images[0] || onPage[0] : isRecipe ? onPage[0] : "") || "";
	// A shop page's text is mostly the shop (shipping, sizes, reviews): a product keeps its description.
	if (isProduct) body = /\p{L}/u.test(description) ? escapeMd(description) : "";
	return {
		kind: isRecipe || isProduct ? type : "web",
		type,
		via: "firecrawl",
		...(isRecipe ? { recipe } : {}),
		...(product ? { product } : {}),
		source: (m.ogSiteName || m["og:site_name"] || dm.site || "").trim() || host,
		license: "",
		title,
		description: /\p{L}/u.test(description) ? description : "",
		summary: (j.summary || "").trim(),
		tags: Array.isArray(j.tags) ? j.tags : [],
		url: finalUrl,
		lang: (m.language || dm.language || "").split(/[-_]/)[0].toLowerCase(),
		image: (await imageAsDataURL(shown)) || shown,
		pictures,
		byline: (j.author || m.author || m["article:author"] || dm.author || lead.byline || "").trim(),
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
	// Defuddle first (it leaves less of the page around the article); Readability when it finds too little.
	const d = await defuddle(page.documentElement.outerHTML, data.url);
	const parsed =
		d && textLength(d.content) >= 400
			? { content: d.content, title: d.title, byline: d.author, siteName: d.site, excerpt: d.description, lang: d.language, publishedTime: d.published, length: textLength(d.content) }
			: new Readability(doc, { charThreshold: 400 }).parse();
	if (!parsed || !parsed.content || (parsed.length || 0) < 400) return webpageFromPage(data, page);
	// An opening "By Jane Doe · March 3, 2024" line is the article's details, for pages that give few.
	const title = parsed.title || metaContent(doc, "og:title");
	const author = parsed.byline || metaContent(doc, "author", "article:author");
	const lead = splitByline(trimEdges(trimLeftovers(articleHTMLToMarkdown(cleanContent(parsed.content, title), data.url)), { title, author }));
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
