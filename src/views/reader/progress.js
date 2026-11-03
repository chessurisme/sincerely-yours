// Reading progress.
//
// The line along the bar's edge fills as a long card is read; cards that fit
// in a screen or two don't get one. Scroll events fold into one update a frame.
import { session } from "../../models/reader-session.js";
import { reader, readerDoc, readerProgress, readerTocBtn } from "./elements.js";
import { markTocSection } from "./toc.js";

// The bar itself starts tucked away when a card opens (controllers/reader/
// reader.js), slides away while reading on (scrolling down) and comes back on
// any scroll up, leaving only the progress line at the top.

let progressFrame = 0;

function updateReaderProgress() {
	progressFrame = 0;
	const max = readerDoc.scrollHeight - readerDoc.clientHeight;
	const top = readerDoc.scrollTop;
	const delta = top - session.lastScroll;
	// Only a scroll the reader makes moves the bar: not a picture coming in, or the page growing.
	if (delta < -6) reader.classList.remove("reader--bar-away");
	else if (delta > 6) reader.classList.add("reader--bar-away");
	if (Math.abs(delta) > 6) session.lastScroll = top;
	reader.classList.toggle("reader--scrolled", top > 4);
	reader.classList.toggle("reader--long", max > readerDoc.clientHeight * 1.5);
	readerProgress.style.setProperty("--progress", max > 0 ? Math.min(1, readerDoc.scrollTop / max).toFixed(4) : "0");
	if (!readerTocBtn.hidden) markTocSection();
}

export function scheduleReaderProgress() {
	if (!progressFrame) progressFrame = requestAnimationFrame(updateReaderProgress);
}
