// Cards for links to files and media: pictures (saved in the note, with
// their EXIF details), PDFs (saved in the note), videos (Vimeo, Dailymotion,
// TikTok, TED, or a video file, played in place) and carousels (Pinterest pins
// with several pictures, each saved). Saved files become the note's
// attachments, so they work offline and back up with it. Instagram doesn't
// let apps read posts, so its links stay links (extension/ saves them from
// the browser instead, through the share target).
import { uid } from "../../models/db.js";
import { sniffType } from "../attachments.js";
import { realTitle } from "../../models/stock-titles.js";
import { mediaLinkOf } from "./link-kinds.js";
import { ArticleError, fetchPage, getJSON } from "./page.js";
import { videoLength } from "./video-length.js";
import { escapeMd } from "../../utils/escape-markdown.js";
export { mediaLinkOf } from "./link-kinds.js";

const MAX_SAVE = 25 * 1024 * 1024; // the most a link's file adds to a note

const host = (url) => new URL(url).hostname.replace(/^www\./, "");

// ---- Which links -----------------------------------------------------------------

// ---- Downloads -------------------------------------------------------------------

/**
 * A file's bytes: straight from the site when it lets the browser read it,
 * otherwise through the app's server (up to 4 MB). Throws ArticleError;
 * `tooLarge` on it when the file is bigger than either way allows.
 */
export async function downloadFile(url) {
	try {
		const res = await fetch(url, { credentials: "omit" });
		if (res.ok) {
			const blob = await res.blob();
			if (blob.size > MAX_SAVE) throw Object.assign(new ArticleError("That file is too big to keep", true), { tooLarge: true, size: blob.size });
			return blob;
		}
		if (res.status === 404 || res.status === 410) throw new ArticleError("That file isn't there", true);
	} catch (e) {
		if (e instanceof ArticleError) throw e;
		// The site doesn't let the browser read it: through the server.
	}
	let res;
	try {
		res = await fetch("/api/article", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, mode: "file" }) });
	} catch (_) {
		throw new ArticleError("Could not reach the file", false);
	}
	if (!res.ok) {
		const info = await res.json().catch(() => ({}));
		const err = new ArticleError(`The file answered ${info.status || res.status}`, [400, 404, 413, 415].includes(res.status));
		err.tooLarge = res.status === 413;
		err.size = info.size || 0;
		err.contentType = info.contentType || "";
		throw err;
	}
	return res.blob();
}

/** A file name for a link's file: its own, or the title, with the right extension. */
function fileName(url, type, title) {
	const ext = { "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif", "application/pdf": "pdf" }[type] || "";
	let base = "";
	try {
		base = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
	} catch (_) {}
	if (!base || !/\.[a-z0-9]{2,4}$/i.test(base)) base = `${(title || host(url)).replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80)}${ext ? `.${ext}` : ""}`;
	return base;
}

const titleOf = (name) => name.replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[_-]+/g, " ").trim();

// ---- Pictures --------------------------------------------------------------------

/** What a picture's EXIF says: camera, lens, when, settings, place. {} when it says nothing. */
async function readExif(blob) {
	try {
		const exifr = (await import("exifr")).default;
		const t = await exifr.parse(blob, { tiff: true, exif: true, gps: true, iptc: true, xmp: false, translateValues: true, reviveValues: true });
		if (!t) return {};
		const out = {};
		const camera = [t.Make, t.Model].filter(Boolean).join(" ").replace(/^(\w+) \1\b/i, "$1").trim();
		if (camera) out.camera = camera;
		if (t.LensModel) out.lens = String(t.LensModel);
		const when = t.DateTimeOriginal || t.CreateDate;
		if (when instanceof Date && !isNaN(when)) out.takenAt = when.toISOString();
		if (t.ExposureTime) out.exposure = t.ExposureTime >= 1 ? `${t.ExposureTime}s` : `1/${Math.round(1 / t.ExposureTime)}s`;
		if (t.FNumber) out.aperture = `ƒ/${t.FNumber}`;
		if (t.ISO) out.iso = `ISO ${t.ISO}`;
		if (t.FocalLength) out.focal = `${Math.round(t.FocalLength)} mm`;
		if (Number.isFinite(t.latitude) && Number.isFinite(t.longitude)) out.place = `${t.latitude.toFixed(5)}, ${t.longitude.toFixed(5)}`;
		for (const [k, v] of [["software", t.Software], ["artist", t.Artist || t.Byline], ["copyright", t.Copyright || t.CopyrightNotice], ["caption", t.ImageDescription || t.Caption]]) {
			if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, 300);
		}
		return out;
	} catch (_) {
		return {};
	}
}

