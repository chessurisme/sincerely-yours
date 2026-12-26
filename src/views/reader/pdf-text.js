// The PDF text view emits reading intent through its controller adapter.
import { report } from "../../models/problems.js";
import { markdownToCardHTML } from "../../utils/markdown.js";
import { joinBrokenPages } from "../../utils/page-joins.js";
import { addCodeCopy } from "../code-copy.js";
import { openPagePeek } from "./page-peek.js";
import { PdfComing, waitForPdfFile } from "./pdf-wait.js";
export { notePdfPages, notePdfMarkdown, splitPages } from "../../models/pdf-text.js";
let readPdfMarkdown = () => Promise.reject(new Error("PDF reader is not initialized"));
export function onReadPdf(read) { readPdfMarkdown = read; }

/** Long shimmering lines in the shape of a few pages of text, while Marker reads. */
function longSkeleton() {
	const box = document.createElement("div");
	box.className = "pdf-text__skeleton";
	box.setAttribute("aria-hidden", "true");
	const widths = [96, 90, 94, 88, 72, 0, 92, 97, 85, 93, 60, 0, 94, 89, 95, 91, 78, 0, 90, 96, 87, 64];
	for (let page = 0; page < 3; page++) {
		const head = document.createElement("span");
		head.className = "pdf-skeleton__line pdf-skeleton__line--head";
		head.style.width = `${[46, 38, 52][page]}%`;
		box.append(head);
		for (const w of widths) {
			const line = document.createElement("span");
			line.className = w ? "pdf-skeleton__line" : "pdf-skeleton__gap";
			if (w) line.style.width = `${w}%`;
			box.append(line);
		}
	}
	return box;
}

// The text on show: which note, and when its words are in place. Kept while
// the card is open, so marking a comment doesn't read the PDF again.
let open = null; // { id, wrap, ready: Promise }
export function resetPdfTextView() { open = null; }

/**
 * The text view: what it's read from, then each page, its number small at
 * its side (as on jw.org), shown unless the reader's page-number button hides
 * them; tapping one peeks at that page as it looks in the PDF. `onText` runs once the words are in, to mark highlights and comments.
 */
export function pdfTextEl(n, onText) {
	if (open && open.id === n.id && open.wrap.querySelector(".pdf-text__page")) {
		clearMarks(open.wrap);
		open.ready.then(onText);
		return open.wrap;
	}
	const wrap = document.createElement("div");
	wrap.className = "pdf-text";
	fillText(n, wrap, onText);
	return wrap;
}

/** The PDF's text, page by page, into `wrap` (or, while its file is still syncing, a wait for it). */
function fillText(n, wrap, onText) {
	wrap.replaceChildren();
	wrap.setAttribute("aria-busy", "true");
	const status = document.createElement("p");
	status.className = "pdf-pages__status";
	const skeleton = longSkeleton();
	wrap.append(status, skeleton);
	const ready = readPdfMarkdown(n, (text) => (status.dataset.say = text))
		.then(async ({ pages, from, why }) => {
			if (open?.wrap !== wrap) return;
			skeleton.remove();
			const count = `${pages.length} page${pages.length === 1 ? "" : "s"}`;
			status.dataset.say = from === "pdf" ? `${count} · the PDF's own words` : `${count} · Markdown`;
			if (why) {
				const note = document.createElement("p");
				note.className = "pdf-text__why";
				note.textContent = `${why} Scanned pages may show no words.`;
				wrap.append(note);
			}
			if (!pages.some((p) => p.markdown.trim())) {
				status.dataset.say = "No words could be found in this PDF.";
				return;
			}
			// Text a page break cut in two reads whole, on the page it starts on.
			// A long PDF (a scanned book read by OCR runs to hundreds of pages)
			// goes in a few pages at a time, with a pause between, so the first
			// pages show at once and the reader never freezes while the rest come.
			let slice = performance.now();
			for (const p of joinBrokenPages(pages)) {
				if (performance.now() - slice > SLICE_MS) {
					await breather();
					// The view was closed or swapped meanwhile: the rest isn't wanted.
					if (open?.wrap !== wrap) return;
					slice = performance.now();
				}
				const section = document.createElement("section");
				section.className = "pdf-text__page";
				section.setAttribute("aria-label", `Page ${p.page}`);
				// Said in an attribute (drawn by the CSS), so it isn't part of the text marks are found in.
				// Tapping it peeks at the page as it looks in the PDF (views/reader/page-peek.js).
				const num = document.createElement("button");
				num.type = "button";
				num.className = "pdf-text__num";
				num.dataset.say = String(p.page);
				num.setAttribute("aria-label", `Peek at page ${p.page}`);
				num.title = `Peek at page ${p.page}`;
				num.addEventListener("click", () => openPagePeek(n, p.page, pages.length));
				const body = document.createElement("div");
				body.className = "pdf-text__md";
				// A page whose only words went up to the page before has nothing of its own: not "no words".
				body.innerHTML = p.markdown ? markdownToCardHTML(p.markdown) : p.joined ? "" : `<p class="pdf-text__none">No words on this page.</p>`;
				addCodeCopy(body);
				section.append(num, body);
				// Out of sight, a page isn't laid out or painted (styles:
				// content-visibility); till it's first shown, it holds about the
				// height its words will take, so the scrollbar and jumps stay near right.
				section.style.containIntrinsicBlockSize = `auto ${estimatedHeight(p.markdown)}px`;
				wrap.append(section);
			}
		})
		.catch((e) => {
			if (open?.wrap !== wrap) return;
			skeleton.remove();
			if (e instanceof PdfComing) return waitForPdfFile(e.fileId, wrap, status, () => fillText(n, wrap, onText));
			report("A PDF's words could not be shown", e, { level: "warn", part: "PDF" });
			status.dataset.say = "This PDF can't be read here.";
			status.classList.add("pdf-pages__status--error");
		})
		.finally(() => wrap.removeAttribute("aria-busy"));
	open = { id: n.id, wrap, ready };
	ready.then(onText);
	return ready;
}

// How long the text view works before letting a frame through, while it fills in.
const SLICE_MS = 12;

/** A pause, so what's waiting (a tap, a scroll, a frame) goes first. scheduler.yield()
 *  came straight back ahead of the frame: five pieces ran in one, a quarter
 *  second each time, even after the card was put away. This waits for the
 *  frame to be drawn, then lets a tap or scroll go before the next piece. */
const breather = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/** About how tall a page of Markdown is once shown: its lines at the column's width, its paragraphs' gaps. */
function estimatedHeight(markdown) {
	if (!markdown) return 40;
	const lines = markdown.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 80)), 0);
	return Math.min(20000, Math.round(lines * 18 + 40));
}

/** Takes the marks off the words (highlights, comments, bookmarks), to be marked again. */
function clearMarks(wrap) {
	wrap.querySelectorAll("mark[data-hl], .comment-mark").forEach((m) => m.replaceWith(...m.childNodes));
	wrap.querySelectorAll(".bookmark-pin").forEach((b) => b.remove());
	wrap.normalize();
}
