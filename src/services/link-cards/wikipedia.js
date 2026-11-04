// Wikipedia articles: the text, every picture with its caption, and the description.
import { ArticleError } from "./page.js";

// Sections that are only lists of links once the references are gone.
const DROP_SECTIONS = /^(references|notes|citations|sources|footnotes|external links|see also|further reading|bibliography|works cited|notes and references)$/i;

/** Plain text that markdown (and the app's ==highlight== / ++underline++) leaves alone. */
export function escapeMd(line) {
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
function extractToMarkdown(extract, imagesBySection = new Map()) {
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
		// The article's main picture is the card's cover (the rest are in the text, each with its caption).
		image: page.thumbnail && /^https:\/\//.test(page.thumbnail.source || "") ? page.thumbnail.source : "",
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
