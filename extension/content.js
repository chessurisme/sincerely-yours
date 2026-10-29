// Runs on instagram.com. Reads the post on screen the way the page itself
// does: with Instagram's own web API, as the person who's signed in. No
// login or cookie leaves the page; only the post's media addresses and
// caption go back to the extension.

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const CODE_RE = /\/(?:p|reels?|tv)\/([\w-]+)/;

/** A post's number, from the code in its address (the first 11 letters; a private link has more). */
function mediaId(code) {
	let id = 0n;
	for (const c of code.slice(0, 11)) id = id * 64n + BigInt(ALPHABET.indexOf(c));
	return id.toString();
}

/** The post on screen: the one in the address, or else the feed post nearest the middle. */
function codeOnScreen() {
	const here = CODE_RE.exec(location.pathname);
	if (here) return here[1];
	const middle = innerHeight / 2;
	let best = null;
	for (const art of document.querySelectorAll("article")) {
		const r = art.getBoundingClientRect();
		if (r.bottom < 0 || r.top > innerHeight) continue;
		const d = Math.abs((r.top + r.bottom) / 2 - middle);
		const a = [...art.querySelectorAll("a[href]")].find((x) => CODE_RE.test(x.getAttribute("href")));
		if (a && (!best || d < best.d)) best = { d, code: CODE_RE.exec(a.getAttribute("href"))[1] };
	}
	return best && best.code;
}

const biggest = (list) => (list || []).slice().sort((a, b) => b.width * b.height - a.width * a.height)[0];
const picture = (m) => biggest(m.image_versions2 && m.image_versions2.candidates);

/** One piece of a post: a video's file, or a picture's. A video in a carousel comes as its cover picture (carousels show pictures). */
function mediaOf(m, asPicture) {
	const v = !asPicture && biggest(m.video_versions);
	if (v) return { kind: "video", url: v.url };
	const p = picture(m);
	return p ? { kind: "image", url: p.url } : null;
}

async function fromApi(code) {
	const res = await fetch(`/api/v1/media/${mediaId(code)}/info/`, {
		credentials: "include",
		headers: { "X-IG-App-ID": "936619743392459", "X-Requested-With": "XMLHttpRequest" },
	});
	if (!res.ok) throw new Error(`Instagram answered ${res.status}`);
	const item = ((await res.json()).items || [])[0];
	if (!item) throw new Error("Instagram sent no post");
	const type = item.media_type === 8 ? "carousel" : item.media_type === 2 ? "video" : "image";
	const media = type === "carousel" ? (item.carousel_media || []).map((m) => mediaOf(m, true)) : [mediaOf(item, false)];
	return {
		type,
		code: item.code || code,
		author: (item.user && item.user.username) || "",
		caption: (item.caption && item.caption.text) || "",
		media: media.filter(Boolean),
	};
}

/** When the API won't answer: the post's pictures already drawn on the page (only the slides loaded so far; no video). */
function fromPage(code) {
	const box = document.querySelector('div[role="dialog"] article') || document.querySelector("main article") || document.querySelector("main");
	const urls = [];
	for (const img of (box || document).querySelectorAll("img")) {
		const best = (img.srcset || "").split(",").map((s) => s.trim().split(/\s+/)).sort((a, b) => parseInt(b[1]) - parseInt(a[1]))[0];
		const url = (best && best[0]) || img.currentSrc || img.src;
		// Profile pictures live under "…-19/"; the post's own are everything else.
		if (/^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//.test(url) && !/-19\//.test(url) && !urls.includes(url)) urls.push(url);
	}
	if (!urls.length) throw new Error("No pictures found on this page");
	const user = /^\/([\w.]+)\/(?:p|reel)\//.exec(location.pathname);
	return { type: urls.length > 1 ? "carousel" : "image", code, author: user ? user[1] : "", caption: "", media: urls.map((url) => ({ kind: "image", url })), partial: true };
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
	if (!msg || msg.type !== "read-post") return;
	const code = codeOnScreen();
	if (!code) {
		reply({ error: "Open a post, reel or carousel first" });
		return;
	}
	fromApi(code)
		.catch(() => fromPage(code))
		.then((post) => {
			if (!post.media.length) throw new Error("That post has nothing to save");
			post.url = `https://www.instagram.com/${post.type === "video" ? "reel" : "p"}/${post.code}/`;
			reply(post);
		})
		.catch((e) => reply({ error: e.message }));
	return true; // the answer comes later
});
