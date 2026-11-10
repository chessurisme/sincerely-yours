// What a page says about itself in schema.org JSON-LD (the <script
// type="application/ld+json"> blocks sites add for search engines): a
// recipe, product, book or film, read for free from the page's own HTML
// before anything spends Firecrawl credits.

/** Every JSON-LD object on the page, @graph lists flattened. */
export function jsonLd(doc) {
	const out = [];
	const add = (v) => {
		if (Array.isArray(v)) v.forEach(add);
		else if (v && typeof v === "object") {
			out.push(v);
			if (Array.isArray(v["@graph"])) v["@graph"].forEach(add);
		}
	};
	for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
		try {
			add(JSON.parse(s.textContent.replace(/^\s*<!--|-->\s*$/g, "")));
		} catch (_) {}
	}
	return out;
}

const types = (o) => [].concat(o["@type"] || []).map(String);

/** The first JSON-LD object of a type ("Recipe", "Product"...). */
export function ldOf(list, type) {
	return list.find((o) => types(o).includes(type)) || null;
}

const text = (v) => (typeof v === "string" ? v : v && typeof v === "object" ? v.name || v.text || v["@value"] || "" : "")
	.replace(/<[^>]+>/g, " ")
	.replace(/&nbsp;/g, " ")
	.replace(/&amp;/g, "&")
	.replace(/&quot;/g, '"')
	.replace(/&#0?39;|&apos;/g, "'")
	.replace(/\s+/g, " ")
	.trim();
const list = (v) => [].concat(v || []).map(text).filter(Boolean);
// The same readers, for the other kinds of card (structured-kinds.js).
export { firstImage as ldImage, list as ldList, text as ldText };
const firstImage = (v) => {
	const i = [].concat(v || [])[0];
	const src = typeof i === "string" ? i : i && (i.url || i.contentUrl) ? i.url || i.contentUrl : "";
	return /^https?:\/\//.test(src) ? src.replace(/^http:/, "https:") : "";
};

/** "PT1H15M" as "1 hr 15 min"; anything else as written. */
export function duration(v) {
	const s = text(v);
	const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(s);
	if (!m) return s;
	const mins = (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
	if (!mins) return "";
	const h = Math.floor(mins / 60);
	return [h ? `${h} hr` : "", mins % 60 ? `${mins % 60} min` : ""].filter(Boolean).join(" ");
}

/** A recipe's steps: plain strings, HowToSteps, or HowToSections of them. */
function steps(v) {
	const out = [];
	const walk = (x) => {
		if (!x) return;
		if (typeof x === "string") return x.split(/\n+/).map((s) => s.trim()).filter(Boolean).forEach((s) => out.push(text(s)));
		if (Array.isArray(x)) return x.forEach(walk);
		if (types(x).includes("HowToSection")) return walk(x.itemListElement);
		const t = text(x.text || x.name || "");
		if (t) out.push(t);
	};
	walk(v);
	return out.filter(Boolean);
}

/** A JSON-LD Recipe as card fields, or null when it hasn't got ingredients and steps. */
export function recipeFromLd(r) {
	if (!r) return null;
	const recipe = {
		servings: list(r.recipeYield)[0] || "",
		prepTime: duration(r.prepTime),
		cookTime: duration(r.cookTime),
		totalTime: duration(r.totalTime),
		ingredients: list(r.recipeIngredient || r.ingredients),
		equipment: list(r.tool),
		steps: steps(r.recipeInstructions),
		cuisine: list(r.recipeCuisine).join(", "),
	};
	if (!recipe.ingredients.length || !recipe.steps.length) return null;
	return {
		title: text(r.name),
		description: text(r.description),
		image: firstImage(r.image),
		byline: list(r.author).join(", "),
		publishedAt: text(r.datePublished),
		tags: [...list(r.recipeCategory), ...list(r.recipeCuisine), ...String(text(r.keywords)).split(/\s*,\s*/)].filter(Boolean).slice(0, 6),
		recipe,
	};
}

/** A JSON-LD Product as card fields, or null without a name. */
export function productFromLd(p) {
	if (!p || !text(p.name)) return null;
	const offers = [].concat(p.offers || []);
	const offer = offers.find((o) => o && (o.price != null || o.lowPrice != null)) || offers[0] || {};
	const price = Number(offer.price ?? offer.lowPrice);
	return {
		title: text(p.name),
		description: text(p.description),
		image: firstImage(p.image),
		product: {
			brand: text(p.brand) || text(p.manufacturer),
			price: Number.isFinite(price) ? price : null,
			currency: text(offer.priceCurrency) || "",
			availability: text(offer.availability).replace(/^https?:\/\/schema\.org\//, "").replace(/([a-z])([A-Z])/g, "$1 $2"),
			images: [].concat(p.image || []).map((i) => firstImage(i)).filter(Boolean).slice(0, 12),
		},
	};
}

/** The ISBN (13 digits, or 10) a JSON-LD Book or a page's text gives, or "". */
export function isbnOf(book) {
	const raw = [].concat(book && (book.isbn || (book.workExample && [].concat(book.workExample).map((w) => w.isbn)))).filter(Boolean).map(String);
	for (const r of raw) {
		const d = r.replace(/[^\dX]/gi, "");
		if (d.length === 13 || d.length === 10) return d.toUpperCase();
	}
	return "";
}

/** The IMDb id ("tt0123456") a page links to or names, or "". */
export function imdbIdIn(html) {
	return (/imdb\.com\/title\/(tt\d{6,9})/i.exec(html || "") || /"(tt\d{7,9})"/.exec(html || "") || [])[1] || "";
}
