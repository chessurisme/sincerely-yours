// A shop's product page the user saved from their own browser, as one file
// (Chrome and Edge: "Webpage, Single File", .mhtml / .mht). Shopee and Lazada
// turn servers away, but a page the user opened has already passed their
// checks, so everything the card wants is in it: price, pictures, rating,
// how many sold, the store and the description. Read here, on the device;
// the file goes nowhere.
import { fileToDataURL } from "../../utils/image-compress.js";
import { imageAsDataURL } from "./image-data.js";
import { shopCard, shopLinkOf } from "./shops.js";
import { escapeMd } from "./wikipedia.js";

export class SavedPageError extends Error {}

/**
 * Bytes as a string of one character per byte. (TextDecoder's "latin1" is
 * really windows-1252, which changes bytes 0x80-0x9F and so breaks UTF-8 text.)
 */
function byteString(bytes) {
	let out = "";
	for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
	return out;
}

/** A quoted-printable part's bytes (soft line breaks and =XX escapes undone). */
function fromQuotedPrintable(text) {
	const s = text.replace(/=\r?\n/g, "");
	const out = new Uint8Array(s.length);
	let n = 0;
	for (let i = 0; i < s.length; i++) {
		if (s[i] === "=" && /^[0-9A-F]{2}$/i.test(s.slice(i + 1, i + 3))) {
			out[n++] = parseInt(s.slice(i + 1, i + 3), 16);
			i += 2;
		} else out[n++] = s.charCodeAt(i) & 0xff;
	}
	return out.subarray(0, n);
}

