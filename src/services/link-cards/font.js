// Font cards: a typeface from Google Fonts or Fontsource, read from the
// Fontsource API (free, open-source mirrors of Google's and other open
// fonts), shown in the font itself: loaded from Fontsource's CDN with the
// FontFace API when the card or reader needs it.
import { ArticleError, getJSON } from "./page.js";

/** The font a link is about: { kind: "font", id, family, url }, or null. */
export function fontLinkOf(url) {
	let m = /^https?:\/\/fonts\.google\.com\/(?:specimen|noto\/specimen)\/([^/?#]+)/i.exec(url);
	if (m) {
		const family = decodeURIComponent(m[1]).replace(/\+/g, " ").replace(/_/g, " ").trim();
		return { kind: "font", family, id: family.toLowerCase().replace(/\s+/g, "-"), url };
	}
	m = /^https?:\/\/(?:www\.)?fontsource\.org\/fonts\/([\w-]+)/i.exec(url);
	if (m) return { kind: "font", id: m[1].toLowerCase(), family: "", url };
	return null;
}

/** A font card: family, category, weights, styles, scripts, licence, and the files to show it in. Throws ArticleError. */
export async function fetchFont(link) {
	const f = await getJSON(`https://api.fontsource.org/v1/fonts/${encodeURIComponent(link.id)}`, "Fontsource").catch((e) => {
		throw e.permanent ? new ArticleError(`Fontsource doesn't have ${link.family || link.id}`, true) : e;
	});
	if (!f || !f.family) throw new ArticleError("No such font", true);
	// One file per weight (upright, and italic where there is one), Latin letters.
	const files = {};
	const subset = (f.subsets || []).includes("latin") ? "latin" : f.defSubset;
	for (const [w, styles] of Object.entries(f.variants || {})) {
		for (const s of ["normal", "italic"]) {
			const url = styles[s] && styles[s][subset] && styles[s][subset].url && styles[s][subset].url.woff2;
			if (/^https:\/\/cdn\.jsdelivr\.net\//.test(url || "")) files[`${w}${s === "italic" ? "i" : ""}`] = url;
		}
	}
	if (!Object.keys(files).length) throw new ArticleError("That font has no files to show", true);
	const license = typeof f.license === "string" ? f.license : (f.license && (f.license.type || f.license.id)) || "";
	return {
		kind: "font",
		type: "font",
		via: "api",
		provider: f.type === "google" ? "Google Fonts" : "Fontsource",
		source: f.type === "google" ? "Google Fonts" : "Fontsource",
		license,
		title: f.family,
		description: [cap(f.category), `${(f.weights || []).length} weight${(f.weights || []).length === 1 ? "" : "s"}`].filter(Boolean).join(" · "),
		url: link.url,
		image: "",
		font: {
			family: f.family,
			category: f.category || "",
			weights: (f.weights || []).filter(Number.isFinite),
			styles: f.styles || [],
			subsets: f.subsets || [],
			variable: !!f.variable,
			version: f.version || "",
			updated: f.lastModified || "",
			files,
		},
		tags: [f.category, "typography"].filter(Boolean),
		body: null,
	};
}

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");

const loaded = new Map();

/**
 * Loads a font card's font so the page can set text in it; resolves to the
 * CSS family name to use (unique per card, so two fonts never clash), or ""
 * when it can't be loaded (offline). Only Fontsource's CDN files are used.
 */
export function loadCardFont(font, weights = [400]) {
	if (!font || !font.files || typeof font.family !== "string") return Promise.resolve("");
	const name = `card-${font.family.replace(/[^\w]+/g, "-")}`;
	const want = weights.flatMap((w) => [`${w}`, `${w}i`]).filter((k) => /^https:\/\/cdn\.jsdelivr\.net\/fontsource\//.test(font.files[k] || ""));
	const jobs = want.map((k) => {
		const key = `${name}|${k}`;
		if (!loaded.has(key)) {
			const face = new FontFace(name, `url(${font.files[k]}) format("woff2")`, { weight: k.replace("i", ""), style: k.endsWith("i") ? "italic" : "normal", display: "swap" });
			loaded.set(
				key,
				face.load().then((f) => document.fonts.add(f)).catch(() => loaded.delete(key)),
			);
		}
		return loaded.get(key);
	});
	return Promise.all(jobs).then(() => (want.length ? name : ""));
}
