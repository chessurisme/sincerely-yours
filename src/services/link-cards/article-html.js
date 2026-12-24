// A page's HTML, for every link reader: its article as the editor's markdown,
// its meta tags, and its text with the entities decoded.

export function metaContent(doc, ...names) {
	for (const n of names) {
		const el = doc.querySelector(`meta[property="${n}"], meta[name="${n}"]`);
		const v = el && el.getAttribute("content");
		if (v && v.trim()) return v.trim();
	}
	return "";
}

/** Decodes the entities a feed leaves in its text ("Smith &amp; Diction"). */
export function decodeEntities(text) {
	return text.includes("&") ? new DOMParser().parseFromString(text, "text/html").documentElement.textContent : text;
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
