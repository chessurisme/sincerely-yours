// Who is calling the Extensions API (api/v1.js) or the MCP server (api/mcp.js).
//
// The server keeps no list of people and no list of keys. Everything it
// needs to act for someone rides inside what they hold, scrambled so only
// this server can read it (AES-256-GCM under SERVER_KEY):
//
//   an access key's id ("sy_…")   { id, rt, access }
//   an MCP access token ("syt_…") { id, rt, access, exp }
//   an MCP refresh token ("syr_…")  { id, rt, access }
//   a one-time sign-in code ("syx_…") and a registered client ("syc_…")
//
// `rt` is the person's Google refresh token, the same kind their own device
// holds, good only for this app's hidden Drive folder. `id` names the
// grant: it must also be on the list the person keeps in their Drive
// (sy-api-keys.json), so deleting it there turns the key off at once.
//
// An access key's secret is made from its id (HMAC under SERVER_KEY), so
// the server can check a signature without keeping the secret anywhere.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// API_SECRET if it's set; otherwise made from the Google client secret, so
// the API works on a deploy that already has sign-in set up.
function serverKey(label) {
	const base = (process.env.API_SECRET || process.env.GOOGLE_CLIENT_SECRET || "").trim();
	if (!base) return null;
	return createHash("sha256").update(`sincerely-yours:${label}:${base}`).digest();
}

export const configured = () => !!serverKey("seal") && !!(process.env.GOOGLE_CLIENT_ID || "").trim();

const b64url = (buf) => Buffer.from(buf).toString("base64url");

/**
 * `data` (an object) scrambled into text only this server can read. The
 * prefix is sealed in with it, so one kind can't be passed off as another
 * by writing a different prefix in front (a key id, which goes out in plain
 * view, as an access token that needs no secret).
 */
export function seal(prefix, data) {
	const iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", serverKey("seal"), iv);
	cipher.setAAD(Buffer.from(prefix));
	const body = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
	return prefix + b64url(Buffer.concat([iv, cipher.getAuthTag(), body]));
}

function open(raw, prefix) {
	try {
		const decipher = createDecipheriv("aes-256-gcm", serverKey("seal"), raw.subarray(0, 12));
		if (prefix) decipher.setAAD(Buffer.from(prefix));
		decipher.setAuthTag(raw.subarray(12, 28));
		const data = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8"));
		return data && typeof data === "object" ? data : null;
	} catch (_) {
		return null;
	}
}

// What each kind held before the prefix was sealed in. Keys, refresh tokens
// and clients made then live on, so they are still read, but only when what
// they hold is the shape of their own kind: a key id (no `exp`) is never an
// access token, a sign-in code (`cc`) never anything else. A key id and a
// refresh token look alike; the person's list tells them apart (loadMind).
const OLD_SHAPE = {
	sy_: (d) => !("exp" in d) && !("cc" in d),
	syr_: (d) => !("exp" in d) && !("cc" in d),
	syt_: (d) => "exp" in d && !("cc" in d) && !("ru" in d),
	syx_: (d) => "cc" in d && "exp" in d,
	syc_: (d) => Array.isArray(d.uris),
	syp_: (d) => "d" in d && "exp" in d,
};

/** What `seal` scrambled, or null when it isn't ours, was changed, isn't this kind, or has run out (`exp`, in seconds). */
export function unseal(prefix, text) {
	if (typeof text !== "string" || !text.startsWith(prefix) || text.length > 6000) return null;
	let raw;
	try {
		raw = Buffer.from(text.slice(prefix.length), "base64url");
	} catch (_) {
		return null;
	}
	let data = open(raw, prefix);
	if (!data) {
		const old = open(raw, null);
		data = old && OLD_SHAPE[prefix]?.(old) ? old : null;
	}
	if (!data) return null;
	if (data.exp && data.exp < Date.now() / 1000) return null;
	return data;
}

export const newId = () => b64url(randomBytes(16));

/** The secret that goes with a key id: 256 bits, base64 (shown once, when the key is made). */
export const secretFor = (id) => createHmac("sha256", serverKey("secret")).update(id).digest("base64");

/** A new access key for the Google account behind `rt`. */
export function makeKey(rt, access) {
	const id = newId();
	return { id, kid: seal("sy_", { id, rt, access: access === "full" ? "full" : "read" }), secret: secretFor(id) };
}

const same = (a, b) => a.length === b.length && timingSafeEqual(a, b);

function bearer(req) {
	const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ""));
	return m ? m[1] : "";
}

/**
 * Checks a signed request (the docs' Authentication page): a JWT signed with
 * the key's secret, naming this method and path, not yet run out.
 * Resolves the grant { id, rt, access, from: "key" }, or null.
 */
export function grantFromJwt(req, method, paths) {
	const parts = bearer(req).split(".");
	if (parts.length !== 3) return null;
	let header;
	let claims;
	try {
		header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
		claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
	} catch (_) {
		return null;
	}
	if (!header || header.alg !== "HS256" || !claims) return null;
	const grant = unseal("sy_", header.kid);
	if (!grant || !grant.id || !grant.rt) return null;
	const want = createHmac("sha256", Buffer.from(secretFor(grant.id), "base64")).update(`${parts[0]}.${parts[1]}`).digest();
	if (!same(want, Buffer.from(parts[2], "base64url"))) return null;
	const now = Date.now() / 1000;
	// A minute's grace for clocks that disagree; a token good for more than an hour is turned away.
	if (!Number.isFinite(claims.exp) || claims.exp < now - 60 || claims.exp > now + 3660) return null;
	if (String(claims.method || "").toUpperCase() !== method || !paths.includes(claims.path)) return null;
	return { ...grant, from: "key" };
}

/**
 * The grant behind an MCP request's bearer token: an access token from the
 * sign-in flow, or an access key written "kid:secret" (for agents on the
 * person's own computer that can send a header but can't sign in).
 */
export function grantFromToken(req) {
	const token = bearer(req);
	if (token.startsWith("syt_")) {
		const grant = unseal("syt_", token);
		return grant && grant.id && grant.rt ? { ...grant, from: "agent" } : null;
	}
	const at = token.indexOf(":");
	if (at < 0) return null;
	const grant = unseal("sy_", token.slice(0, at));
	if (!grant || !grant.id || !grant.rt) return null;
	const given = Buffer.from(token.slice(at + 1));
	return same(Buffer.from(secretFor(grant.id)), given) ? { ...grant, from: "key" } : null;
}

/** PKCE: whether `verifier` is the one `challenge` was made from (S256). */
export function pkceMatches(verifier, challenge) {
	if (typeof verifier !== "string" || !/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier) || typeof challenge !== "string") return false;
	const made = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
	return same(made, Buffer.from(challenge));
}

/** A short name for a refresh token, so nothing kept in memory is filed under the token itself. */
export const owner = (rt) => createHash("sha256").update(rt).digest("hex").slice(0, 32);