function partBytes(text, encoding) {
	if (/base64/i.test(encoding)) {
		try {
			return Uint8Array.from(atob(text.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
		} catch (_) {
			return new Uint8Array();
		}
	}
	if (/quoted-printable/i.test(encoding)) return fromQuotedPrintable(text);
	return Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);
}

/** The headers of a MIME block, lowercased, with folded lines joined. */
function headers(block) {
	const out = {};
	for (const line of block.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
		const i = line.indexOf(":");
		if (i > 0) out[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
	}
	return out;
}

/**
 * A saved page file: { url, html, files } with `files` the pictures saved in
 * it, by their address. Throws SavedPageError for anything that isn't one.
 */
export async function readSavedPage(file) {
	const text = byteString(new Uint8Array(await file.arrayBuffer()));
	const split = text.search(/\r?\n\r?\n/);
	const top = headers(text.slice(0, split));
	const boundary = (/boundary="?([^";]+)"?/i.exec(top["content-type"] || "") || [])[1];
	if (!boundary) throw new SavedPageError("Not a saved page");
	let url = top["snapshot-content-location"] || top["content-location"] || "";
	let html = "";
	const files = new Map();
	for (const part of text.split(`--${boundary}`).slice(1)) {
		const at = part.search(/\r?\n\r?\n/);
		if (at < 0) continue;
		const h = headers(part.slice(0, at));
		const type = (h["content-type"] || "").split(";")[0].trim().toLowerCase();
		const body = part.slice(at).replace(/^\r?\n\r?\n/, "").replace(/\r?\n$/, "");
		const where = h["content-location"] || "";
		// The page is the first HTML part; the others are frames (ads, trackers).
		if (type === "text/html" && !html) {
			const charset = (/charset="?([\w-]+)/i.exec(h["content-type"] || "") || [])[1] || "utf-8";
			try {
				html = new TextDecoder(charset).decode(partBytes(body, h["content-transfer-encoding"]));
			} catch (_) {
				html = new TextDecoder().decode(partBytes(body, h["content-transfer-encoding"]));
			}
			if (!url) url = where;
		} else if (/^image\/(png|jpeg|gif|webp|avif)$/.test(type) && /^https:\/\//.test(where)) {
			files.set(where, new Blob([partBytes(body, h["content-transfer-encoding"])], { type }));
		}
	}
	if (!html) throw new SavedPageError("Not a saved page");
	return { url, html, files };
}

// ---- What the page says --------------------------------------------------------

const textOf = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");

/** "₱1,299.00" → 1299; "" → null. */
function money(text) {
	const m = /(\d[\d,]*(?:\.\d+)?)/.exec(text || "");
	const v = m ? Number(m[1].replace(/,/g, "")) : NaN;
	return Number.isFinite(v) && v > 0 ? v : null;
}

/** "10K+ sold" → 10000; "1.2k" → 1200; "81" → 81. */
function count(text) {
	const m = /(\d[\d,]*(?:\.\d+)?)\s*([kKmM])?/.exec(text || "");
	if (!m) return null;
	const v = Number(m[1].replace(/,/g, "")) * (m[2] ? (/k/i.test(m[2]) ? 1000 : 1000000) : 1);
	return Number.isFinite(v) && v > 0 ? Math.round(v) : null;
}

function meta(doc, name) {
	const el = doc.querySelector(`meta[property="${name}"], meta[name="${name}"]`);
	return el ? (el.getAttribute("content") || "").trim() : "";
}

/** The page's title without the shop's " | Shopee Philippines" tail. */
const bareTitle = (t) => t.replace(/\s*\|\s*(?:Shopee|Lazada)\b[^|]*$/i, "").trim();

/** A description's lines as the note's text, each its own paragraph. */
function descriptionBody(lines) {
	const kept = lines.map((l) => l.replace(/[​﻿]/g, "").trim()).filter(Boolean);
	return kept.length ? kept.map(escapeMd).join("\n\n") : "";
}

function readLazada(doc) {
	const rating = /([\d.]+)\s*\((\d[\d,]*)\)/.exec(textOf(doc.querySelector(".rating-text")));
	const reviews = /\((\d[\d,]*)\)/.exec(textOf([...doc.querySelectorAll("h2, h3, .pdp-mod-section-title")].find((h) => /ratings/i.test(h.textContent)))) || [];
	const pictures = [...doc.querySelectorAll(".seo-gallery-hidden img, .gallery-preview-panel img, .item-gallery img")].map((img) => img.getAttribute("src") || "");
	const detail = doc.querySelector(".html-content.detail-content, .pdp-product-detail .html-content");
	const description = meta(doc, "og:description") || meta(doc, "description");
	return {
		title: textOf(doc.querySelector(".pdp-mod-product-badge-title")) || bareTitle(meta(doc, "og:title") || doc.title),
		price: money(textOf(doc.querySelector(".current-price-value, .pdp-price_type_normal")) || textOf(doc.querySelector(".pdp-price-v2__number"))),
		originalPrice: money(textOf(doc.querySelector(".pdp-price_type_deleted, .original-price-value"))),
		rating: rating ? Number(rating[1]) : null,
		reviews: count((rating && rating[2]) || reviews[1]),
		sold: count(textOf([...doc.querySelectorAll(".middle-text")].find((el) => /sold/i.test(el.textContent)))),
		store: textOf(doc.querySelector(".pdp-seller-name-text, .seller-name__detail-name")),
		brand: textOf(doc.querySelector(".pdp-product-brand__brand-link")).replace(/^no brand$/i, ""),
		pictures,
		description,
		body: detail ? descriptionBody([...detail.querySelectorAll("p, li")].map(textOf)) : "",
	};
}

function readShopee(doc) {
	const h1 = doc.querySelector("h1");
	// Shopee's class names change with every release, so it's read by what
	// it says: the product's own "23 Sold" (the shop's other items say "sold"),
	// and the prices just before it.
	const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
	const words = [];
	for (let t = walker.nextNode(); t; t = walker.nextNode()) {
		const w = t.textContent.trim();
		if (w && !t.parentElement.closest("script, style, noscript")) words.push({ w, el: t.parentElement });
	}
	const soldAt = words.findIndex(({ w }) => /^\d[\d.,]*[kKmM]?\+?\s+Sold$/.test(w));
	let price = null;
	let priceMax = null;
	let originalPrice = null;
	if (soldAt >= 0) {
		const before = words.slice(Math.max(0, soldAt - 12), soldAt);
		const near = before.map(({ w }) => w).join(" ");
		const range = /₱\s*([\d,.]+)\s*-\s*₱\s*([\d,.]+)/.exec(near);
		const struck = before.find(({ el }) => /line-through/.test(el.closest("[style]")?.getAttribute("style") || ""));
		if (range) [price, priceMax] = [money(range[1]), money(range[2])];
		else price = money((/₱\s*([\d,.]+)/.exec(near.replace(struck ? struck.w : "\0", "")) || [])[1]);
		originalPrice = struck ? money(struck.w) : null;
	}
	const shopLink = doc.querySelector('a[href*="entryPoint=ShopByPDP"]');
	// The gallery is every product picture above the shop's box.
	const pictures = [...doc.querySelectorAll('img[src*="susercontent.com/file/"]')]
		.filter((img) => !shopLink || img.compareDocumentPosition(shopLink) & Node.DOCUMENT_POSITION_FOLLOWING)
		.map((img) => (img.getAttribute("src") || "").replace(/(?:_tn)?(?:@[\w,]+)?(?:\.webp)?$/, ""));
	const heading = [...doc.querySelectorAll("h2")].find((h) => textOf(h) === "Description");
	const box = heading && heading.parentElement && heading.parentElement.nextElementSibling;
	return {
		title: textOf(h1) || bareTitle(meta(doc, "og:title") || doc.title),
		price,
		priceMax,
		originalPrice,
		rating: null,
		reviews: null,
		sold: soldAt >= 0 ? count(words[soldAt].w) : null,
		store: textOf(shopLink && shopLink.querySelector("h3")),
		brand: "",
		pictures,
		description: meta(doc, "og:description").replace(/^Buy .+? online today!\s*/, ""),
		body: box ? descriptionBody([...box.querySelectorAll("p")].map((p) => p.textContent)) : "",
	};
}

/** The saved copy of picture `src`, matched by the file's name (sizes differ), as a data URL; or "". */
async function savedPicture(files, src) {
	const key = (u) => (/\/file\/([\w-]+?)(?:_tn)?(?:@|\.|$)/.exec(u) || /\/([^/]+?)\.(?:jpe?g|png|webp)_/i.exec(u) || [])[1] || u;
	const want = key(src);
	for (const [where, blob] of files) {
		if (key(where) === want) {
			try {
				return await fileToDataURL(new File([blob], "cover", { type: blob.type }));
			} catch (_) {}
		}
	}
	return "";
}

/**
 * A product card from a saved Shopee or Lazada page. `expected` is the
 * card's own link: a page of another product is refused. Throws SavedPageError.
 */
export async function cardFromSavedPage(file, expected) {
	const page = await readSavedPage(file);
	const doc = new DOMParser().parseFromString(page.html, "text/html");
	const canonical = meta(doc, "og:url");
	const shop = shopLinkOf(page.url) || shopLinkOf(canonical);
	if (!shop) throw new SavedPageError("That file isn't a Shopee or Lazada product page");
	const want = expected && shopLinkOf(expected);
	if (want && (want.shop !== shop.shop || want.itemId !== shop.itemId)) throw new SavedPageError("That saved page is a different product");
	const got = shop.shop === "Lazada" ? readLazada(doc) : readShopee(doc);
	const cover = meta(doc, "og:image");
	const pictures = [...new Set([cover, ...got.pictures].filter((p) => /^https:\/\//.test(p)))].slice(0, 20);
	const image = (await savedPicture(page.files, pictures[0] || "")) || (await imageAsDataURL(pictures[0])) || pictures[0] || "";
	// The description shows under the title only when it isn't also the note's text.
	const description = got.description && got.description !== got.title && !got.body ? got.description : "";
	const card = shopCard(
		{ ...shop, url: /^https:\/\//.test(canonical) ? canonical : shop.url },
		{
			via: "saved-page",
			title: got.title,
			description,
			url: /^https:\/\//.test(canonical) ? canonical : shop.url,
			image,
			pictures,
			product: { brand: got.brand, price: got.price, images: pictures },
			body: got.body || (description ? descriptionBody(description.split(/\n/)) : ""),
		},
	);
	Object.assign(card.product, {
		rating: got.rating && got.rating <= 5 ? got.rating : card.product.rating,
		reviews: got.reviews || card.product.reviews,
		sold: got.sold || card.product.sold,
		...(got.priceMax ? { priceMax: got.priceMax } : {}),
		...(got.originalPrice && got.originalPrice > (got.price || 0) ? { originalPrice: got.originalPrice } : {}),
		...(got.store ? { store: got.store } : {}),
	});
	if (!card.title || card.product.price == null) throw new SavedPageError("No product details in that file");
	return card;
}
