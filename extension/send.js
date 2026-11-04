// Hands what was saved to the app's share door (/share-target, the same one
// the phone's Share button uses). A social post's pictures, and a video's
// thumbnail, are downloaded first and go along as files (the sites' picture
// addresses stop working after a while); the video itself stays on its site.
// A web page goes as its link: the app reads it (with Firecrawl) into a card.
// The app's service worker keeps the files on the device and opens the new card.

const DEFAULT_APP = "https://sincerely-yours-murex.vercel.app";
const MAX_PICTURES = 10;
const status = document.getElementById("status");
const detail = document.getElementById("detail");
const form = document.getElementById("form");

let key = "";
const fail = (what, why) => {
	status.textContent = what;
	detail.textContent = why || "";
	// Saving in a hidden tab: the pop-up on the page says so, and this tab closes.
	chrome.runtime.sendMessage({ type: "failed", key, error: why ? `${what}. ${why}` : what }).catch(() => {});
};

const extOf = (type) => ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif", "image/heic": "heic" })[type] || "jpg";

/** A picture's file, or null when it won't come down. */
async function download(url, name) {
	try {
		const res = await fetch(url, { credentials: "omit" });
		if (!res.ok) return null;
		const blob = await res.blob();
		const type = /^image\//.test(blob.type) ? blob.type : "image/jpeg";
		return new File([blob], `${name}.${extOf(type)}`, { type });
	} catch (_) {
		return null;
	}
}

async function run() {
	key = location.hash.slice(1);
	const item = (await chrome.storage.session.get(key))[key];
	await chrome.storage.session.remove(key);
	if (!item) return fail("Nothing to save", "Go back to the page and press the button again.");
	const { app = DEFAULT_APP } = await chrome.storage.sync.get("app");
	form.action = `${app.replace(/\/+$/, "")}/share-target`;

	// Any other page: its link, for the app to read.
	if (item.kind === "web") {
		status.textContent = "Saving the page…";
		form.elements.title.value = item.title || "";
		form.elements.url.value = item.url;
		form.elements.card.value = JSON.stringify({ from: "web", ext: chrome.runtime.id, key });
		status.textContent = "Opening Sincerely Yours…";
		return form.submit();
	}

	const post = item.post;
	const wanted = [
		...(post.video && post.video.thumbnail ? [{ url: post.video.thumbnail, role: "thumbnail" }] : []),
		...(post.images || []).slice(0, MAX_PICTURES).map((url) => ({ url, role: "picture" })),
	];
	const files = [];
	const roles = [];
	for (const [i, w] of wanted.entries()) {
		status.textContent = w.role === "thumbnail" ? "Saving the video's thumbnail…" : wanted.length > 1 ? `Saving picture ${i + 1} of ${wanted.length}…` : "Saving the picture…";
		const file = await download(w.url, `${post.platform}-${i + 1}`);
		// One piece that won't come down is left out; the rest still make the card.
		if (file) {
			files.push(file);
			roles.push(w.role);
		}
	}
	if (!files.length && !post.text) return fail("Couldn't download the post", "The site didn't hand over its pictures. Reload the page and try again.");

	const dt = new DataTransfer();
	files.forEach((f) => dt.items.add(f));
	form.elements.files.files = dt.files;
	form.elements.url.value = "";
	form.elements.card.value = JSON.stringify({
		from: "social",
		platform: post.platform,
		url: post.url,
		author: post.author || "",
		handle: post.handle || "",
		text: post.text || "",
		publishedAt: post.publishedAt || "",
		video: !!post.video,
		roles,
		ext: chrome.runtime.id,
		key,
	});
	status.textContent = "Opening Sincerely Yours…";
	if (post.partial) detail.textContent = "The site didn't answer, so only the pictures already on the page were saved.";
	form.submit();
}

run().catch((e) => fail("Something went wrong", e && e.message));
