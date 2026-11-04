// Vercel serverless function: POST /api/transcript { videoId, lang, auto, own }
//
// A YouTube video's transcript, for the box under the reader's video: YouTube
// doesn't let a browser read its captions from another site, so the app asks
// here. Answers { lang, name, auto, cues: [{ start, end, text }], tracks:
// [{ lang, name, auto }], via }, the track picked by `lang` (a language code,
// and `auto` for YouTube's automatic captions in it) or else `own` (the
// reader's language). 404 { error: "none" } when the video has no captions;
// 502 { error: "blocked", detail } when YouTube turned this server away.
// It stores nothing and logs nothing.
//
// YouTube often turns servers away, or hands them caption links that answer
// with nothing, so a few ways are tried in turn: its apps' players (Android,
// iOS, TV, embedded), the video's own page, and last, public Invidious
// servers, which fetch the captions on their side.
import { captionTracks, parseTimedText, pickTrack } from "./_youtube-captions.js";
import { allowCall } from "./_per-caller.js";
import { parseSubtitles } from "../src/utils/subtitles.js";

// Only the app may call this: the live site, its preview builds on Vercel, and local dev.
const ALLOWED_ORIGIN = ["https://sincerely-yours-murex.vercel.app", "http://localhost:8080"];
const PREVIEW_ORIGIN = /^https:\/\/sincerely-yours-[a-z0-9-]+-chessurismes-projects\.vercel\.app$/;
const allowed = (origin) => ALLOWED_ORIGIN.includes(origin) || PREVIEW_ORIGIN.test(origin || "");

const STEP_MS = 6000;
const BUDGET_MS = 25000;
const MAX_XML = 4 * 1024 * 1024;
const PER_DAY = 120;
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

// The players asked, in turn. Apps' players hand out caption links that need
// no sign-in token more often than the website's does.
const CLIENTS = [
	{ name: "ANDROID", ua: "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip", client: { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30 } },
	{ name: "IOS", ua: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)", client: { clientName: "IOS", clientVersion: "20.10.4", deviceMake: "Apple", deviceModel: "iPhone16,2", osName: "iPhone", osVersion: "18.3.2.22D82" } },
	{ name: "TV", ua: BROWSER_UA, client: { clientName: "TVHTML5_SIMPLY_EMBEDDED_PLAYER", clientVersion: "2.0" }, embed: true },
	{ name: "WEB_EMBEDDED", ua: BROWSER_UA, client: { clientName: "WEB_EMBEDDED_PLAYER", clientVersion: "1.20250310.01.00" }, embed: true },
];

// Public Invidious servers (https://docs.invidious.io/instances/): tried last.
const INVIDIOUS = ["https://inv.nadeko.net", "https://yewtu.be", "https://invidious.nerdvpn.de", "https://invidious.f5.si"];

function readBody(req) {
	if (req.body && typeof req.body === "object") return req.body;
	try {
		return JSON.parse(req.body || "{}");
	} catch (_) {
		return {};
	}
}

/** fetch with its own short timeout, inside the whole call's budget. */
async function get(url, opts, deadline) {
	const left = deadline - Date.now();
	if (left < 500) throw new Error("out of time");
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), Math.min(STEP_MS, left));
	try {
		return await fetch(url, { ...opts, signal: controller.signal });
	} finally {
		clearTimeout(timer);
	}
}

/** The video's page: the website's key, visitor id and its own player answer. */
async function watchPage(videoId, deadline) {
	const res = await get(`https://www.youtube.com/watch?v=${videoId}&hl=en`, { headers: { "User-Agent": BROWSER_UA, "Accept-Language": "en-US,en;q=0.9", Cookie: "CONSENT=YES+1; SOCS=CAI" } }, deadline);
	if (!res.ok) return {};
	const html = await res.text();
	const key = (/"INNERTUBE_API_KEY":\s*"([\w-]+)"/.exec(html) || [])[1] || "";
	const visitor = (/"VISITOR_DATA":\s*"([^"]+)"/.exec(html) || [])[1] || "";
	let player = null;
	const at = html.indexOf("ytInitialPlayerResponse = {");
	if (at >= 0) {
		// The object ends where its braces close; strings may hold braces, so they're skipped.
		const start = html.indexOf("{", at);
		let depth = 0;
		let inStr = false;
		for (let i = start; i < html.length && i < start + 3e6; i++) {
			const ch = html[i];
			if (inStr) {
				if (ch === "\\") i++;
				else if (ch === '"') inStr = false;
			} else if (ch === '"') inStr = true;
			else if (ch === "{") depth++;
			else if (ch === "}" && --depth === 0) {
				try {
					player = JSON.parse(html.slice(start, i + 1));
				} catch (_) {
					/* not readable: the players are asked instead */
				}
				break;
			}
		}
	}
	return { key, visitor, player };
}

async function askPlayer(c, videoId, page, deadline) {
	const context = { client: { ...c.client, hl: "en", ...(page.visitor ? { visitorData: page.visitor } : {}) } };
	if (c.embed) context.thirdParty = { embedUrl: `https://www.youtube.com/embed/${videoId}` };
	const res = await get(
		`https://www.youtube.com/youtubei/v1/player?prettyPrint=false${page.key ? `&key=${encodeURIComponent(page.key)}` : ""}`,
		{
			method: "POST",
			headers: { "Content-Type": "application/json", "User-Agent": c.ua, "Accept-Language": "en-US,en;q=0.9", ...(page.visitor ? { "X-Goog-Visitor-Id": page.visitor } : {}) },
			body: JSON.stringify({ context, videoId, contentCheckOk: true, racyCheckOk: true }),
		},
		deadline,
	);
	if (!res.ok) return null;
	return res.json();
}

