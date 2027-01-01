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

import { createHash } from "node:crypto";
import { fetchWithDeadline } from "../src/services/request.js";

const seen = new Map();

/** Each feature's share of the shared daily ceiling (together, 1). */
export const POOL_SHARE = { summarize: 0.35, chat: 0.15, feelings: 0.05, firecrawl: 0.1, transcript: 0.1, surprise: 0.1, share: 0.1, marker: 0.05 };
const OTHER_SHARE = 0.05;

/** A feature's pool for the day, out of `total` for all of them; at least one call. */
export function poolLimit(name, total) {
	const share = Object.hasOwn(POOL_SHARE, name) ? POOL_SHARE[name] : OTHER_SHARE;
	return Math.max(1, Math.floor(total * share));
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
 * `perDay` today (UTC). `who`: who is counted, when it is an account and not an address.
 */
export async function allowCall(name, req, perDay, who = callerOf(req)) {
	const day = new Date().toISOString().slice(0, 10);
	const caller = createHash("sha256").update(who).digest("hex");
	const k = `${day}:${name}:${caller}`;
	// Upstash added from Vercel's Storage or Marketplace names them KV_REST_API_*
	// (never the read-only token: counting has to write).
	const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
	const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
	if (url && token) {
		if (!/^https:\/\//.test(url)) throw new Error("quota_unavailable");
		const ttl = Math.ceil((new Date().setUTCHours(24, 0, 0, 0) - Date.now()) / 1000) + 60;
		const res = await fetchWithDeadline(url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(["EVAL", SCRIPT, "2", `sy:quota:${k}`, `sy:quota:${day}:global:${name}`, String(perDay), String(poolLimit(name, Number(process.env.SHARED_API_DAILY_LIMIT) || 1000)), String(ttl)]) }, 5000);
		const data = await res.json();
		if (!res.ok || data.error || ![0, 1].includes(data.result)) throw new Error("quota_unavailable");
		return data.result === 1;
	}
	if (["production", "preview"].includes(process.env.VERCEL_ENV)) throw new Error("quota_unavailable");
	if (seen.size >= 5000) {
		for (const [key, value] of seen) if (value.day !== day) seen.delete(key);
		if (seen.size >= 5000) return false;
	}
	const cur = seen.get(k);
	const entry = cur && cur.day === day ? cur : { day, count: 0 };
	if (entry.count >= perDay) return false;
	entry.count++;
	seen.set(k, entry);
	// Yesterday's callers are let go, so the map stays small.
	if (seen.size > 5000) for (const [key, v] of seen) if (v.day !== day) seen.delete(key);
	return true;
}

/** Write a structured response without spending provider credit on failure. */
export async function checkQuota(name, req, res, perDay, who) {
	try {
		if (await allowCall(name, req, perDay, who)) return true;
		res.setHeader("Retry-After", "60");
		res.status(429).json({ error: "daily_limit", retryAfter: 60 });
	} catch (_) { res.status(503).json({ error: "quota_unavailable" }); }
	return false;
}
