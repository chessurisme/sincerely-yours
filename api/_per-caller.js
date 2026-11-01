// A daily limit per caller, on the server, so one person can't spend the
// shared Firecrawl or Gemini allowance by clearing the app's data (the
// app's own count lives in the browser). A caller is known by their network
// address. Per instance: a cold start forgets, so this is a brake, not a wall;
// the services' own totals (api/firecrawl.js) still hold the account.

const seen = new Map(); // `${name}:${caller}` -> { day, count }

/** The caller's address, as Vercel passes it on. */
export function callerOf(req) {
	const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
	return fwd || String(req.headers["x-real-ip"] || "") || "unknown";
}

/**
 * Counts one call for `req`'s caller under `name`; false once they're past
 * `perDay` today (UTC).
 */
export function allowCall(name, req, perDay) {
	const day = new Date().toISOString().slice(0, 10);
	const k = `${name}:${callerOf(req)}`;
	const cur = seen.get(k);
	const entry = cur && cur.day === day ? cur : { day, count: 0 };
	if (entry.count >= perDay) return false;
	entry.count++;
	seen.set(k, entry);
	// Yesterday's callers are let go, so the map stays small.
	if (seen.size > 5000) for (const [key, v] of seen) if (v.day !== day) seen.delete(key);
	return true;
}
