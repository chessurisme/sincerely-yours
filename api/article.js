// Vercel serverless function: POST /api/article { url }
//
// Fetches a web page (or RSS feed) for an article card. Most sites don't let
// a browser read their pages from another origin, so the app asks here
// instead: this fetches the page and hands its text back as { url, html }. Picking the article out
// of it (Readability) happens in the browser. It stores nothing and logs
// nothing.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Only the live app may call this (the same list as google-token.js).
const ALLOWED_ORIGIN = ["https://sincerely-yours-murex.vercel.app", "http://localhost:8080"];

const MAX_BYTES = 3 * 1024 * 1024;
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

	const { url: raw } = readBody(req);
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
					Accept: "text/html,application/xhtml+xml,application/rss+xml;q=0.9,application/xml;q=0.8",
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
		if (!page.ok) return res.status(page.status >= 500 ? 502 : 404).json({ error: "upstream", status: page.status });
		// Web pages, and RSS feeds (Medium's stories are read from their feed).
		if (!/text\/html|application\/xhtml|[/+]xml/i.test(page.headers.get("content-type") || "")) {
			return res.status(415).json({ error: "not_html" });
		}

		const reader = page.body.getReader();
		const chunks = [];
		let size = 0;
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.length;
			if (size > MAX_BYTES) {
				reader.cancel();
				return res.status(413).json({ error: "too_large" });
			}
			chunks.push(value);
		}
		const html = Buffer.concat(chunks).toString("utf8");
		return res.status(200).json({ url: url.href, html });
	} catch (_) {
		return res.status(502).json({ error: "unreachable" });
	} finally {
		clearTimeout(timer);
	}
}
