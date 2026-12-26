import { report } from "../../models/problems.js";
import { fetchWithDeadline } from "../request.js";
// Google sign-in with the authorization-code flow (full-page redirect).
//
// Signing in sends the page to Google, which comes back to "/" with a
// one-time code. The tiny server at /api/google-token (api/google-token.js)
// holds the client secret and trades that code for an access token plus a
// refresh token. We ask for offline access with prompt=consent, so every
// device gets its own refresh token. It stays on this device (localStorage
// "gd_refresh"); the access token lives in memory only and is renewed
// quietly before it runs out. A random "state" and a PKCE verifier, kept in
// sessionStorage for the trip, make sure the code is ours.
import { GOOGLE_CLIENT_ID, GOOGLE_SCOPES } from "../../config/constants.js";

const REFRESH_KEY = "gd_refresh";
const TOKEN_ENDPOINT = "/api/google-token";
const RENEW_EARLY_MS = 2 * 60 * 1000; // renew when less than 2 minutes are left

let access = null; // { token, expiresAt }
let renewing = null; // shared promise so parallel calls renew only once

function readRefresh() {
	try {
		return localStorage.getItem(REFRESH_KEY);
	} catch (_) {
		return null;
	}
}
function writeRefresh(value) {
	try {
		if (value) localStorage.setItem(REFRESH_KEY, value);
		else localStorage.removeItem(REFRESH_KEY);
	} catch (e) {
		report("Your Google sign-in could not be kept on this device", e, { part: "Sign-in" });
		/* storage blocked: the user will just be asked to sign in again */
	}
}

function needsSignIn(why = {}) {
	return Object.assign(new Error("needs_sign_in"), why);
}

/**
 * This device's refresh token, for making an Extensions API key or
 * connecting an agent (controllers/settings/extensions.js): the server
 * seals it inside the key, so the key can read this account's backup.
 */
export function refreshToken() {
	return readRefresh() || "";
}

/** True when this device holds a refresh token (the user is signed in). */
export function hasRefreshToken() {
	return !!readRefresh();
}


async function callTokenServer(body) {
	let res;
	try {
		res = await fetchWithDeadline(TOKEN_ENDPOINT, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
			cache: "no-store",
		});
	} catch (e) {
		throw new Error("Could not reach Google. Check your connection.", { cause: e });
	}
	const data = await res.json().catch(() => ({}));
	// What the server said goes along for the problem report (models/problems.js); never a token.
	const said = { status: res.status, reason: typeof data.error === "string" ? data.error : "" };
	if (res.status === 401) throw needsSignIn(said);
	if (!res.ok || !data.access_token) throw Object.assign(new Error("Google sign-in did not finish. Please try again."), said);
	return data;
}

function keepAccessToken(data) {
	access = { token: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
}

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const PENDING_KEY = "gd_oauth_pending"; // sessionStorage: { state, verifier } during the redirect
// Query parameters Google adds on the way back; removed from the address bar.
const RETURN_PARAMS = ["code", "state", "scope", "authuser", "prompt", "hd", "iss", "error", "error_description", "error_uri"];

function base64url(bytes) {
	let s = "";
	for (const b of bytes) s += String.fromCharCode(b);
	return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function randomString(byteCount) {
	return base64url(crypto.getRandomValues(new Uint8Array(byteCount)));
}
async function pkceChallenge(verifier) {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
	return base64url(new Uint8Array(digest));
}

/** Send the page to Google's sign-in. Call only from a tap/click. The page
 *  leaves, so this never resolves; finishGoogleSignIn() picks up on return. */
export async function startGoogleSignIn() {
	const state = randomString(32);
	const verifier = randomString(48); // 64 characters
	const challenge = await pkceChallenge(verifier);
	sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state, verifier }));
	const params = new URLSearchParams({
		client_id: GOOGLE_CLIENT_ID,
		redirect_uri: location.origin + "/",
		response_type: "code",
		scope: GOOGLE_SCOPES,
		access_type: "offline",
		prompt: "consent",
		state,
		code_challenge: challenge,
		code_challenge_method: "S256",
	});
	location.assign(`${AUTH_URL}?${params}`);
	return new Promise(() => {});
}

/** This page load is Google sending the user back (checked before finishGoogleSignIn cleans the address). */
export function isSignInReturn() {
	const p = new URL(location.href).searchParams;
	return p.has("code") || p.has("error");
}

/** On page load: if Google just sent the user back, clean the address bar,
 *  check "state", and trade the code for tokens. Resolves to false when this
 *  load is not a sign-in return, true when sign-in finished; throws an Error
 *  with a readable message when it failed. */
export async function finishGoogleSignIn() {
	const url = new URL(location.href);
	const code = url.searchParams.get("code");
	const error = url.searchParams.get("error");
	if (!code && !error) return false;
	const returnedState = url.searchParams.get("state");
	for (const k of RETURN_PARAMS) url.searchParams.delete(k);
	history.replaceState(history.state, "", url.pathname + url.search + url.hash);

	let pending = null;
	try {
		pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || "null");
		sessionStorage.removeItem(PENDING_KEY);
	} catch (_) {
		/* treated as a mismatch below */
	}
	if (error) throw new Error(error === "access_denied" ? "Sign-in was cancelled." : "Google sign-in did not finish. Please try again.");
	if (!pending || !returnedState || pending.state !== returnedState) {
		throw new Error("Sign-in could not be verified. Please try again.");
	}

	let data;
	try {
		data = await callTokenServer({ code, code_verifier: pending.verifier });
	} catch (e) {
		if (e.message === "needs_sign_in") throw new Error("Google sign-in did not finish. Please try again.", { cause: e });
		throw e;
	}
	keepAccessToken(data);
	if (data.refresh_token) writeRefresh(data.refresh_token);
	else report("Google gave a sign-in that lasts one hour only", null, { level: "warn", part: "Sign-in", why: "Google did not send the longer sign-in this time.", next: "If the app asks you to sign in again soon, sign in once more." });
	return true;
}

/** A valid access token for Google APIs. Renews quietly through the server
 *  when it is close to expiring; never shows any Google UI. Throws
 *  Error("needs_sign_in") when the user must sign in again. */
export async function getAccessToken() {
	if (access && access.expiresAt - RENEW_EARLY_MS > Date.now()) return access.token;
	const refresh = readRefresh();
	if (!refresh) {
		// Google sent no refresh token (rare with prompt=consent): use this
		// session's token until it actually runs out.
		if (access && access.expiresAt - 10_000 > Date.now()) return access.token;
		throw needsSignIn();
	}
	if (!renewing) {
		renewing = callTokenServer({ refresh_token: refresh })
			.then((data) => {
				keepAccessToken(data);
				return access.token;
			})
			.catch((e) => {
				if (e.message === "needs_sign_in") {
					writeRefresh(null);
					access = null;
				}
				throw e;
			})
			.finally(() => {
				renewing = null;
			});
	}
	return renewing;
}

/** Drop the in-memory access token so the next getAccessToken() renews it
 *  (used when Google rejects a token with 401). */
export function dropAccessToken() {
	access = null;
}

/** True while this device can call Google: a refresh token, or a
 *  session-only access token that has not run out yet. */
export function isSignedIn() {
	return hasRefreshToken() || !!(access && access.expiresAt > Date.now());
}

/** Forget every Google token on this device. This deliberately does NOT
 *  revoke with Google: a revoke cancels the app's access for the whole
 *  account, which would sign out the user's other devices too. To remove
 *  access everywhere, use myaccount.google.com/permissions. */
export async function signOutGoogle() {
	writeRefresh(null);
	access = null;
}
