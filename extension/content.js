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

/** The post, read from Instagram (or from the page when that fails), with its link. */
async function readPost(code) {
	const post = await fromApi(code).catch(() => fromPage(code));
	if (!post.media.length) throw new Error("That post has nothing to save");
	post.url = `https://www.instagram.com/${post.type === "video" ? "reel" : "p"}/${post.code}/`;
	return post;
}

// ---- The pop-up --------------------------------------------------------------------
// Bottom right of the page, in a shadow root so Instagram's styles don't reach it.

const ui = document.createElement("div");
ui.style.cssText = "all: initial; position: fixed; z-index: 2147483647; inset: 0; pointer-events: none;";
const shadow = ui.attachShadow({ mode: "closed" });
shadow.innerHTML = `<style>
	:host { --bg: #fbfdfc; --ink: #17211f; --gray: #5f6d69; --line: #d9e3e1; --teal: #0e5e63; --orange: #e4570f; --red: #d22b24; }
	@media (prefers-color-scheme: dark) { :host { --bg: #1d2423; --ink: #e2ebe9; --gray: #a7b3b0; --line: #2e3836; --teal: #7cc4c8; } }
	* { box-sizing: border-box; font-family: "Work Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
	.save { position: fixed; display: none; align-items: center; gap: 6px; height: 34px; padding: 0 14px 0 10px; border: 0; border-radius: 50px; background: var(--orange); color: #fff; font-size: 14px; font-weight: 600; cursor: pointer; pointer-events: auto; box-shadow: 0 2px 10px rgba(0,0,0,.25); }
	.save[data-on] { display: inline-flex; }
	.save:hover { filter: brightness(1.08); }
	.save:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
	.save svg { width: 18px; height: 18px; }
	.pop { position: fixed; right: 20px; bottom: 20px; width: min(340px, calc(100vw - 32px)); display: none; gap: 12px; align-items: center; padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); color: var(--ink); box-shadow: 0 8px 30px rgba(0,0,0,.18); pointer-events: auto; font-size: 14px; line-height: 1.4; }
	.pop[data-on] { display: flex; animation: up .2s ease-out; }
	@keyframes up { from { transform: translateY(8px); opacity: 0; } }
	@media (prefers-reduced-motion: reduce) { .pop[data-on] { animation: none; } .spin { animation-duration: 2s; } }
	.pop img { width: 36px; height: 36px; border-radius: 8px; flex: none; }
	.text { flex: 1; min-width: 0; }
	.title { font-weight: 600; }
	.detail { color: var(--gray); font-size: 13px; }
	.pop[data-state="error"] .title { color: var(--red); }
	.open { flex: none; border: 1px solid var(--teal); border-radius: 50px; background: none; color: var(--teal); padding: 5px 12px; font-size: 13px; font-weight: 600; cursor: pointer; }
	.open[hidden] { display: none; }
	.close { flex: none; border: 0; background: none; color: var(--gray); font-size: 18px; line-height: 1; cursor: pointer; padding: 2px; }
	.spin { width: 16px; height: 16px; border: 2px solid var(--line); border-top-color: var(--orange); border-radius: 50%; animation: turn .8s linear infinite; flex: none; }
	.spin[hidden] { display: none; }
	@keyframes turn { to { transform: rotate(360deg); } }
</style>
<button class="save" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>Save</button>
<div class="pop" role="status" aria-live="polite">
	<img alt="">
	<div class="text"><div class="title"></div><div class="detail"></div></div>
	<span class="spin"></span>
	<button class="open" type="button">Open</button>
	<button class="close" type="button" aria-label="Close">×</button>
</div>`;
(document.body || document.documentElement).append(ui);
const saveBtn = shadow.querySelector(".save");
const pop = shadow.querySelector(".pop");
pop.querySelector("img").src = chrome.runtime.getURL("icons/icon-48.png");

