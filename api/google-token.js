// Vercel serverless function: POST /api/google-token
//
// Trades a Google sign-in code, or a refresh token saved on the user's
// device, for a short-lived access token. It holds the client secret (from
// Vercel env vars GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET) and nothing
// else: it stores nothing and logs nothing.

// Only the live app may call this. For local testing with `vercel dev`, add
// "http://localhost:8080" here, and remove it again before you deploy.
const ALLOWED_ORIGIN = ["https://sincerely-yours-murex.vercel.app", "http://localhost:8080"];

const TOKEN_URL = "https://oauth2.googleapis.com/token";

// PKCE code verifier: 43-128 unreserved characters (RFC 7636).
const VERIFIER_RE = /^[A-Za-z0-9\-._~]{43,128}$/;

function readBody(req) {
	if (req.body && typeof req.body === "object") return req.body;
	try {
		return JSON.parse(req.body || "{}");
	} catch (_) {
		return {};
	}
}

export default async function handler(req, res) {
	res.setHeader("Cache-Control", "no-store");

	if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
	const origin = ALLOWED_ORIGIN.find((o) => o === req.headers.origin);
	if (!origin) return res.status(403).json({ error: "forbidden" });

	const clientId = process.env.GOOGLE_CLIENT_ID;
	const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
	if (!clientId || !clientSecret) return res.status(500).json({ error: "server_not_configured" });

	const { code, code_verifier: codeVerifier, refresh_token: refreshToken } = readBody(req);
	const params = new URLSearchParams({ client_id: clientId, client_secret: clientSecret });
	if (typeof code === "string" && code) {
		if (typeof codeVerifier !== "string" || !VERIFIER_RE.test(codeVerifier)) {
			return res.status(400).json({ error: "missing_code_verifier" });
		}
		// The redirect URI comes from our own allowed list (the matching
		// origin + "/"), never from anything the browser sends.
		params.set("grant_type", "authorization_code");
		params.set("code", code);
		params.set("code_verifier", codeVerifier);
		params.set("redirect_uri", origin + "/");
	} else if (typeof refreshToken === "string" && refreshToken) {
		params.set("grant_type", "refresh_token");
		params.set("refresh_token", refreshToken);
	} else {
		return res.status(400).json({ error: "missing_code_or_refresh_token" });
	}

	let googleRes;
	let data;
	try {
		googleRes = await fetch(TOKEN_URL, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: params,
		});
		data = await googleRes.json();
	} catch (_) {
		return res.status(502).json({ error: "google_unreachable" });
	}

	if (!googleRes.ok) {
		// invalid_grant = the code or refresh token is expired or revoked: the
		// user has to sign in again. Anything else is a server-side problem.
		const status = data && data.error === "invalid_grant" ? 401 : 502;
		return res.status(status).json({ error: (data && data.error) || "token_error" });
	}

	return res.status(200).json({
		access_token: data.access_token,
		expires_in: data.expires_in,
		// Sent when a sign-in code is exchanged (the app asks for offline
		// access with prompt=consent, so every device gets its own).
		refresh_token: data.refresh_token,
	});
}
