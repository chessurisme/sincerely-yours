// Vercel serverless function: POST /api/article { url, mode }
//
// Fetches a web page (or RSS feed, or JSON API) for a link card, for free:
// most sites don't let a browser read their pages from another origin, so
// the app asks here instead, and gets { url, html, contentType } back. With
// mode "file" it fetches a picture or PDF and hands back the bytes, to be
// saved in the note. A page that turns out to be a file answers 415 with its
// contentType, so the app knows which card it is. It stores nothing and logs
// nothing.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Only the live app may call this (the same list as google-token.js).
const ALLOWED_ORIGIN = ["https://sincerely-yours-murex.vercel.app", "http://localhost:8080"];

const MAX_BYTES = 3 * 1024 * 1024;
// Vercel's responses stop at 4.5 MB; bigger files are fetched by the browser.
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const FILE_TYPES = /^(image\/(png|jpe?g|pjpeg|gif|webp|avif|bmp|x-png|heic|heif)|application\/pdf|video\/(mp4|webm))$/i;
// Many sites send pictures as a plain download ("application/octet-stream");
// those pass when their first bytes say they are a picture.
const VAGUE_TYPES = /^(application\/octet-stream|binary\/octet-stream|application\/x-download|image\/\*|)$/i;
function pictureType(buf) {
	if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
	if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
	if (buf.subarray(0, 3).toString("latin1") === "GIF") return "image/gif";
	if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
	if (buf.subarray(4, 8).toString("latin1") === "ftyp" && /^avi[fs]/.test(buf.subarray(8, 12).toString("latin1"))) return "image/avif";
	return "";
}
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 10000;

function readBody(req) {
	if (req.body && typeof req.body === "object") return req.body;
	try {
		return JSON.parse(req.body || "{}");
	} catch (_) {
		return {};
	}
}

// Private, loopback and link-local addresses: never fetched, so the function
// can't be pointed at anything inside the network it runs in.
function privateAddress(ip) {
	if (isIP(ip) === 6) {
		const v6 = ip.toLowerCase();
		if (v6 === "::1" || v6 === "::") return true;
		if (v6.startsWith("::ffff:")) return privateAddress(v6.slice(7));
		return /^(fc|fd|fe8|fe9|fea|feb)/.test(v6);
	}
	const [a, b] = ip.split(".").map(Number);
	return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

async function safeUrl(raw) {
	let url;
	try {
		url = new URL(raw);
	} catch (_) {
		return null;
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") return null;
	if (url.username || url.password) return null;
	const host = url.hostname.replace(/^\[|\]$/g, "");
	if (/^localhost$|\.(localhost|local|internal)$/i.test(host)) return null;
	try {
		const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
		if (!addrs.length || addrs.some((a) => privateAddress(a.address))) return null;
	} catch (_) {
		return null;
	}
	return url;
}

export default async function handler(req, res) {
	res.setHeader("Cache-Control", "no-store");

	if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
	if (!ALLOWED_ORIGIN.includes(req.headers.origin)) return res.status(403).json({ error: "forbidden" });

	const { url: raw, mode } = readBody(req);
	const asFile = mode === "file";
	if (typeof raw !== "string" || raw.length > 2048) return res.status(400).json({ error: "bad_url" });

	let url = await safeUrl(raw);
	if (!url) return res.status(400).json({ error: "bad_url" });

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
	try {
		let page;
		// Redirects are followed by hand so each hop is checked like the first.
		for (let hop = 0; ; hop++) {
			page = await fetch(url, {
				redirect: "manual",
				signal: controller.signal,
				headers: {
					"User-Agent": "Mozilla/5.0 (compatible; SincerelyYours/1.0; +https://sincerely-yours-murex.vercel.app/privacy)",
					Accept: asFile ? "image/*,application/pdf,video/*;q=0.9" : "text/html,application/xhtml+xml,application/rss+xml;q=0.9,application/json;q=0.9,application/xml;q=0.8",
				},
			});
			const next = page.status >= 300 && page.status < 400 && page.headers.get("location");
			if (!next) break;
			if (hop >= MAX_REDIRECTS) return res.status(502).json({ error: "too_many_redirects" });
			url = await safeUrl(new URL(next, url).href);
			if (!url) return res.status(400).json({ error: "bad_url" });
		}
		// 4xx: the page isn't there (the card stays a link); 5xx: try later.
		// `status` says which: a 403 / 429 is usually a bot check, not a missing page.
		// `url` is where the link led (a shop's short link names its product).
		if (!page.ok) return res.status(page.status >= 500 ? 502 : 404).json({ error: "upstream", status: page.status, url: url.href });
		const contentType = (page.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
		const length = Number(page.headers.get("content-length")) || 0;
		if (asFile) {
			if (!FILE_TYPES.test(contentType) && !VAGUE_TYPES.test(contentType)) return res.status(415).json({ error: "not_file", contentType });
			if (length > MAX_FILE_BYTES) return res.status(413).json({ error: "too_large", contentType, size: length });
		} else if (!/text\/html|application\/xhtml|[/+]xml|[/+]json/i.test(contentType)) {
			// Web pages, RSS feeds (Medium's stories are read from their feed) and
			// JSON APIs (Reddit). Anything else is a file: say which.
			return res.status(415).json({ error: "not_html", contentType, size: length });
		}
		const limit = asFile ? MAX_FILE_BYTES : MAX_BYTES;

		const reader = page.body.getReader();
		const chunks = [];
		let size = 0;
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.length;
			if (size > limit) {
				reader.cancel();
				return res.status(413).json({ error: "too_large", contentType });
			}
			chunks.push(value);
		}
		const buf = Buffer.concat(chunks);
		if (asFile) {
			let type = contentType;
			if (VAGUE_TYPES.test(type)) {
				type = pictureType(buf);
				if (!type) return res.status(415).json({ error: "not_file", contentType });
			}
			if (type === "image/jpg" || type === "image/pjpeg") type = "image/jpeg";
			if (type === "image/x-png") type = "image/png";
			res.setHeader("Content-Type", type);
			res.setHeader("X-Final-Url", encodeURI(url.href));
			res.statusCode = 200;
			return res.end(buf);
		}
		return res.status(200).json({ url: url.href, html: buf.toString("utf8"), contentType });
	} catch (_) {
		return res.status(502).json({ error: "unreachable" });
	} finally {
		clearTimeout(timer);
	}
}
