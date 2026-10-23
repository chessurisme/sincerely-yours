// Bookmarks.
//
// A bookmark keeps a place in the card: the selected words, anchored like a
// comment's passage. It shows as a small ribbon where the passage starts and
// is listed under Contents, which jumps back to it.
import { readerBookmarks, session } from "../../models/reader-session.js";
import { $$ } from "../dom.js";
import { bookmarkIcon } from "../icons/lucide.js";
import { reduceMotion } from "../media-queries.js";
import { readerBody, readerBookmarkList, readerBookmarksBtn, readerBookmarksPanel } from "./elements.js";
import { locate } from "./passages.js";
import { closeToc } from "./toc.js";

/** A ribbon at the start of each bookmarked passage still in the card. */
export function paintBookmarks() {
	if (session.mode === "read" && session.preview < 0) {
		const full = readerBody.textContent;
		const placed = readerBookmarks()
			.map((b) => ({ b, at: locate(full, b) }))
			.filter((x) => x.at >= 0)
			.sort((x, y) => y.at - x.at); // later first, so earlier offsets hold
		for (const { b, at } of placed) placePin(at, b.id);
	}
	buildBookmarkList();
	$$("[data-bookmark]", readerBookmarkList).forEach((btn) => {
		const found = !!readerBody.querySelector(`.bookmark-pin[data-bookmark="${CSS.escape(btn.dataset.bookmark)}"]`);
		btn.disabled = !found;
		btn.title = found ? "Go to bookmark" : "This passage has changed";
	});
}

function placePin(offset, id) {
	const walk = document.createTreeWalker(readerBody, NodeFilter.SHOW_TEXT);
	let at = 0;
	for (let node = walk.nextNode(); node; node = walk.nextNode()) {
		if (offset < at + node.data.length) {
			const target = offset > at ? node.splitText(offset - at) : node;
			const pin = document.createElement("button");
			pin.type = "button";
			pin.className = "bookmark-pin";
			pin.dataset.bookmark = id;
			pin.innerHTML = bookmarkIcon;
			pin.setAttribute("aria-label", "Bookmark. Remove it");
			target.before(pin);
			return;
		}
		at += node.data.length;
	}
}

export function showBookmark(id) {
	const pin = readerBody.querySelector(`.bookmark-pin[data-bookmark="${CSS.escape(id)}"]`);
	if (pin) pin.scrollIntoView({ block: "start", behavior: reduceMotion.matches ? "auto" : "smooth" });
}

// ---- Bookmarks list ---------------------------------------------------------------

/** The Bookmarks button and its list; only while reading the current version. */
function buildBookmarkList() {
	const bookmarks = session.mode === "read" && session.preview < 0 ? readerBookmarks() : [];
	readerBookmarksBtn.hidden = !bookmarks.length;
	closeBookmarks();
	readerBookmarkList.replaceChildren(
		...bookmarks.map((b) => {
			const li = document.createElement("li");
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "toc__item toc__item--bookmark";
			btn.dataset.bookmark = b.id;
			btn.innerHTML = bookmarkIcon;
			const label = document.createElement("span");
			label.textContent = b.quote;
			btn.append(label);
			li.append(btn);
			return li;
		}),
	);
}

export function openBookmarks() {
	closeToc();
	readerBookmarksPanel.hidden = false;
	readerBookmarksBtn.setAttribute("aria-expanded", "true");
	const first = readerBookmarkList.querySelector("button:not(:disabled)");
	if (first) first.focus({ preventScroll: true });
}

export function closeBookmarks({ refocus = false } = {}) {
	if (readerBookmarksPanel.hidden) return;
	readerBookmarksPanel.hidden = true;
	readerBookmarksBtn.setAttribute("aria-expanded", "false");
	if (refocus) readerBookmarksBtn.focus({ preventScroll: true });
}
