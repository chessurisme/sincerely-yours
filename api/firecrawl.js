import { fetchWithDeadline } from "../src/services/request.js";
// Vercel serverless function: /api/firecrawl
//
//   POST { url, formats: ["html" | "rawHtml" | "markdown"], json: "<schema name>" }
//     Reads a page with Firecrawl (https://firecrawl.dev) for a link card:
//     its main content (html), the whole page as the site sent it (rawHtml,
//     for the app to find the article in with Defuddle), and with `json` a
//     summary, tags and the fields of one of the schemas in
//     _firecrawl-schemas.js. Answers
//     { url, html, rawHtml, markdown, json, metadata, creditsUsed, remaining }.
//   GET
//     The account's credits: { remaining, plan, periodStart, periodEnd,
//     reserve, off }, for the Usage page.
//
// The key (FIRECRAWL_API_KEY) never leaves the server. Credits are shared by
// everyone using the app, so this guards them: it stops below a reserve, and
// limits how fast and how much it spends. Firecrawl is asked not to keep a
// copy of the page (storeInCache: false). Stores nothing, logs nothing.
import { schemaFor } from "./_firecrawl-schemas.js";

import { checkQuota } from "./_per-caller.js";
import { ALLOWED_ORIGIN } from "./_origin.js";

const API = "https://api.firecrawl.dev/v2";

const RESERVE = 100; // credits left that are never spent
const PER_MINUTE = 10; // calls; the free plan's own limit
const AT_ONCE = 3;
const PER_HOUR = 60; // credits
const PER_DAY = 300;
const PER_CALLER_DAY = 25; // calls one caller may make a day (api/_per-caller.js)
const USAGE_TTL = 60000;
// The whole page is left out past this, to stay under Vercel's 4.5 MB answer.
const MAX_RAW = 2.5 * 1024 * 1024;

// Never a page's main content: taken out before Firecrawl makes its html.
const EXCLUDE_TAGS = ["nav", "header", "footer", "aside", "form", "iframe", "noscript", ".ad", ".ads", ".advert", ".advertisement", ".sponsored", ".newsletter", ".related", ".related-posts", ".related-articles", ".recommended", ".read-next", ".up-next", ".share", ".social-share", ".cookie-banner", ".comments", "#comments", ".breadcrumb", ".breadcrumbs"];

// Per instance. A cold start forgets the hour and day, but the reserve is
// read from Firecrawl itself, so the account can never be drained below it.
let usage = null; // { remaining, plan, periodStart, periodEnd, at }
const calls = []; // timestamps of the last minute's calls
const spent = []; // [timestamp, credits] of the last day
let running = 0;

function key() {
	return (process.env.FIRECRAWL_API_KEY || "").trim();
}

async function readUsage(force) {
	if (!force && usage && Date.now() - usage.at < USAGE_TTL) return usage;
	const res = await fetchWithDeadline(`${API}/team/credit-usage`, { headers: { Authorization: `Bearer ${key()}` } });
	if (!res.ok) throw new Error(`usage ${res.status}`);
	const { data } = await res.json();
	usage = {
		remaining: data.remainingCredits,
		plan: data.planCredits,
		periodStart: data.billingPeriodStart || null,
		periodEnd: data.billingPeriodEnd || null,
		at: Date.now(),
	};
	return usage;
}

function spentSince(ms) {
	const since = Date.now() - ms;
	return spent.reduce((sum, [t, c]) => (t >= since ? sum + c : sum), 0);
}

/** Why a call can't run now, or null: { status, error, retryAfter? }. */
function refusal(u) {
	const now = Date.now();
	while (calls.length && calls[0] < now - 60000) calls.shift();
	while (spent.length && spent[0][0] < now - 86400000) spent.shift();
	if (u.remaining - RESERVE < 5) return { status: 409, error: "low_credits", resetAt: u.periodEnd };
	if (running >= AT_ONCE || calls.length >= PER_MINUTE) return { status: 429, error: "slow_down", retryAfter: 60 };
	if (spentSince(3600000) >= PER_HOUR) return { status: 429, error: "slow_down", retryAfter: 3600 };
	if (spentSince(86400000) >= PER_DAY) return { status: 429, error: "slow_down", retryAfter: 86400 };
	return null;
}

function readBody(req) {
	if (req.body && typeof req.body === "object") return req.body;
	try {
		return JSON.parse(req.body || "{}");
	} catch (_) {
		return {};
	}
}

