// A YouTube video's transcript, through the app's own server (/api/transcript),
// since YouTube doesn't let a browser read its captions from another site.

/** Why a transcript couldn't be had, in a few plain words. */
export class TranscriptError extends Error {
	constructor(reason) {
		super(reason);
		// "none" (the video has no captions), "blocked" (YouTube said no to the
		// server), "busy" (too many asks today), "unreachable".
		this.reason = reason;
	}
}

/**
 * The transcript of YouTube video `videoId`: { lang, name, auto, cues, tracks }.
 * `lang` picks a track (from `tracks`; `auto` for its automatic captions); without it, the reader's own language
 * is tried, then English. Throws TranscriptError.
 */
export async function fetchTranscript(videoId, lang = "", auto = null) {
	let res;
	try {
		res = await fetch("/api/transcript", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ videoId, lang, ...(typeof auto === "boolean" ? { auto } : {}), own: navigator.language || "" }),
		});
	} catch (_) {
		throw new TranscriptError("unreachable");
	}
	let data = {};
	try {
		data = await res.json();
	} catch (_) {
		// Not JSON: the server isn't there (an old copy of the app) or broke.
	}
	if (res.ok && Array.isArray(data.cues) && data.cues.length) return data;
	if (res.status === 404 && data.error === "none") throw new TranscriptError("none");
	if (res.status === 429) throw new TranscriptError("busy");
	if (data.error === "blocked") throw new TranscriptError("blocked");
	throw new TranscriptError("unreachable");
}
