// Downloads the post's pictures or video and sends them to the app's
// share door (/share-target, the same one the phone's Share button uses).
// The app's service worker keeps them on the device and opens the new card.

const DEFAULT_APP = "https://sincerely-yours-murex.vercel.app";
const status = document.getElementById("status");
const detail = document.getElementById("detail");
const form = document.getElementById("form");

let key = "";
const fail = (what, why) => {
	status.textContent = what;
	detail.textContent = why || "";
	// Saving in a hidden tab: the pop-up on Instagram says so, and this tab closes.
	chrome.runtime.sendMessage({ type: "failed", key, error: why ? `${what}. ${why}` : what }).catch(() => {});
};

/** A short title: the caption's first line, or who posted it. */
function titleOf(post) {
	const line = (post.caption || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
	const words = line.replace(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u, "").trim();
	if (words) return words.length > 100 ? `${words.slice(0, 99).trimEnd()}…` : words;
	return post.author ? `@${post.author} on Instagram` : "";
}

const extOf = (type, kind) => ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "video/mp4": "mp4" })[type] || (kind === "video" ? "mp4" : "jpg");

async function run() {
	key = location.hash.slice(1);
	const post = (await chrome.storage.session.get(key))[key];
	await chrome.storage.session.remove(key);
	if (!post) return fail("Nothing to save", "Go back to Instagram and press the button again.");
	const { app = DEFAULT_APP } = await chrome.storage.sync.get("app");

	const files = [];
	for (const [i, m] of post.media.entries()) {
		status.textContent = post.media.length > 1 ? `Saving ${i + 1} of ${post.media.length}…` : m.kind === "video" ? "Saving the video…" : "Saving the picture…";
		try {
			const res = await fetch(m.url, { credentials: "omit" });
			if (!res.ok) throw new Error(res.status);
			const blob = await res.blob();
			const type = blob.type && blob.type !== "application/octet-stream" ? blob.type : m.kind === "video" ? "video/mp4" : "image/jpeg";
			files.push(new File([blob], `instagram-${post.code}-${i + 1}.${extOf(type, m.kind)}`, { type }));
		} catch (_) {
			// One piece that won't come down is left out; the rest still make the card.
		}
	}
	if (!files.length) return fail("Couldn't download the post", "Instagram didn't hand over its pictures. Reload the post and try again.");

	const dt = new DataTransfer();
	files.forEach((f) => dt.items.add(f));
	form.elements.files.files = dt.files;
	form.elements.title.value = titleOf(post);
	form.elements.url.value = post.url;
	form.elements.card.value = JSON.stringify({ from: "instagram", type: post.type, url: post.url, author: post.author, caption: post.caption, ext: chrome.runtime.id, key });
	form.action = `${app.replace(/\/+$/, "")}/share-target`;
	status.textContent = "Opening Sincerely Yours…";
	if (post.partial) detail.textContent = "Instagram didn't answer, so only the slides already on the page were saved.";
	form.submit();
}

run().catch((e) => fail("Something went wrong", e && e.message));
