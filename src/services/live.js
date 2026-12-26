// The live line to the person's other open devices, through Ably: a pass from
// our server (api/share.js, action "live"), then the browser's own EventSource
// to listen and one fetch to publish. No Ably library, so nothing is added to
// opening the app. What goes over it is models/live-sync.js: ids only.
//
// Ably keeps a dropped line's place for two minutes: coming back within that
// (`lastEvent`) still hears what was said meanwhile.
import { report } from "../models/problems.js";
import { getAccessToken } from "./google/auth.js";

const HOST = "https://main.realtime.ably.net";
// A pass is asked for again this long before it runs out.
const RENEW_EARLY_MS = 2 * 60 * 1000;
// Waits between tries when the line drops: doubled each time, up to the last.
const BACKOFF_MS = [2000, 5000, 15000, 60000, 5 * 60 * 1000];

let pass = null; // { token, expires, channel }
let passAsked = null;
let source = null;
let lastEvent = "";
let tries = 0;
let retry = 0;
let open = false;
let off = false; // the server has no Ably key: stop for this visit
let onMessage = () => {};

/** Why the line can't be had: needs_sign_in, not_configured, offline or failed. */
function fail(code, cause) {
	return Object.assign(new Error(code, { cause }), { code });
}

async function askPass() {
	let google;
	try {
		google = await getAccessToken();
	} catch (e) {
		throw fail("needs_sign_in", e);
	}
	let res;
	try {
		res = await fetch("/api/share", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${google}` }, body: JSON.stringify({ action: "live" }) });
	} catch (e) {
		throw fail("offline", e);
	}
	const data = await res.json().catch(() => ({}));
	if (res.status === 503 && data.error === "not_configured") throw fail("not_configured");
	if (res.status === 401) throw fail("needs_sign_in");
	if (!res.ok || typeof data.token !== "string" || typeof data.channel !== "string") throw fail("failed", Object.assign(new Error("The live line's server said no"), { status: res.status, reason: data.error }));
	return { token: data.token, expires: Number(data.expires) || 0, channel: data.channel };
}

/** A pass that is still good, asked for once at a time. */
async function currentPass() {
	if (pass && pass.expires - RENEW_EARLY_MS > Date.now()) return pass;
	passAsked ||= askPass().finally(() => {
		passAsked = null;
	});
	try {
		pass = await passAsked;
	} catch (e) {
		if (e.code === "not_configured") off = true;
		throw e;
	}
	return pass;
}

function close() {
	if (source) source.close();
	source = null;
	open = false;
}

function later() {
	clearTimeout(retry);
	if (off) return;
	retry = setTimeout(connect, BACKOFF_MS[Math.min(tries++, BACKOFF_MS.length - 1)]);
}

async function connect() {
	clearTimeout(retry);
	if (off || source) return;
	let p;
	try {
		p = await currentPass();
	} catch (e) {
		report("The live line to your other devices did not open. The app checks Google Drive every minute instead", e, { level: e.code === "not_configured" ? "info" : "warn", part: "Sync" });
		return later();
	}
	if (source || off) return;
	const params = new URLSearchParams({ v: "1.2", channels: p.channel, accessToken: p.token });
	if (lastEvent) params.set("lastEvent", lastEvent);
	const es = new EventSource(`${HOST}/sse?${params}`);
	source = es;
	es.onopen = () => {
		open = true;
		tries = 0;
	};
	es.onmessage = (e) => {
		if (e.lastEventId) lastEvent = e.lastEventId;
		onMessage(e.data);
	};
	// Ably's own error event carries a body; a dropped line has none.
	es.addEventListener("error", (e) => {
		let code = 0;
		try {
			code = JSON.parse(e.data).code || 0;
		} catch (_) {
			/* a dropped line */
		}
		// The pass ran out (40140 to 40149): a new one, then back on at once.
		if (code >= 40140 && code < 40150) {
			pass = null;
			close();
			return void connect();
		}
		open = es.readyState === EventSource.OPEN;
		// Ably said no, or the browser gave up trying: try again in a while.
		if (code || es.readyState === EventSource.CLOSED) {
			close();
			later();
		}
	});
	// Ran out while the page was in front and quiet: renew before it does.
	const left = p.expires - Date.now() - RENEW_EARLY_MS;
	if (left > 0) {
		setTimeout(() => {
			if (source !== es) return;
			pass = null;
			close();
			connect();
		}, Math.min(left, 2 ** 31 - 1));
	}
}

/** Starts listening; each message's raw data goes to `handler`. */
export function listen(handler) {
	onMessage = handler;
	connect();
}

/** Stops listening (the page went out of sight); `listen` again picks up where it left off. */
export function pause() {
	clearTimeout(retry);
	close();
}

/** Whether the line is open now. */
export const isOpen = () => open;

/** Publishes one message (models/live-sync.js: liveMessage). Never throws: a ping is only a nudge. */
export async function publish(message) {
	if (off) return false;
	try {
		const p = await currentPass();
		const res = await fetch(`${HOST}/channels/${encodeURIComponent(p.channel)}/messages`, {
			method: "POST",
			headers: { Authorization: `Bearer ${btoa(p.token)}`, "Content-Type": "application/json" },
			body: JSON.stringify(message),
			keepalive: true,
		});
		return res.ok;
	} catch (e) {
		report("Your other devices could not be told about a change right away", e, { level: "warn", part: "Sync" });
		return false;
	}
}
