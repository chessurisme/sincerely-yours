// Small request and response helpers shared by the Extensions API
// (api/v1.js) and the MCP server (api/mcp.js).

/** The request's body as text. Vercel may have parsed it already; the dev server hands over the text. */
export async function bodyText(req) {
	let body;
	try {
		body = req.body;
	} catch (_) {
		// Vercel throws on JSON it can't parse: answered as a bad request by the caller.
		return "\u0000";
	}
	if (typeof body === "string") return body;
	if (Buffer.isBuffer(body)) return body.toString("utf8");
	if (body && typeof body === "object") return JSON.stringify(body);
	const chunks = [];
	for await (const chunk of req) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
	return Buffer.concat(chunks).toString("utf8");
}

/** The body as JSON; undefined when it isn't JSON, null when there is none. */
export async function bodyJson(req) {
	const text = await bodyText(req);
	if (!text.trim()) return null;
	try {
		return JSON.parse(text);
	} catch (_) {
		return undefined;
	}
}

/** A form body (application/x-www-form-urlencoded), or a JSON one, as plain fields. */
export async function bodyFields(req) {
	const text = await bodyText(req);
	const type = String(req.headers["content-type"] || "");
	if (/json/i.test(type) || /^\s*\{/.test(text)) {
		try {
			return JSON.parse(text) || {};
		} catch (_) {
			return {};
		}
	}
	return Object.fromEntries(new URLSearchParams(text));
}

/** Where this server is reached: "https://sincerely-yours-murex.vercel.app". */
export function originOf(req) {
	const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
	const proto = String(req.headers["x-forwarded-proto"] || (/^localhost|^127\./.test(host) ? "http" : "https")).split(",")[0].trim();
	return `${proto}://${host}`;
}

/** The address's query, with repeats kept (`?id=a&id=b`). */
export const queryOf = (req) => new URL(req.url || "/", "http://x").searchParams;

/** Other sites' pages and tools may call these (the caller still needs a key). */
export function openCors(res, methods = "GET, POST, PUT, PATCH, DELETE, OPTIONS") {
	res.setHeader("Access-Control-Allow-Origin", "*");
	res.setHeader("Access-Control-Allow-Methods", methods);
	res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id");
	res.setHeader("Access-Control-Expose-Headers", "RateLimit, RateLimit-Policy, RateLimit-Cost, WWW-Authenticate, X-Original-Size, X-Image-Optimized");
	res.setHeader("Access-Control-Max-Age", "86400");
}

export function send(res, status, data, type = "application/json") {
	res.statusCode = status;
	if (data === undefined) return res.end();
	res.setHeader("Content-Type", `${type}; charset=utf-8`);
	res.end(typeof data === "string" ? data : JSON.stringify(data));
}

/** An error, as the docs' Error Handling page describes it (RFC 9457). */
export function problem(res, status, type, detail) {
	send(res, status, { type, status, detail }, "application/problem+json");
}

// A brake per key, kept in this server's memory: a cold start forgets, and
// two servers count apart, so it slows a runaway script rather than
// metering anyone. Google Drive's own limits stand behind it.
export const BURST = { credits: 600, window: 300 };
const spent = new Map(); // key id → { resetAt, used }

/**
 * Charges `cost` credits to a key and sets the RateLimit headers.
 * False once the key is out of credits for this window.
 */
export function charge(res, id, cost) {
	const now = Date.now();
	let cur = spent.get(id);
	if (!cur || cur.resetAt <= now) cur = { resetAt: now + BURST.window * 1000, used: 0 };
	const ok = cur.used + cost <= BURST.credits;
	if (ok) cur.used += cost;
	spent.set(id, cur);
	if (spent.size > 5000) for (const [k, v] of spent) if (v.resetAt <= now) spent.delete(k);
	const left = Math.max(0, BURST.credits - cur.used);
	res.setHeader("RateLimit-Policy", `"burst";q=${BURST.credits};w=${BURST.window}`);
	res.setHeader("RateLimit", `"burst";r=${ok ? left : 0};t=${Math.ceil((cur.resetAt - now) / 1000)}`);
	res.setHeader("RateLimit-Cost", String(ok ? cost : 0));
	return ok;
}

/** The request's body as raw bytes (a file's upload keeps its bytes exactly). */
export async function bodyBuffer(req) {
	if (Buffer.isBuffer(req.body)) return req.body;
	if (typeof req.body === "string") return Buffer.from(req.body, "utf8");
	const chunks = [];
	for await (const chunk of req) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
	return Buffer.concat(chunks);
}

/** A file's bytes, as the response. */
export function sendBytes(res, status, bytes, type, name) {
	res.statusCode = status;
	res.setHeader("Content-Type", type || "application/octet-stream");
	res.setHeader("X-Content-Type-Options", "nosniff");
	if (name) res.setHeader("Content-Disposition", `inline; filename="${name.replace(/"/g, "")}"`);
	res.end(bytes);
}

/** This key's credits in the current window (what `charge` counts). */
export function creditsOf(id) {
	const cur = spent.get(id);
	const now = Date.now();
	if (!cur || cur.resetAt <= now) return { limit: BURST.credits, used: 0, remaining: BURST.credits, resetsIn: BURST.window };
	return { limit: BURST.credits, used: cur.used, remaining: Math.max(0, BURST.credits - cur.used), resetsIn: Math.ceil((cur.resetAt - now) / 1000) };
}
