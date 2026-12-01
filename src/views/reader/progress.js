// Reading progress.
//
// The line along the bar's edge fills as a long card is read; cards that fit
// in a screen or two don't get one. Scroll events fold into one update a frame.
import { reader, readerDoc, readerProgress, readerTocBtn } from "./elements.js";
import { markTocSection } from "./toc.js";

let progressFrame = 0;

function updateReaderProgress() {
	progressFrame = 0;
	if (!reader.classList.contains("reader--open")) return;
	const max = readerDoc.scrollHeight - readerDoc.clientHeight;
	const top = readerDoc.scrollTop;
	reader.classList.toggle("reader--scrolled", top > 4);
	reader.classList.toggle("reader--long", max > readerDoc.clientHeight * 1.5);
	readerProgress.style.setProperty("--progress", max > 0 ? Math.min(1, readerDoc.scrollTop / max).toFixed(4) : "0");
	if (!readerTocBtn.hidden) markTocSection();
}

export function scheduleReaderProgress() {
	if (!progressFrame) progressFrame = requestAnimationFrame(updateReaderProgress);
}
