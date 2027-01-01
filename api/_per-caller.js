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
// Orbit's chat is apart from that: each person's count starts again every two
// hours, and everyone's together follows Google's own day (CHAT_POOL_SHARE).

import { createHash } from "node:crypto";
import { fetchWithDeadline } from "../src/services/request.js";

const seen = new Map();

/** Each feature's share of the shared daily ceiling (together, 1 at most). */
export const POOL_SHARE = { summarize: 0.35, feelings: 0.05, firecrawl: 0.1, transcript: 0.1, surprise: 0.1, share: 0.1, marker: 0.05 };
const OTHER_SHARE = 0.05;
/** Features whose count for each person starts again every few hours, from midnight UTC. */
export const HOURLY = { chat: 2 };
// 350 of 1000. Google's free Flash-Lite takes 500 a day for the whole app (AI Studio, Jan 2027),
// and the summaries, moods and Surprise Me used up to 143 of them.
const CHAT_POOL_SHARE = 0.35;

/** A feature's pool for the day, out of `total` for all of them; at least one call. */
export function poolLimit(name, total) {
	const share = name === "chat" ? CHAT_POOL_SHARE : Object.hasOwn(POOL_SHARE, name) ? POOL_SHARE[name] : OTHER_SHARE;
	return Math.max(1, Math.floor(total * share));
}

/** The stretch of time a person's call counts in: { id, end (ms) }. A day, or a feature's own hours. */
export function slotOf(name, now = Date.now()) {
	const hours = Object.hasOwn(HOURLY, name) ? HOURLY[name] : 24;
	const ms = hours * 3600000;
	const start = Math.floor(now / ms) * ms;
	return { id: new Date(start).toISOString().slice(0, hours === 24 ? 10 : 13), end: start + ms };
}

/**
 * The day everyone's calls count in. Orbit's is Google's, which starts at midnight Pacific
 * time. On the two days a year its clocks change, `end` is an hour off, which only moves
 * the time Orbit says it wakes up.
 */
export function poolSlot(name, now = Date.now()) {
	if (name !== "chat") return slotOf("", now);
	const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(now).map((x) => [x.type, x.value]));
	const gone = (Number(p.hour) * 60 + Number(p.minute)) * 60 + Number(p.second);
	return { id: `${p.year}-${p.month}-${p.day}`, end: Math.floor(now / 1000) * 1000 + (86400 - gone) * 1000 };
}

// 1: counted. 0: this person's are used up. -1: everyone's are.
const SCRIPT = `local a=tonumber(redis.call('GET',KEYS[1]) or '0')
local b=tonumber(redis.call('GET',KEYS[2]) or '0')
if b>=tonumber(ARGV[2]) then return -1 end
if a>=tonumber(ARGV[1]) then return 0 end
redis.call('INCR',KEYS[1]); redis.call('EXPIRE',KEYS[1],ARGV[3])
redis.call('INCR',KEYS[2]); redis.call('EXPIRE',KEYS[2],ARGV[4])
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
export const allowCall = async (name, req, most, who) => (await countCall(name, req, most, who)) === 1;

/** The same, as the script answers it: 1, 0 or -1. */
async function countCall(name, req, most, who = callerOf(req)) {
	const { id: slot, end } = slotOf(name);
	const pool = poolSlot(name);
	const caller = createHash("sha256").update(who).digest("hex");
	const k = `${slot}:${name}:${caller}`;
	// Upstash added from Vercel's Storage or Marketplace names them KV_REST_API_*
	// (never the read-only token: counting has to write).
	const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
	const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
	if (url && token) {
		if (!/^https:\/\//.test(url)) throw new Error("quota_unavailable");
		const ttl = (until) => String(Math.ceil((until - Date.now()) / 1000) + 60);
		const res = await fetchWithDeadline(url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(["EVAL", SCRIPT, "2", `sy:quota:${k}`, `sy:quota:${pool.id}:global:${name}`, String(most), String(poolLimit(name, Number(process.env.SHARED_API_DAILY_LIMIT) || 1000)), ttl(end), ttl(pool.end)]) }, 5000);
		const data = await res.json();
		if (!res.ok || data.error || ![-1, 0, 1].includes(data.result)) throw new Error("quota_unavailable");
		return data.result;
	}
	if (["production", "preview"].includes(process.env.VERCEL_ENV)) throw new Error("quota_unavailable");
	if (seen.size >= 5000) {
		for (const [key, value] of seen) if (value.end <= Date.now()) seen.delete(key);
		if (seen.size >= 5000) return 0;
	}
	const entry = seen.get(k) || { end, count: 0 };
	if (entry.count >= most) return 0;
	entry.count++;
	seen.set(k, entry);
	return 1;
}

/** Write a structured response without spending provider credit on failure. */
export async function checkQuota(name, req, res, most, who) {
	try {
		const counted = await countCall(name, req, most, who);
		if (counted === 1) return true;
		if (Object.hasOwn(HOURLY, name)) {
			const retryAfter = Math.max(1, Math.ceil(((counted === -1 ? poolSlot(name) : slotOf(name)).end - Date.now()) / 1000));
			res.setHeader("Retry-After", String(retryAfter));
			res.status(429).json({ error: "used_up", retryAfter });
			return false;
		}
		res.setHeader("Retry-After", "60");
		res.status(429).json({ error: "daily_limit", retryAfter: 60 });
	} catch (_) { res.status(503).json({ error: "quota_unavailable" }); }
	return false;
}
