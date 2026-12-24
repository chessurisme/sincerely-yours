// The two lists that open from the reader's bar, Contents (toc.js) and
// Bookmarks (bookmarks.js): opening one closes the other.
import { readerBookmarksBtn, readerBookmarksPanel, readerToc, readerTocBtn } from "./elements.js";

export function closeToc({ refocus = false } = {}) {
	if (readerToc.hidden) return;
	readerToc.hidden = true;
	readerTocBtn.setAttribute("aria-expanded", "false");
	if (refocus) readerTocBtn.focus({ preventScroll: true });
}

export function closeBookmarks({ refocus = false } = {}) {
	if (readerBookmarksPanel.hidden) return;
	readerBookmarksPanel.hidden = true;
	readerBookmarksBtn.setAttribute("aria-expanded", "false");
	if (refocus) readerBookmarksBtn.focus({ preventScroll: true });
}