async function imageSize(blob) {
	try {
		const bmp = await createImageBitmap(blob);
		const size = { width: bmp.width, height: bmp.height };
		bmp.close && bmp.close();
		return size;
	} catch (_) {
		return { width: 0, height: 0 };
	}
}

/** A picture card: the picture saved in the note, with its size, type and EXIF details. Throws ArticleError. */
export async function fetchImage(url, extra = {}) {
	const blob = await downloadFile(extra.src || url);
	// What the bytes say first: sites often send pictures with a vague type.
	const type = (await sniffType(blob)) || (blob.type && blob.type !== "application/octet-stream" ? blob.type : "image/jpeg");
	if (!type.startsWith("image/")) throw new ArticleError("That link isn't a picture", true);
	const id = uid();
	const name = fileName(extra.src || url, type, extra.title);
	const [exif, size] = await Promise.all([readExif(blob), imageSize(blob)]);
	return {
		kind: "image",
		type: "image",
		via: "file",
		source: extra.source || host(url),
		license: extra.license || "",
		title: extra.title || exif.caption || titleOf(name),
		description: extra.description || "",
		url,
		image: "",
		media: { fileId: id, src: extra.src || url, mime: type, bytes: blob.size, ...size, exif, credit: extra.credit || "" },
		files: [{ id, file: new File([blob], name, { type }) }],
		body: extra.description || null,
	};
}

const stripTags = (html) => new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html").body.textContent.replace(/\s+/g, " ").trim();