function validUrl(raw) {
	if (typeof raw !== "string" || raw.length > 2048) return null;
	try {
		const url = new URL(raw);
		if (url.protocol !== "https:" && url.protocol !== "http:") return null;
		if (url.username || url.password) return null;
		if (/^localhost$|\.(localhost|local|internal)$/i.test(url.hostname) || /^[\d.]+$|^\[/.test(url.hostname)) return null;
		return url;
	} catch (_) {
		return null;
	}
}

// The page details a card uses, out of everything Firecrawl lists.
const META_KEYS = ["title", "description", "language", "url", "sourceURL", "statusCode", "ogImage", "og:image", "ogTitle", "ogDescription", "ogSiteName", "og:site_name", "og:type", "author", "article:author", "article:published_time", "publishedTime", "favicon", "keywords"];

function pickMeta(meta = {}) {
	const out = {};
	for (const k of META_KEYS) {
		let v = meta[k];
		if (Array.isArray(v)) v = v[0];
		if (typeof v === "string" || typeof v === "number") out[k] = typeof v === "string" ? v.slice(0, 2000) : v;
	}
	return out;
}

export default async function handler(req, res) {
	res.setHeader("Cache-Control", "no-store");
	// A GET from the app sends no Origin, only the page it came from. That
	// page's own origin is compared whole: "https://<the app>.evil.example"
	// starts with the app's address too.
	let from = "";
	try {
		from = new URL(req.headers.referer).origin;
	} catch (_) {}
	if (!ALLOWED_ORIGIN.includes(req.headers.origin) && !(req.method === "GET" && ALLOWED_ORIGIN.includes(from))) {
		return res.status(403).json({ error: "forbidden" });
	}
	if (!key()) return res.status(503).json({ error: "not_configured" });

	if (req.method === "GET") {
		try {
			const u = await readUsage(true);
			return res.status(200).json({ remaining: u.remaining, plan: u.plan, periodStart: u.periodStart, periodEnd: u.periodEnd, reserve: RESERVE, off: u.remaining - RESERVE < 5 });
		} catch (_) {
			return res.status(502).json({ error: "unreachable" });
		}
	}
	if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });

	const body = readBody(req);
	const url = validUrl(body.url);
	if (!url) return res.status(400).json({ error: "bad_url" });
	const formats = (Array.isArray(body.formats) ? body.formats : []).filter((f) => f === "html" || f === "rawHtml" || f === "markdown").slice(0, 3);
	if (body.json) {
		const schema = schemaFor(body.json);
		if (!schema) return res.status(400).json({ error: "bad_schema" });
		formats.push({ type: "json", schema });
	}
	if (!formats.length) return res.status(400).json({ error: "no_formats" });

	let u;
	try {
		u = await readUsage(false);
	} catch (_) {
		return res.status(502).json({ error: "unreachable" });
	}
	const no = refusal(u);
	if (no) return res.status(no.status).json(no);
	// This caller's own share of the day, counted here rather than in their browser.
	if (!(await checkQuota("firecrawl", req, res, PER_CALLER_DAY))) return;

	running++;
	calls.push(Date.now());
	try {
		const fc = await fetchWithDeadline(`${API}/scrape`, {
			method: "POST",
			headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
			body: JSON.stringify({ url: url.href, formats, onlyMainContent: true, excludeTags: EXCLUDE_TAGS, proxy: "auto", storeInCache: false, blockAds: true, timeout: 45000 }),
		});
		const out = await fc.json().catch(() => ({}));
		if (fc.status === 402) {
			usage = { ...u, remaining: 0, at: Date.now() };
			return res.status(409).json({ error: "low_credits", resetAt: u.periodEnd });
		}
		if (fc.status === 429) return res.status(429).json({ error: "slow_down", retryAfter: 60 });
		// Sites Firecrawl won't read (Instagram, Pinterest...): use another way, for good.
		if (fc.status === 403 || out.code === "UNSUPPORTED_SITE") return res.status(415).json({ error: "unsupported" });
		if (!fc.ok || !out.success || !out.data) return res.status(502).json({ error: "upstream" });

		const data = out.data;
		const meta = data.metadata || {};
		const credits = Number(meta.creditsUsed) || (body.json ? 5 : 1);
		spent.push([Date.now(), credits]);
		usage = { ...u, remaining: u.remaining - credits };
		// The page itself answered 4xx: no such page (the card stays a link).
		if (meta.statusCode >= 400 && meta.statusCode < 500) return res.status(404).json({ error: "upstream", status: meta.statusCode, creditsUsed: credits });
		return res.status(200).json({
			url: meta.url || url.href,
			html: data.html || "",
			rawHtml: data.rawHtml && data.rawHtml.length <= MAX_RAW ? data.rawHtml : "",
			markdown: data.markdown || "",
			json: data.json || null,
			metadata: pickMeta(meta),
			creditsUsed: credits,
			remaining: usage.remaining,
		});
	} catch (_) {
		return res.status(502).json({ error: "unreachable" });
	} finally {
		running--;
	}
}
