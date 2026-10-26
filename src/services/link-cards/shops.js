// Shopee and Lazada product links. Both shops turn servers and robots away
// (Shopee's data needs codes only its own site can make; Lazada shows a
// slider check), so a card can't count on reading the page. The link itself
// says a lot, though: the product's name, Shopee's picture, and on links
// from Lazada's search its price, rating, reviews and how many sold. That is
// the card when nothing better can be read. A short link (s.shopee.ph,
// shp.ee, s.lazada.com.ph) names no product until it's followed; when the
// shop won't say where it leads, the card is still a product of that shop.

// Each country's site: its currency, and the code in Shopee's picture server.
const SHOPEE = { ph: "PHP", sg: "SGD", "com.my": "MYR", "co.th": "THB", vn: "VND", "co.id": "IDR", tw: "TWD", "com.br": "BRL" };
const SHOPEE_CDN = { ph: "ph", sg: "sg", "com.my": "my", "co.th": "th", vn: "vn", "co.id": "id", tw: "tw", "com.br": "br" };
const LAZADA = { "com.ph": "PHP", sg: "SGD", "com.my": "MYR", "co.th": "THB", vn: "VND", "co.id": "IDR" };

const SHOPEE_HOST = /^(?:www\.)?shopee\.(ph|sg|com\.my|co\.th|vn|co\.id|tw|com\.br)$/i;
const LAZADA_HOST = /^(?:www\.)?lazada\.(com\.ph|sg|com\.my|co\.th|vn|co\.id)$/i;
const SHOPEE_SHORT = /^(?:s\.shopee\.(ph|sg|com\.my|co\.th|vn|co\.id|tw|com\.br)|(?:([a-z]{2})\.)?shp\.ee)$/i;
const LAZADA_SHORT = /^[sc]\.lazada\.(com\.ph|sg|com\.my|co\.th|vn|co\.id)$/i;
// shp.ee's country code ("id.shp.ee") as the shop's own domain; no code is the Philippines.
const SHP_EE = { ph: "ph", sg: "sg", my: "com.my", th: "co.th", vn: "vn", id: "co.id", tw: "tw", br: "com.br" };
// /Name-of-thing-i.SHOPID.ITEMID, /product/SHOPID/ITEMID, /universal-link/product/SHOPID/ITEMID
// (where short links lead), /shopname/SHOPID/ITEMID
const SHOPEE_PATH = [/-i\.(\d+)\.(\d+)\/?$/, /^\/(?:universal-link\/)?product\/(\d+)\/(\d+)\/?$/, /^\/[^/]+\/(\d+)\/(\d+)\/?$/];
// Where Shopee's login or bot check sends a visitor back to afterwards.
const BACK_TO = ["next", "redirect", "redirect_url"];
// /products/name-of-thing-iITEMID-sSKUID.html ("pdp" when the link has no name)
const LAZADA_PATH = /^\/products\/(?:(.*?)-)?i(\d+)(?:-s(\d+))?\.html$/i;

/** Words from a link's name part ("Pocket-Fountain-Pen" → "Pocket Fountain Pen"), or "". */
function slugTitle(slug) {
	let text = slug || "";
	try {
		text = decodeURIComponent(text);
	} catch (_) {}
	// Links write "0.5MM" as "0-5MM": a number before a unit gets its point back.
	text = text.replace(/\b(\d+)-(\d+)(?=(?:mm|cm|m|ml|l|g|kg|oz|in|inch|mah|w|v|gb|tb)\b)/gi, "$1.$2");
	text = text.replace(/[-_+]+/g, " ").replace(/\s+/g, " ").trim();
	return /^pdp$/i.test(text) || !/\p{L}/u.test(text) ? "" : text;
}

/** A positive number from the link's query, or null. */
function num(params, key) {
	const v = Number(params.get(key));
	return Number.isFinite(v) && v > 0 ? v : null;
}

