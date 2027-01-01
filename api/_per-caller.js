// A daily limit per caller, on the server, so one person can't spend the
// shared Firecrawl or Gemini allowance by clearing the app's data (the
// app's own count lives in the browser). A caller is known by their network
// address. Hosted instances share atomic counters; the bounded in-memory
// fallback is used only for development.
//
// Each feature also has a pool for everyone together, its own, so many
// callers using up the summaries leave the moods, Surprise Me and link
// reading working. SHARED_API_DAILY_LIMIT (1000 a day if unset) is all of
// them together, split by POOL_SHARE, so the day's spend stays as it was.
// Orbit's chat is apart from that day: it is counted in hours (HOURLY).

import { createHash } from "node:crypto";
import { fetchWithDeadline } from "../src/services/request.js";

const seen = new Map();

/** Each feature's share of the shared daily ceiling (together, 1 at most). */
export const POOL_SHARE = { summarize: 0.35, feelings: 0.05, firecrawl: 0.1, transcript: 0.1, surprise: 0.1, share: 0.1, marker: 0.05 };
const OTHER_SHARE = 0.05;
/** Features whose count starts again every few hours (from midnight UTC), and their pool each time, as a part of the same number. */
export const HOURLY = { chat: { hours: 2, share: 0.3 } };

/** A feature's pool for the day (or its hours), out of `total` for all of them; at least one call. */
export function poolLimit(name, total) {
	const share = Object.hasOwn(HOURLY, name) ? HOURLY[name].share : Object.hasOwn(POOL_SHARE, name) ? POOL_SHARE[name] : OTHER_SHARE;
	return Math.max(1, Math.floor(total * share));
}

/** The stretch of time a call counts in: { id, end (ms) }. A day, or a feature's own hours. */
export function slotOf(name, now = Date.now()) {
	const hours = Object.hasOwn(HOURLY, name) ? HOURLY[name].hours : 24;
	const ms = hours * 3600000;
	const start = Math.floor(now / ms) * ms;
	return { id: new Date(start).toISOString().slice(0, hours === 24 ? 10 : 13), end: start + ms };
}

const SCRIPT = `local a=tonumber(redis.call('GET',KEYS[1]) or '0')
local b=tonumber(redis.call('GET',KEYS[2]) or '0')
if a>=tonumber(ARGV[1]) or b>=tonumber(ARGV[2]) then return 0 end
redis.call('INCR',KEYS[1]); redis.call('EXPIRE',KEYS[1],ARGV[3])
redis.call('INCR',KEYS[2]); redis.call('EXPIRE',KEYS[2],ARGV[3])
return 1`;

/** The caller's address, as Vercel passes it on. */
export function callerOf(req) {
	const fwd = String(req.headers["x-vercel-forwarded-for"] || req.headers["x-forwarded-for"] || "").split(",")[0].trim();
	return fwd || String(req.headers["x-real-ip"] || "") || "unknown";
}

/**
 * Counts one call for `req`'s caller under `name`; false once they're past
 * `most` in its day, or its hours (slotOf). `who`: who is counted, when it is an account and not an address.
 */
export async function allowCall(name, req, most, who = callerOf(req)) {
	const { id: slot, end } = slotOf(name);
	const caller = createHash("sha256").update(who).digest("hex");
	const k = `${slot}:${name}:${caller}`;
	// Upstash added from Vercel's Storage or Marketplace names them KV_REST_API_*
	// (never the read-only token: counting has to write).
	const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
	const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
	if (url && token) {
		if (!/^https:\/\//.test(url)) throw new Error("quota_unavailable");
		const ttl = Math.ceil((end - Date.now()) / 1000) + 60;
		const res = await fetchWithDeadline(url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(["EVAL", SCRIPT, "2", `sy:quota:${k}`, `sy:quota:${slot}:global:${name}`, String(most), String(poolLimit(name, Number(process.env.SHARED_API_DAILY_LIMIT) || 1000)), String(ttl)]) }, 5000);
		const data = await res.json();
		if (!res.ok || data.error || ![0, 1].includes(data.result)) throw new Error("quota_unavailable");
		return data.result === 1;
	}
	if (["production", "preview"].includes(process.env.VERCEL_ENV)) throw new Error("quota_unavailable");
	if (seen.size >= 5000) {
		for (const [key, value] of seen) if (value.end <= Date.now()) seen.delete(key);
		if (seen.size >= 5000) return false;
	}
	const entry = seen.get(k) || { end, count: 0 };
	if (entry.count >= most) return false;
	entry.count++;
	seen.set(k, entry);
	return true;
}

/** Write a structured response without spending provider credit on failure. */
export async function checkQuota(name, req, res, most, who) {
	try {
		if (await allowCall(name, req, most, who)) return true;
		if (Object.hasOwn(HOURLY, name)) {
			const retryAfter = Math.max(1, Math.ceil((slotOf(name).end - Date.now()) / 1000));
			res.setHeader("Retry-After", String(retryAfter));
			res.status(429).json({ error: "used_up", retryAfter });
			return false;
		}
		res.setHeader("Retry-After", "60");
		res.status(429).json({ error: "daily_limit", retryAfter: 60 });
	} catch (_) { res.status(503).json({ error: "quota_unavailable" }); }
	return false;
}
