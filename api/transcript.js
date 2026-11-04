// Vercel serverless function: POST /api/transcript { videoId, lang, auto, own }
//
// A YouTube video's transcript, for the box under the reader's video: YouTube
// doesn't let a browser read its captions from another site, so the app asks
// here. Answers { lang, name, auto, cues: [{ start, end, text }], tracks:
// [{ lang, name, auto }] }, the track picked by `lang` (a language code, and
// `auto` for YouTube's automatic captions in it) or
// else `own` (the reader's language). 404 { error: "none" } when the video
// has no captions. It stores nothing and logs nothing.
import { captionTracks, parseTimedText, pickTrack } from "./_youtube-captions.js";
import { allowCall } from "./_per-caller.js";

// Only the live app may call this (the same list as article.js).
const ALLOWED_ORIGIN = ["https://sincerely-yours-murex.vercel.app", "http://localhost:8080"];

const TIMEOUT_MS = 10000;
const MAX_XML = 4 * 1024 * 1024;
const PER_DAY = 120;
// YouTube's Android app: its player answers with caption links that need no
// sign-in token, where the website's player may not.
const CLIENT = { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30, hl: "en" };
const UA = "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip";

function readBody(req) {
	if (req.body && typeof req.body === "object") return req.body;
	try {
		return JSON.parse(req.body || "{}");
	} catch (_) {
		return {};
	}
}

async function player(videoId, signal, key = "") {
	const res = await fetch(`https://www.youtube.com/youtubei/v1/player?prettyPrint=false${key ? `&key=${encodeURIComponent(key)}` : ""}`, {
		method: "POST",
		signal,
		headers: { "Content-Type": "application/json", "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
		body: JSON.stringify({ context: { client: CLIENT }, videoId }),
	});
	if (!res.ok) return null;
	return res.json();
}

/** The website's key for its player, read from the video's page (a second try when the first answer has no tracks). */
async function pageKey(videoId, signal) {
	const res = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
		signal,
		headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36", "Accept-Language": "en-US,en;q=0.9", Cookie: "CONSENT=YES+1" },
	});
	if (!res.ok) return "";
	const html = await res.text();
	return (/"INNERTUBE_API_KEY":\s*"([\w-]+)"/.exec(html) || [])[1] || "";
}

export default async function handler(req, res) {
	res.setHeader("Cache-Control", "no-store");
	if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
	if (!ALLOWED_ORIGIN.includes(req.headers.origin)) return res.status(403).json({ error: "forbidden" });

	const { videoId, lang, auto, own } = readBody(req);
	if (typeof videoId !== "string" || !/^[\w-]{11}$/.test(videoId)) return res.status(400).json({ error: "bad_video" });
	const want = typeof lang === "string" && /^[\w-]{1,20}$/.test(lang) ? lang : "";
	const mine = typeof own === "string" && /^[\w-]{1,20}$/.test(own) ? own : "";
	if (!allowCall("transcript", req, PER_DAY)) return res.status(429).json({ error: "too_many" });

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
	try {
		let answer = await player(videoId, controller.signal);
		let tracks = captionTracks(answer);
		if (!tracks.length) {
			const key = await pageKey(videoId, controller.signal);
			if (key) {
				answer = (await player(videoId, controller.signal, key)) || answer;
				tracks = captionTracks(answer);
			}
		}
		if (!tracks.length) {
			const status = answer && answer.playabilityStatus && answer.playabilityStatus.status;
			// "LOGIN_REQUIRED" here is YouTube asking whether this server is a bot.
			if (status && status !== "OK") return res.status(502).json({ error: "blocked", status });
			return res.status(404).json({ error: "none" });
		}
		const track = pickTrack(tracks, want, mine, typeof auto === "boolean" ? auto : null);
		const xmlRes = await fetch(track.url, { signal: controller.signal, headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" } });
		if (!xmlRes.ok) return res.status(502).json({ error: "upstream", status: xmlRes.status });
		const xml = await xmlRes.text();
		if (xml.length > MAX_XML) return res.status(413).json({ error: "too_large" });
		const cues = parseTimedText(xml);
		// An empty track: YouTube wants a sign-in token for it.
		if (!cues.length) return res.status(502).json({ error: "blocked" });
		return res.status(200).json({
			lang: track.lang,
			name: track.name,
			auto: track.auto,
			cues,
			tracks: tracks.map(({ lang: l, name, auto }) => ({ lang: l, name, auto })),
		});
	} catch (_) {
		return res.status(502).json({ error: "unreachable" });
	} finally {
		clearTimeout(timer);
	}
}