/** What a Shopee or Lazada product link says about the product, or null for any other link. */
export function shopLinkOf(raw) {
	let url;
	try {
		url = new URL(raw);
	} catch (_) {
		return null;
	}
	const s = SHOPEE_HOST.exec(url.hostname);
	if (s) {
		const country = s[1].toLowerCase();
		const path = url.pathname;
		const m = SHOPEE_PATH.map((re) => re.exec(path)).find(Boolean);
		if (!m) return shopLinkBehind(url);
		const slug = /-i\.\d+\.\d+\/?$/.test(path) ? path.replace(/-i\.\d+\.\d+\/?$/, "").replace(/^.*\//, "") : "";
		const pictures = (url.searchParams.get("image_ids") || "")
			.split(",")
			.filter((id) => /^[\w-]+$/.test(id))
			.map((id) => `https://down-${SHOPEE_CDN[country]}.img.susercontent.com/file/${id}`);
		return {
			shop: "Shopee",
			url: `https://shopee.${country}/product/${m[1]}/${m[2]}`,
			shopId: m[1],
			itemId: m[2],
			title: slugTitle(slug),
			currency: SHOPEE[country],
			price: null,
			rating: null,
			reviews: null,
			sold: null,
			pictures,
		};
	}
	const l = LAZADA_HOST.exec(url.hostname);
	if (l) {
		const country = l[1].toLowerCase();
		const m = LAZADA_PATH.exec(url.pathname);
		if (!m) return shopLinkBehind(url);
		const q = url.searchParams;
		const rating = num(q, "ratingscore");
		return {
			shop: "Lazada",
			url: `https://www.lazada.${country}${url.pathname}`,
			itemId: m[2],
			skuId: m[3] || "",
			title: slugTitle(m[1]),
			currency: LAZADA[country],
			price: num(q, "price"),
			rating: rating && rating <= 5 ? Math.round(rating * 10) / 10 : null,
			reviews: num(q, "review"),
			sold: num(q, "sale"),
			pictures: [],
		};
	}
	return null;
}

/** The product a shop's login or bot-check page will send the visitor back to, or null. */
function shopLinkBehind(url) {
	for (const key of BACK_TO) {
		const back = url.searchParams.get(key);
		if (!back) continue;
		try {
			const to = new URL(back, url);
			// Only back to the same shop, and only one step.
			if (to.hostname === url.hostname && !BACK_TO.some((k) => to.searchParams.has(k))) return shopLinkOf(to.href);
		} catch (_) {}
	}
	return null;
}

/**
 * A shop's short link, as a product of that shop with nothing known yet
 * (the same shape as shopLinkOf()), or null for any other link.
 */
export function shopShortLink(raw) {
	let url;
	try {
		url = new URL(raw);
	} catch (_) {
		return null;
	}
	const empty = { url: url.href, itemId: "", title: "", price: null, rating: null, reviews: null, sold: null, pictures: [] };
	const s = SHOPEE_SHORT.exec(url.hostname);
	if (s) return { ...empty, shop: "Shopee", currency: SHOPEE[s[1] ? s[1].toLowerCase() : SHP_EE[(s[2] || "ph").toLowerCase()]] || "" };
	const l = LAZADA_SHORT.exec(url.hostname);
	if (l) return { ...empty, shop: "Lazada", currency: LAZADA[l[1].toLowerCase()] };
	return null;
}

/**
 * A product card for a shop link: what the page gave (`page`, a product card,
 * or null), with what the link says filling the gaps.
 */
export function shopCard(shop, page) {
	const p = (page && page.product) || {};
	const pictures = [...new Set([...(page ? page.pictures || [] : []), ...shop.pictures])];
	const title = (page && page.title) || shop.title || `${shop.shop} product`;
	return {
		...(page || {}),
		kind: "product",
		type: "product",
		via: page ? page.via : "link",
		source: shop.shop,
		license: "",
		title,
		description: (page && page.description) || "",
		url: (page && page.url) || shop.url,
		lang: (page && page.lang) || "",
		image: (page && page.image) || shop.pictures[0] || "",
		pictures,
		product: {
			brand: p.brand || "",
			price: Number.isFinite(p.price) ? p.price : shop.price,
			currency: p.currency || shop.currency,
			availability: p.availability || "",
			images: [...new Set([...(p.images || []), ...shop.pictures])].slice(0, 12),
			rating: shop.rating,
			reviews: shop.reviews,
			sold: shop.sold,
		},
		// A card with no description of its own keeps its link as its text.
		body: (page && page.body) || null,
	};
}