/** A Wikimedia Commons picture (or a Wikipedia "File:" page): the picture, its author, licence and description. */
export async function fetchCommons({ file, url }) {
	const api = `https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=2400&titles=${encodeURIComponent(file)}`;
	const data = await getJSON(api, "Wikimedia Commons");
	const page = data.query && data.query.pages && data.query.pages[0];
	const info = page && page.imageinfo && page.imageinfo[0];
	if (!info) throw new ArticleError("No such picture", true);
	if (!/^image\//.test(info.mime || "")) throw new ArticleError("That file isn't a picture", true);
	const meta = info.extmetadata || {};
	const value = (k) => stripTags(meta[k] && meta[k].value);
	return fetchImage(url, {
		src: (info.thumburl || info.url).replace(/\?utm_[^#]*$/, ""),
		title: value("ObjectName") || file.replace(/^File:/i, "").replace(/\.[a-z]+$/i, ""),
		description: value("ImageDescription"),
		credit: [value("Artist"), value("Credit")].filter(Boolean).join(" · "),
		license: value("LicenseShortName"),
		source: "Wikimedia Commons",
	});
}

// ---- PDFs ------------------------------------------------------------------------

/** What a PDF says about itself in its first and last bytes: { pages, title, author }. */
async function pdfInfo(blob) {
	const text = await blob.text();
	const pages = (text.match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
	const str = (key) => {
		const m = new RegExp(`/${key}\\s*\\(((?:\\\\.|[^\\\\)])*)\\)`).exec(text);
		// Plain strings only; a UTF-16 one starts with the byte-order mark.
		return m && !/^þÿ/.test(m[1]) ? m[1].replace(/\\(.)/g, "$1").trim() : "";
	};
	return { pages, title: str("Title"), author: str("Author") };
}

/** A PDF card: the PDF saved in the note (as an attachment that opens in the viewer). Throws ArticleError. */
export async function fetchPdf(url) {
	let blob;
	try {
		blob = await downloadFile(url);
	} catch (e) {
		// Too big to keep: still a card, which opens the PDF where it is.
		if (!e.tooLarge) throw e;
		const name = fileName(url, "application/pdf");
		return { kind: "pdf", type: "pdf", via: "file", source: host(url), license: "", title: titleOf(name), description: "", url, image: "", media: { src: url, bytes: e.size || 0, mime: "application/pdf" }, files: [], body: null };
	}
	if (blob.type && !/pdf|octet-stream/.test(blob.type)) throw new ArticleError("That link isn't a PDF", true);
	const info = await pdfInfo(blob).catch(() => ({}));
	const id = uid();
	const name = fileName(url, "application/pdf", info.title);
	return {
		kind: "pdf",
		type: "pdf",
		via: "file",
		source: host(url),
		license: "",
		title: info.title || titleOf(name),
		description: info.author || "",
		url,
		image: "",
		byline: info.author || "",
		media: { fileId: id, src: url, mime: "application/pdf", bytes: blob.size, pages: info.pages || null, author: info.author || "" },
		files: [{ id, file: new File([blob], name, { type: "application/pdf" }) }],
		body: null,
	};
}

// ---- Videos ----------------------------------------------------------------------

/** oEmbed JSON straight from the site, or through the app's server when the site doesn't allow it. */
async function oembed(api, what) {
	try {
		return await getJSON(api, what);
	} catch (e) {
		if (e.permanent) throw e;
		const data = await fetchPage(api);
		try {
			return JSON.parse(data.html);
		} catch (_) {
			throw new ArticleError(`${what} answered with something else`, false);
		}
	}
}

/**
 * A video card from Vimeo, Dailymotion or TikTok (their oEmbed: title,
 * channel, thumbnail, length, and a player that plays in place), or a video
 * file played as it is. Throws ArticleError.
 */
export async function fetchVideo(link) {
	if (link.provider === "file") {
		const name = fileName(link.url, "");
		return { kind: "video", type: "video", via: "file", provider: "file", source: host(link.url), license: "", title: titleOf(name), description: "", url: link.url, image: "", media: { provider: "file", src: link.url, playable: true }, body: null };
	}
	if (link.provider === "TED") return fetchTed(link);
	const enc = encodeURIComponent(link.url);
	let o;
	let embed = "";
	if (link.provider === "Vimeo") {
		o = await oembed(`https://vimeo.com/api/oembed.json?url=${enc}`, "Vimeo");
		embed = `https://player.vimeo.com/video/${o.video_id || link.id}?autoplay=1&dnt=1`;
	} else if (link.provider === "Dailymotion") {
		o = await oembed(`https://www.dailymotion.com/services/oembed?format=json&url=${enc}`, "Dailymotion");
		// Its oEmbed leaves the length out.
		if (!o.duration) o.duration = (await getJSON(`https://api.dailymotion.com/video/${link.id}?fields=duration`, "Dailymotion").catch(() => ({}))).duration;
		embed = `https://www.dailymotion.com/embed/video/${link.id}?autoplay=1`;
	} else {
		o = await oembed(`https://www.tiktok.com/oembed?url=${enc}`, "TikTok");
		o.duration ||= await videoLength(link.url);
		embed = `https://www.tiktok.com/embed/v2/${o.embed_product_id || link.id}`;
	}
	const thumb = /^https:\/\//.test(o.thumbnail_url || "") ? o.thumbnail_url : "";
	return {
		kind: "video",
		type: "video",
		via: "api",
		provider: link.provider,
		source: link.provider,
		license: "",
		title: o.title || `${link.provider} video`,
		description: o.author_name || "",
		url: link.url,
		image: thumb,
		media: { provider: link.provider, embed, duration: Number(o.duration) || null, author: o.author_name || "", playable: true, tall: link.provider === "TikTok" || (o.height > o.width && o.width > 0) },
		body: null,
	};
}

/** A talk's title without what TED adds to it: 'Shane Griffin: "Chromatic"' is Chromatic. */
export function tedTitle(title, speaker) {
	const t = (title || "").trim();
	const own = speaker && t.startsWith(`${speaker}: `) ? t.slice(speaker.length + 2).trim() : t;
	return own.replace(/^["“]([^"“”]+)["”]$/, "$1");
}

/**
 * A TED talk's card: its title, speaker, picture and what it's about (TED's
 * oEmbed), with TED's own player. A short link (go.ted.com) is followed to
 * its talk first. Throws ArticleError, a permanent one when it's no talk.
 */
async function fetchTed(link) {
	let talk = link;
	if (!talk.id) {
		const led = mediaLinkOf((await fetchPage(link.url)).url);
		if (!led || led.provider !== "TED" || !led.id) throw new ArticleError("That TED link isn't a talk", true);
		talk = led;
	}
	const url = `https://www.ted.com/talks/${talk.id}${talk.lang ? `?language=${talk.lang}` : ""}`;
	const o = await oembed(`https://www.ted.com/services/v1/oembed.json?url=${encodeURIComponent(url)}`, "TED");
	const speaker = o.author_name || "";
	o.duration ||= await videoLength(url);
	return {
		kind: "video", // an older copy of the app, which has no TED cards, shows a video
		type: "ted",
		via: "api",
		provider: "TED",
		source: "TED",
		license: "",
		title: tedTitle(o.title, speaker) || "TED talk",
		description: speaker,
		url,
		image: /^https:\/\//.test(o.thumbnail_url || "") ? o.thumbnail_url : "",
		media: { provider: "TED", embed: `https://embed.ted.com/talks/${talk.lang ? `lang/${talk.lang}/` : ""}${talk.id}`, duration: Number(o.duration) || null, author: speaker, playable: true },
		body: o.description ? escapeMd(o.description) : null,
	};
}

// ---- Carousels -------------------------------------------------------------------

/** The JSON array that follows `key` in a page's script data, or null. */
function arrayAfter(html, key) {
	const i = html.indexOf(`"${key}":[`);
	if (i < 0) return null;
	let depth = 0;
	let inStr = false;
	const start = html.indexOf("[", i);
	for (let j = start; j < html.length; j++) {
		const c = html[j];
		if (inStr) {
			if (c === "\\") j++;
			else if (c === '"') inStr = false;
		} else if (c === '"') inStr = true;
		else if (c === "[") depth++;
		else if (c === "]" && --depth === 0) {
			try {
				return JSON.parse(html.slice(start, j + 1));
			} catch (_) {
				return null;
			}
		}
	}
	return null;
}

/**
 * A Pinterest pin: with several pictures, a carousel card with each saved;
 * with one, a picture card. Read from the pin's page (free), which keeps its
 * pictures in carouselSlots. Instagram doesn't let apps read posts: its
 * links stay links, and the toast says how to keep the pictures instead.
 */
export async function fetchCarousel(link) {
	if (link.provider === "Instagram") {
		throw Object.assign(new ArticleError("Instagram doesn't let apps read posts", true), { hint: "Instagram doesn't let apps read posts. Save it with the Instagram extension, or share the pictures into a note." });
	}
	let data = await fetchPage(link.url);
	// Pinterest sometimes sends a page without the slides (a shared link's
	// "sent" page among them): the pin's own address has them.
	const pinId = (/\/pin\/(\d+)/.exec(data.url) || [])[1];
	if (pinId && !data.html.includes('"carouselSlots":[{')) {
		data = await fetchPage(`https://www.pinterest.com/pin/${pinId}/`).catch(() => data);
	}
	const doc = new DOMParser().parseFromString(data.html, "text/html");
	const meta = (p) => (doc.querySelector(`meta[property="${p}"], meta[name="${p}"]`) || {}).content || "";
	const pinUrl = (meta("og:url") || data.url).split("?")[0];
	// Pinterest appends search suggestions to a pin's title ("Title | Hand written fonts in…"): only the title is kept.
	const named = (((/"closeupUnifiedTitle":"((?:[^"\\]|\\.)*)"/.exec(data.html) || [])[1] || "").replace(/\\(.)/g, "$1") || meta("og:title")).split(/\s+\|\s+/)[0];
	// "Check out this Pin from…" is no title.
	const title = realTitle(named);
	const slots = (arrayAfter(data.html, "carouselSlots") || []).filter((s) => s && typeof s === "object");
	const big = (s) => ["images_1200x", "images_736x", "images_564x"].map((k) => s[k] && s[k].url).find((u) => /^https:\/\//.test(u || ""));
	if (slots.length < 2) {
		const src = (slots[0] && big(slots[0])) || meta("og:image");
		if (!src) throw new ArticleError("That pin has no picture", true);
		return fetchImage(pinUrl, { src, title, description: meta("og:description"), source: "Pinterest" });
	}
	const files = [];
	const slides = [];
	for (const s of slots.slice(0, 12)) {
		const src = big(s);
		if (!src) continue;
		try {
			const blob = await downloadFile(src);
			const id = uid();
			files.push({ id, file: new File([blob], fileName(src, blob.type || "image/jpeg", s.title), { type: blob.type || "image/jpeg" }) });
			slides.push({ fileId: id, src, caption: (s.title || "").slice(0, 300) });
		} catch (_) {
			// A slide that won't come down is left out; the rest still make the card.
		}
	}
	if (!slides.length) throw new ArticleError("Couldn't save the pin's pictures", false);
	const details = (slots[0].details || meta("og:description") || "").trim();
	return {
		kind: "carousel",
		type: "carousel",
		via: "page",
		provider: "Pinterest",
		source: "Pinterest",
		license: "",
		title: title || "Pinterest carousel",
		description: details,
		url: pinUrl,
		image: "",
		slides,
		files,
		body: details || null,
	};
}
