// Vercel serverless function: POST /api/share
//
// 24-hour links to one card's face (api/_share-face.js). The person must be
// signed in with Google: the cap of 10 live links is counted here, on the
// server, against their Google account, so clearing the app's data or using
// another device doesn't get round it.
//
//   Authorization: Bearer <Google access token>
//   { action: "create", face, noteId, rev }  -> { id, url, expiresAt, used, limit }
//   { action: "update", id, face, rev }      -> { id, expiresAt }   (keeps the first expiry)
//   { action: "list" }                       -> { shares: [...], limit }
//   { action: "stop", id }                   -> { ok: true }
//
// The token is only asked about at Google and never kept. Redis holds a link
// for exactly 24 hours (EX), and a person's list of live links as a set sorted
// by when each ends. The person is stored as a keyed hash of their Google ID,
// never the ID itself. The key is a secret this server already has (the Redis
// token), so no new setting is needed.
import { createHmac, randomBytes } from "node:crypto";
import { Redis } from "@upstash/redis";
import { ALLOWED_ORIGIN } from "./_origin.js";
import { allowCall } from "./_per-caller.js";
import { cleanFace, SHARE_LIMIT, SHARE_SECONDS, validId } from "./_share-face.js";

const TOKEN_INFO = "https://oauth2.googleapis.com/tokeninfo";
const PER_CALLER_DAY = 200;

// Preview builds share the live Redis, so each environment keeps its own keys.
const PREFIX = `sy:${(process.env.VERCEL_ENV || "local").trim()}:`;
const shareKey = (id) => `${PREFIX}share:${id}`;
const ownerKey = (owner) => `${PREFIX}owner:${owner}`;

let client;
function redis() {
	const url = process.env.KV_REST_API_URL;
	const token = process.env.KV_REST_API_TOKEN;
	if (!url || !token) return null;
	if (!client) client = new Redis({ url, token });
	return client;
}

// Drops the ended links, then adds this one unless the person already has the
// limit. One step, so two quick taps can't both slip under the cap.
const CREATE = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[2]) then return 0 end
redis.call('ZADD', KEYS[1], ARGV[6], ARGV[4])
redis.call('EXPIRE', KEYS[1], ARGV[3])
redis.call('SET', KEYS[2], ARGV[5], 'EX', ARGV[3])
return 1
`;

function readBody(req) {
	if (req.body && typeof req.body === "object") return req.body;
	try {
		return JSON.parse(req.body || "{}");
	} catch (_) {
		return {};
	}
}

/** Who this token belongs to: their Google ID, from Google, and only for this app. */
async function whoIs(req) {
	const m = /^Bearer\s+(\S{10,4096})$/.exec(String(req.headers.authorization || ""));
	if (!m) return null;
	let info;
	try {
		const r = await fetch(TOKEN_INFO, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ access_token: m[1] }),
		});
		if (!r.ok) return null;
		info = await r.json();
	} catch (_) {
		return null;
	}
	if (!info || typeof info.sub !== "string" || !info.sub) return null;
	// A token from some other app must not count. (Previews have no client ID set.)
	const mine = process.env.GOOGLE_CLIENT_ID;
	if (mine && info.aud !== mine && info.azp !== mine) return null;
	return createHmac("sha256", process.env.KV_REST_API_TOKEN || "").update(info.sub).digest("base64url");
}

export default async function handler(req, res) {
	res.setHeader("Cache-Control", "no-store");
	const origin = ALLOWED_ORIGIN.find((o) => o === req.headers.origin);
	if (!origin) return res.status(403).json({ error: "forbidden" });
	if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
	const db = redis();
	if (!db) return res.status(503).json({ error: "not_configured" });
	if (!allowCall("share", req, PER_CALLER_DAY)) return res.status(429).json({ error: "slow_down", retryAfter: 3600 });

	const owner = await whoIs(req);
	if (!owner) return res.status(401).json({ error: "needs_sign_in" });

	const b = readBody(req);
	const now = Date.now();
	try {
		if (b.action === "create") {
			const face = cleanFace(b.face);
			if (!face) return res.status(400).json({ error: "nothing_to_share" });
			const id = randomBytes(16).toString("base64url");
			const expiresAt = now + SHARE_SECONDS * 1000;
			const record = {
				owner,
				noteId: typeof b.noteId === "string" ? b.noteId.slice(0, 64) : "",
				rev: typeof b.rev === "string" ? b.rev.slice(0, 64) : "",
				createdAt: now,
				expiresAt,
				face,
			};
			const made = await db.eval(CREATE, [ownerKey(owner), shareKey(id)], [now, SHARE_LIMIT, SHARE_SECONDS, id, JSON.stringify(record), expiresAt]);
			if (!made) return res.status(409).json({ error: "limit", limit: SHARE_LIMIT });
			const used = await db.zcard(ownerKey(owner));
			return res.status(200).json({ id, url: `${origin}/s/${id}`, expiresAt, used, limit: SHARE_LIMIT });
		}

		if (b.action === "list") {
			await db.zremrangebyscore(ownerKey(owner), "-inf", now);
			const ids = await db.zrange(ownerKey(owner), 0, -1);
			const records = ids.length ? await db.mget(...ids.map(shareKey)) : [];
			const shares = ids
				.map((id, i) => ({ id, r: records[i] }))
				.filter(({ r }) => r && r.owner === owner)
				.map(({ id, r }) => ({ id, url: `${origin}/s/${id}`, noteId: r.noteId, rev: r.rev, expiresAt: r.expiresAt, title: r.face.title, kind: r.face.kind, hasImage: !!r.face.image }));
			return res.status(200).json({ shares, limit: SHARE_LIMIT });
		}

		if (b.action === "update" || b.action === "stop") {
			if (!validId(b.id)) return res.status(400).json({ error: "bad_id" });
			const record = await db.get(shareKey(b.id));
			if (!record || record.owner !== owner || record.expiresAt <= now) return res.status(404).json({ error: "gone" });
			if (b.action === "stop") {
				await db.del(shareKey(b.id));
				await db.zrem(ownerKey(owner), b.id);
				return res.status(200).json({ ok: true });
			}
			const face = cleanFace(b.face);
			if (!face) return res.status(400).json({ error: "nothing_to_share" });
			// The face and its mark change; the end time never does.
			const next = { ...record, face, rev: typeof b.rev === "string" ? b.rev.slice(0, 64) : record.rev };
			await db.set(shareKey(b.id), JSON.stringify(next), { keepTtl: true });
			return res.status(200).json({ id: b.id, expiresAt: record.expiresAt });
		}
	} catch (_) {
		return res.status(502).json({ error: "storage" });
	}
	return res.status(400).json({ error: "bad_action" });
}
