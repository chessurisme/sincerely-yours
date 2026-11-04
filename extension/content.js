// Runs on every web page. Saves what's on screen into Sincerely Yours:
//   - on a social site (sites.js), the post on screen, as a social post card:
//     its words, pictures, and a video's thumbnail (the video plays on its site);
//   - anywhere else, the page's link, which the app reads (with Firecrawl).
// A post is read the way the site's own page reads it, as the person who's
// signed in. No login or cookie leaves the page; only the post (or the
// link) goes back to the extension.

// Only once per page, even when the toolbar button had to add this script.
if (!globalThis.__syContent) {
globalThis.__syContent = true;

// ---- The pop-up --------------------------------------------------------------------
// Bottom right of the page, in a shadow root so the site's styles don't reach it.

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

const saving = new Set(); // what's on its way, so a double click saves once
const HOMES = /^\/(?:|home|feed\/?|foryou|following|explore\/?|dashboard|notifications|search.*)$/;

/** A page's own address: its canonical link when it's on the same site, without tracking. */
function pageUrl() {
	let url = location.href;
	const canonical = document.querySelector('link[rel="canonical"]');
	try {
		const c = canonical && new URL(canonical.href, location.href);
		if (c && c.protocol === "https:" && c.hostname.replace(/^www\./, "") === location.hostname.replace(/^www\./, "")) url = c.href;
		const u = new URL(url);
		for (const k of [...u.searchParams.keys()]) if (/^(?:utm_|fbclid$|gclid$|mc_eid$|mc_cid$|igshid$|si$)/.test(k)) u.searchParams.delete(k);
		u.hash = "";
		return u.href;
	} catch (_) {
		return location.href;
	}
}

/**
 * What to save: { kind: "social", post } for a post on a social site, or
 * { kind: "web", url, title } for any other page. On a social site's feed
 * with no post on screen, it says so instead.
 */
async function whatsOnScreen(read) {
	const site = SYSites.here();
	if (site) {
		const post = await (read || site.read)();
		if (post) return { kind: "social", site: site.name, post };
		if (HOMES.test(location.pathname)) throw Object.assign(new Error(`Scroll a ${site.name} post to the middle, or open one.`), { title: "No post here" });
	}
	if (!/^https?:$/.test(location.protocol)) throw new Error("Only web pages can be saved.");
	return { kind: "web", url: pageUrl(), title: document.title.trim().slice(0, 300) };
}

async function saveOnScreen(read, key = location.href) {
	if (saving.has(key)) return;
	saving.add(key);
	popUp("saving", "Saving to Sincerely Yours…");
	try {
		const item = await whatsOnScreen(read);
		if (item.kind === "social") {
			if (!item.post.text && !item.post.images.length && !(item.post.video && item.post.video.thumbnail)) throw new Error("That post has nothing to save");
			popUp("saving", `Saving the ${item.site} post…`, item.post.video ? "The video stays on its site; its thumbnail is saved." : item.post.partial ? "Only the pictures already on the page" : "");
		} else popUp("saving", "Saving this page…", "The app will read it and make its card.");
		const result = await chrome.runtime.sendMessage({ type: "save", item });
		if (!result || result.error) throw new Error((result && result.error) || "Couldn't save it");
		const done = item.kind === "social" ? `${item.site} post saved` : "Page saved";
		popUp("saved", result.already ? "Already saved" : done, result.already ? "It moved to the top." : item.post && item.post.partial ? "Only the pictures already on the page." : "", result.noteId);
	} catch (e) {
		popUp("error", e.title || "Couldn't save it", e.message);
	} finally {
		saving.delete(key);
	}
}

// ---- The Save button on Instagram pictures --------------------------------------
// Shown on a post's picture while the pointer is on it. Instagram lays a
// clear layer over its pictures, so the picture is found under the pointer.

if (SYSites.here() && SYSites.here().id === "instagram") {
	const ig = SYSites.instagram;
	let target = null;
	let frame = 0;
	const place = (img) => {
		const r = img.getBoundingClientRect();
		saveBtn.style.top = `${Math.max(8, r.bottom - 34 - 14)}px`;
		saveBtn.style.left = `${Math.max(8, r.right - saveBtn.offsetWidth - 14)}px`;
	};
	const hideButton = () => {
		target = null;
		saveBtn.removeAttribute("data-on");
	};
	document.addEventListener(
		"mousemove",
		(e) => {
			if (frame) return;
			frame = requestAnimationFrame(() => {
				frame = 0;
				// On the button itself (the page sees only its shadow host): keep it.
				if (e.target === ui) return;
				const img = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el instanceof HTMLImageElement);
				if (!img || !ig.isPicture(img) || !ig.codeOf(img)) return hideButton();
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
		const code = target && ig.codeOf(target);
		if (code) saveOnScreen(() => ig.read(code), code);
		hideButton();
	});
}

// The toolbar button and Alt+Shift+S (background.js).
chrome.runtime.onMessage.addListener((msg) => {
	if (msg && msg.type === "save-on-screen") saveOnScreen();
});

}
