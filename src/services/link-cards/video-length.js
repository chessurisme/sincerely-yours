// How long a video plays, in seconds, from its own page: YouTube, TED and TikTok
// leave it out of their oEmbed answers.
import { fetchPage } from "./page.js";

const WAIT_MS = 8000; // a card is never held up longer than this for its length

/** "PT1H2M3S" in seconds; 0 when it isn't one. */
function isoSeconds(v) {
	const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)(?:\.\d+)?S)?$/i.exec(v);
	return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
}

/** The length a video's page gives, in seconds, or null. */
export function lengthInPage(html) {
	const find = (re) => (re.exec(html) || [])[1] || "";
	const s =
		Number(find(/"videoDetails":\{"videoId":"[\w-]{11}"[^{}]*?"lengthSeconds":"(\d+)"/)) ||
		isoSeconds(find(/<meta[^>]+itemprop="duration"[^>]+content="([^"]+)"/i)) ||
		Number(find(/<meta[^>]+property="(?:og:)?video:duration"[^>]+content="(\d+)/i)) ||
		isoSeconds(find(/"duration"\s*:\s*"(P[^"]+)"/)) ||
		Number(find(/"video":\{"id":"\d+"[^{}]*?"duration":(\d+)/));
	return s > 0 ? s : null;
}

/** The length of the video at `url`, or null when its page can't be read in time. */
export async function videoLength(url) {
	let timer;
	const late = new Promise((r) => (timer = setTimeout(r, WAIT_MS, null)));
	try {
		return await Promise.race([fetchPage(url).then((page) => lengthInPage(page.html)), late]);
	} catch (_) {
		return null;
	} finally {
		clearTimeout(timer);
	}
}
