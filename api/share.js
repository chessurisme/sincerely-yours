// Vercel serverless function: POST /api/share, and GET for the public page
// (/s/:id: vercel.json sends it here, api/_share-page.js draws it). Both live in
// one function because the Hobby plan allows 12 and the app already uses 11.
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
//   { action: "live" }                       -> { token, expires, channel }  (a pass for the
//                                               person's live channel, api/_live.js; no Redis needed)
//
// The token is only asked about at Google and never kept. Redis holds a link
// for exactly 24 hours (EX), and a person's list of live links as a set sorted
// by when each ends. The person is stored as a keyed hash of their Google ID,
// never the ID itself. The key is a secret this server already has (the Redis
// token), so no new setting is needed.
import { randomBytes } from "node:crypto";
import { liveChannel, liveReady, liveToken, ownerOfAccess } from "./_live.js";
import { ALLOWED_ORIGIN } from "./_origin.js";
import { checkQuota } from "./_per-caller.js";
import { cleanFace, SHARE_LIMIT, SHARE_SECONDS, validId } from "./_share-face.js";
import { sharePage } from "./_share-page.js";
import { ownerKey, redis, shareKey } from "./_share-store.js";

const PER_CALLER_DAY = 200;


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

/** Who this token belongs to: their Google ID, from Google, and only for this app, as a keyed hash. */
async function whoIs(req) {
	const m = /^Bearer\s+(\S{10,4096})$/.exec(String(req.headers.authorization || ""));
	return m ? ownerOfAccess(m[1]) : null;
}

export default async function handler(req, res) {
	// A GET is someone opening a link (/s/:id, api/_share-page.js); the app's
	// own calls are all POSTs.
	if (req.method === "GET" || req.method === "HEAD") return sharePage(req, res);
	res.setHeader("Cache-Control", "no-store");
	const origin = ALLOWED_ORIGIN.find((o) => o === req.headers.origin);
	if (!origin) return res.status(403).json({ error: "forbidden" });
	if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
	// A pass to hear the person's other devices: asked every few hours per open device,
	// and only Google's word on the token decides it, so it takes no share of the daily limits.
	if (readBody(req).action === "live") {
		if (!liveReady()) return res.status(503).json({ error: "not_configured" });
		const owner = await whoIs(req);
		if (!owner) return res.status(401).json({ error: "needs_sign_in" });
		const channel = liveChannel(owner);
		const pass = await liveToken(channel);
		if (!pass) return res.status(502).json({ error: "live_unavailable" });
		return res.status(200).json({ ...pass, channel });
	}
	const db = redis();
	if (!db) return res.status(503).json({ error: "not_configured" });
	// Answers 429 (past the day's limit) or 503 (no way to count) itself.
	if (!(await checkQuota("share", req, res, PER_CALLER_DAY))) return;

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