/** A track's lines, or [] when its link answers with nothing (it wants a sign-in token). */
async function readTrack(track, ua, deadline) {
	for (const url of [track.url, `${track.url}&fmt=srv3`]) {
		const res = await get(url, { headers: { "User-Agent": ua, "Accept-Language": "en-US,en;q=0.9" } }, deadline);
		if (!res.ok) continue;
		const xml = await res.text();
		if (xml.length > MAX_XML) continue;
		const cues = parseTimedText(xml);
		if (cues.length) return cues;
	}
	return [];
}

/** Through an Invidious server: its list of tracks, then the picked one as WebVTT. */
async function viaInvidious(base, videoId, want, mine, wantAuto, deadline) {
	const res = await get(`${base}/api/v1/captions/${videoId}`, { headers: { "User-Agent": BROWSER_UA, Accept: "application/json" } }, deadline);
	if (!res.ok) return null;
	const data = await res.json();
	const list = Array.isArray(data && data.captions) ? data.captions : [];
	const tracks = list
		.filter((t) => t && typeof t.url === "string" && t.url.startsWith("/api/v1/captions/"))
		.map((t) => ({ lang: String(t.language_code || t.languageCode || ""), name: String(t.label || t.language_code || ""), auto: /auto-generated|\(auto\)/i.test(t.label || ""), url: `${base}${t.url}` }));
	if (!tracks.length) return { tracks: [] };
	const track = pickTrack(tracks, want, mine, wantAuto);
	const vtt = await get(track.url, { headers: { "User-Agent": BROWSER_UA } }, deadline);
	if (!vtt.ok) return null;
	const text = await vtt.text();
	if (text.length > MAX_XML) return null;
	const cues = parseSubtitles(text, "captions.vtt").map(({ start, end, text: t }) => ({ start, end, text: t }));
	return { tracks, track, cues };
}

export default async function handler(req, res) {
	res.setHeader("Cache-Control", "no-store");
	if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
	if (!allowed(req.headers.origin)) return res.status(403).json({ error: "forbidden" });

	const { videoId, lang, auto, own } = readBody(req);
	if (typeof videoId !== "string" || !/^[\w-]{11}$/.test(videoId)) return res.status(400).json({ error: "bad_video" });
	const want = typeof lang === "string" && /^[\w-]{1,20}$/.test(lang) ? lang : "";
	const mine = typeof own === "string" && /^[\w-]{1,20}$/.test(own) ? own : "";
	const wantAuto = typeof auto === "boolean" ? auto : null;
	if (!allowCall("transcript", req, PER_DAY)) return res.status(429).json({ error: "too_many" });

	const deadline = Date.now() + BUDGET_MS;
	// What each way said, for the reply when none worked: "ANDROID:LOGIN_REQUIRED", "IOS:empty"…
	const said = [];
	let sawTracks = false;
	let sawNoCaptions = false;
	const answer = (track, tracks, cues, via) =>
		res.status(200).json({
			lang: track.lang,
			name: track.name,
			auto: track.auto,
			cues,
			tracks: tracks.map(({ lang: l, name, auto: a }) => ({ lang: l, name, auto: a })),
			via,
		});

	let page = {};
	try {
		page = await watchPage(videoId, deadline);
	} catch (_) {
		said.push("page:unreachable");
	}
	const players = [...CLIENTS.map((c) => ({ c })), ...(page.player ? [{ c: { name: "WEB", ua: BROWSER_UA }, answer: page.player }] : [])];
	for (const { c, answer: given } of players) {
		try {
			const player = given || (await askPlayer(c, videoId, page, deadline));
			const status = player && player.playabilityStatus && player.playabilityStatus.status;
			const tracks = captionTracks(player);
			if (!tracks.length) {
				// An answer that plays but lists no tracks: the video has no captions.
				if (status === "OK") sawNoCaptions = true;
				said.push(`${c.name}:${status || "no answer"}`);
				continue;
			}
			sawTracks = true;
			const track = pickTrack(tracks, want, mine, wantAuto);
			const cues = await readTrack(track, c.ua, deadline);
			if (cues.length) return answer(track, tracks, cues, c.name);
			said.push(`${c.name}:empty`);
		} catch (_) {
			said.push(`${c.name}:unreachable`);
		}
	}
	for (const base of INVIDIOUS) {
		try {
			const got = await viaInvidious(base, videoId, want, mine, wantAuto, deadline);
			if (got && got.cues && got.cues.length) return answer(got.track, got.tracks, got.cues, "Invidious");
			if (got && !got.tracks.length) sawNoCaptions = true;
			said.push(`${new URL(base).host}:${got ? "empty" : "no answer"}`);
		} catch (_) {
			said.push(`${new URL(base).host}:unreachable`);
		}
	}
	if (sawNoCaptions && !sawTracks) return res.status(404).json({ error: "none", detail: said.join(", ") });
	return res.status(502).json({ error: "blocked", detail: said.join(", ") });
}
