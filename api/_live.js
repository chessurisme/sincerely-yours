// Live pings between the person's open devices, through Ably
// (src/models/live-sync.js says what a ping holds: card ids, never their words).
//
// Each person has one private channel. Its name is a keyed hash of their
// Google ID, made with the Ably key itself, so Ably never learns who they are
// and nobody can guess it. The app gets a short pass (an Ably token) that can
// only publish and listen on that one channel: api/share.js, action "live".
// The Extensions API pings the same channel when an agent changes a card
// (api/_api-core.js), so those come in at once too.
//
// Needs ABLY_API_KEY in the project's settings. Without it every call here
// says so (null / false), and the app keeps its once-a-minute look at Drive.
import { createHmac } from "node:crypto";

const HOST = "https://main.realtime.ably.net";
const TOKEN_INFO = "https://oauth2.googleapis.com/tokeninfo";
/** How long a pass lasts. The app asks for a new one when it runs out. */
export const LIVE_TTL_MS = 4 * 60 * 60 * 1000;
const WAIT_MS = 2000;

const key = () => String(process.env.ABLY_API_KEY || "").trim();

/** Whether this server can ping at all. */
export const liveReady = () => /^[^:\s]+:\S+$/.test(key());

/** The person as this server stores them: a keyed hash of their Google ID (the same one api/share.js uses). */
export function ownerOf(sub) {
	return createHmac("sha256", process.env.KV_REST_API_TOKEN || "").update(String(sub)).digest("base64url");
}

/** Their channel's name: a hash of the owner hash, keyed with the Ably key. */
export function liveChannel(owner) {
	const env = (process.env.VERCEL_ENV || "local").trim();
	return `sy-live:${createHmac("sha256", key()).update(`${env}:${owner}`).digest("base64url").slice(0, 32)}`;
}

/** What Ably is asked for: a pass for this channel only, to publish and listen. */
export function tokenParams(channel, now = Date.now()) {
	return { keyName: key().split(":")[0], timestamp: now, ttl: LIVE_TTL_MS, capability: JSON.stringify({ [channel]: ["publish", "subscribe"] }) };
}

const basic = () => `Basic ${Buffer.from(key()).toString("base64")}`;

async function within(url, init) {
	const ctl = new AbortController();
	const t = setTimeout(() => ctl.abort(), WAIT_MS);
	try {
		return await fetch(url, { ...init, signal: ctl.signal });
	} finally {
		clearTimeout(t);
	}
}

/** A pass for `channel`: { token, expires }, or null when Ably can't be reached or isn't set up. */
export async function liveToken(channel) {
	if (!liveReady()) return null;
	const params = tokenParams(channel);
	try {
		const res = await within(`${HOST}/keys/${encodeURIComponent(params.keyName)}/requestToken`, {
			method: "POST",
			headers: { Authorization: basic(), "Content-Type": "application/json" },
			body: JSON.stringify(params),
		});
		if (!res.ok) return null;
		const data = await res.json();
		return typeof data.token === "string" ? { token: data.token, expires: Number(data.expires) || Date.now() + LIVE_TTL_MS } : null;
	} catch (_) {
		return null;
	}
}

/** Publishes one message (from models/live-sync.js: liveMessage). Never throws: a ping is only a nudge. */
export async function livePublish(channel, message) {
	if (!liveReady()) return false;
	try {
		const res = await within(`${HOST}/channels/${encodeURIComponent(channel)}/messages`, {
			method: "POST",
			headers: { Authorization: basic(), "Content-Type": "application/json" },
			body: JSON.stringify(message),
		});
		return res.ok;
	} catch (_) {
		return false;
	}
}

// Access token's account → owner hash, so an agent's run of changes asks Google once.
const owners = new Map();

/** The owner hash for a Google access token, asked of Google (and only for this app), or null. */
export async function ownerOfAccess(accessToken) {
	if (owners.has(accessToken)) return owners.get(accessToken);
	let info;
	try {
		const res = await within(TOKEN_INFO, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ access_token: accessToken }),
		});
		if (!res.ok) return null;
		info = await res.json();
	} catch (_) {
		return null;
	}
	if (!info || typeof info.sub !== "string" || !info.sub) return null;
	// A token from some other app must not count. (Previews have no client ID set.)
	const mine = process.env.GOOGLE_CLIENT_ID;
	if (mine && info.aud !== mine && info.azp !== mine) return null;
	const owner = ownerOf(info.sub);
	owners.set(accessToken, owner);
	if (owners.size > 200) owners.delete(owners.keys().next().value);
	return owner;
}