let closeTimer = 0;
let shownNote = "";
function popUp(state, title, detail = "", noteId = "") {
	clearTimeout(closeTimer);
	pop.dataset.state = state;
	pop.querySelector(".title").textContent = title;
	pop.querySelector(".detail").textContent = detail;
	pop.querySelector(".spin").hidden = state !== "saving";
	pop.querySelector(".open").hidden = state !== "saved";
	shownNote = noteId;
	pop.toggleAttribute("data-on", true);
	if (state !== "saving") closeTimer = setTimeout(closePop, state === "error" ? 8000 : 5000);
}
function closePop() {
	clearTimeout(closeTimer);
	pop.removeAttribute("data-on");
}
// Kept open while the pointer is on it.
pop.addEventListener("mouseenter", () => pop.dataset.state !== "saving" && clearTimeout(closeTimer));
pop.addEventListener("mouseleave", () => pop.dataset.state !== "saving" && (closeTimer = setTimeout(closePop, 2500)));
pop.querySelector(".close").addEventListener("click", closePop);
pop.querySelector(".open").addEventListener("click", () => {
	chrome.runtime.sendMessage({ type: "open", noteId: shownNote });
	closePop();
});

// ---- Saving ------------------------------------------------------------------------

const saving = new Set(); // posts on their way, so a double click saves once
const KIND = { carousel: "carousel", video: "reel", image: "post" };

async function savePost(code) {
	if (!code) return popUp("error", "No post here", "Open a post, reel or carousel first.");
	if (saving.has(code)) return;
	saving.add(code);
	popUp("saving", "Saving to Sincerely Yours…");
	try {
		const post = await readPost(code);
		popUp("saving", `Saving the ${KIND[post.type]}…`, post.partial ? "Only the slides already on the page" : "");
		const result = await chrome.runtime.sendMessage({ type: "save", post });
		if (!result || result.error) throw new Error((result && result.error) || "Couldn't save it");
		popUp("saved", result.already ? "Already saved" : "Saved to Sincerely Yours", result.already ? "It moved to the top." : post.partial ? "Only the slides already on the page." : "", result.noteId);
	} catch (e) {
		popUp("error", "Couldn't save it", e.message);
	} finally {
		saving.delete(code);
	}
}

// ---- The Save button on pictures -------------------------------------------------
// Shown on a post's picture while the pointer is on it. Instagram lays a
// clear layer over its pictures, so the picture is found under the pointer.

const isPostPicture = (el) => el instanceof HTMLImageElement && /^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//.test(el.currentSrc || el.src) && !/-19\//.test(el.currentSrc || el.src) && el.clientWidth >= 200 && el.clientHeight >= 150;

/** The post a picture belongs to: its link (grids), its post's link (feed), or the open post. */
function codeOf(img) {
	const a = img.closest("a[href]");
	if (a && CODE_RE.test(a.getAttribute("href"))) return CODE_RE.exec(a.getAttribute("href"))[1];
	const art = img.closest("article");
	const link = art && [...art.querySelectorAll("a[href]")].find((x) => CODE_RE.test(x.getAttribute("href")));
	if (link) return CODE_RE.exec(link.getAttribute("href"))[1];
	const here = CODE_RE.exec(location.pathname);
	return here ? here[1] : null;
}

let target = null;
let frame = 0;
function place(img) {
	const r = img.getBoundingClientRect();
	saveBtn.style.top = `${Math.max(8, r.bottom - 34 - 14)}px`;
	saveBtn.style.left = `${Math.max(8, r.right - saveBtn.offsetWidth - 14)}px`;
}
function hideButton() {
	target = null;
	saveBtn.removeAttribute("data-on");
}
document.addEventListener(
	"mousemove",
	(e) => {
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			// On the button itself (the page sees only its shadow host): keep it.
			if (e.target === ui) return;
			const img = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el instanceof HTMLImageElement);
			if (!img || !isPostPicture(img) || !codeOf(img)) return hideButton();
			if (img === target) return;
			target = img;
			saveBtn.toggleAttribute("data-on", true);
			place(img);
		});
	},
	{ passive: true },
);
addEventListener("scroll", () => target && place(target), { passive: true, capture: true });
saveBtn.addEventListener("click", (e) => {
	e.stopPropagation();
	if (target) savePost(codeOf(target));
	hideButton();
});

// The toolbar button and Alt+Shift+S (background.js).
chrome.runtime.onMessage.addListener((msg) => {
	if (msg && msg.type === "save-on-screen") savePost(codeOnScreen());
});
