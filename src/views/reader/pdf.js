// A PDF in the reader, laid out like an article: its pages one under another,
// each a sheet as wide as the column, drawn by pdf.js (Mozilla, Apache-2.0)
// as they scroll near. The card's summary, tags and details follow below, as
// on any card. pdf.js loads only when a PDF is opened.
//
// Each page has pdf.js's text layer over it: the page's words, invisible and
// in place, so they can be selected, highlighted, commented on and
// bookmarked like an article's (models/highlights.js finds them by their
// text). Each page can also take pins (views/reader/pins.js). The open PDF
// is kept while its card is open, so redrawing the card's marks doesn't load
// it again.
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import * as att from "../../models/attachments.js";
import { pdfFile } from "../../models/note.js";
import { pinButton } from "./pictures.js";

// A page wider than this (width over height) is drawn wider than the column and scrolls.
const WIDE_PAGE = 1.6;

let pdfjs = null;
async function loadPdfjs() {
	if (!pdfjs) {
		pdfjs = await import("pdfjs-dist");
		pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
	}
	return pdfjs;
}

/** The PDF's bytes: the file kept in the note, or else from its link. */
async function pdfSource(n) {
	const file = pdfFile(n);
	const blob = file && (await att.blobFor(file.id));
	if (blob) return { data: new Uint8Array(await blob.arrayBuffer()) };
	const a = n.article;
	const url = a && ((a.media && a.media.src) || a.url);
	return /^https?:\/\//.test(url || "") ? { url } : null;
}

// The PDF on show: which note, its pages, and when their text is in place.
let open = null; // { id, wrap, ready: Promise }

/**
 * The pages of the card's PDF. `onText` runs once every page's words are in
 * place (now, if they already are), to mark highlights, comments and pins.
 */
export function pdfPagesEl(n, onText) {
	if (open && open.id === n.id && open.wrap.querySelector(".pdf-page")) {
		clearMarks(open.wrap);
		open.ready.then(onText);
		return open.wrap;
	}
	const wrap = document.createElement("div");
	wrap.className = "pdf-pages";
	const status = document.createElement("p");
	status.className = "pdf-pages__status";
	// Said in an attribute (shown by the CSS), so it isn't part of the text marks are found in.
	status.dataset.say = "Opening the PDF…";
	wrap.append(status);
	const ready = load(n, wrap, status).catch(() => {
		status.dataset.say = "This PDF can't be shown here. Download it to read it.";
		status.classList.add("pdf-pages__status--error");
	});
	open = { id: n.id, wrap, ready };
	ready.then(onText);
	return wrap;
}

/** Takes the marks off the pages' words (highlights, comments, bookmarks), to be marked again. */
function clearMarks(wrap) {
	wrap.querySelectorAll("mark[data-hl], .comment-mark").forEach((m) => m.replaceWith(...m.childNodes));
	wrap.querySelectorAll(".bookmark-pin").forEach((b) => b.remove());
	wrap.normalize();
}

async function load(n, wrap, status) {
	const source = await pdfSource(n);
	if (!source) throw new Error("no pdf");
	const lib = await loadPdfjs();
	const doc = await lib.getDocument(source).promise;
	status.dataset.say = `${doc.numPages} page${doc.numPages === 1 ? "" : "s"}`;
	const pages = [];
	for (let i = 1; i <= doc.numPages; i++) {
		const page = await doc.getPage(i);
		const vp = page.getViewport({ scale: 1 });
		const sheet = document.createElement("figure");
		sheet.className = "pdf-page";
		sheet.setAttribute("aria-label", `Page ${i} of ${doc.numPages}`);
		// The page sits in a box that scrolls sideways, as a wide table or code does.
		const scroller = document.createElement("div");
		scroller.className = "pdf-page__scroll";
		scroller.tabIndex = 0;
		// The page itself: its picture, its words over it, and its pins.
		const surface = document.createElement("div");
		surface.className = "pdf-page__surface";
		surface.dataset.pinTarget = `page:${i}`;
		surface.style.setProperty("--ratio", `${vp.width} / ${vp.height}`);
		const canvas = document.createElement("canvas");
		canvas.className = "pdf-page__canvas";
		const words = document.createElement("div");
		words.className = "textLayer";
		surface.append(canvas, words);
		scroller.append(surface);
		const num = Object.assign(document.createElement("figcaption"), { className: "pdf-page__num" });
		num.dataset.say = `${i} / ${doc.numPages}`;
		// The page's buttons (pin a comment, hide the pins), top right, as on a picture.
		const tools = document.createElement("span");
		tools.className = "pic-frame__tools";
		tools.append(pinButton());
		sheet.append(tools, scroller, num);
		wrap.append(sheet);
		const p = { page, sheet, surface, canvas, width: vp.width, aspect: vp.width / vp.height, drawn: 0 };
		fit(p);
		pages.push(p);
		await new lib.TextLayer({ textContentSource: page.streamTextContent(), container: words, viewport: vp }).render().catch(() => {});
	}
	// A page is drawn as it comes near.
	const seen = new IntersectionObserver(
		(entries) => {
			for (const e of entries) {
				if (!e.isIntersecting) continue;
				const p = pages.find((x) => x.sheet === e.target);
				if (p) draw(p);
			}
		},
		{ rootMargin: "800px 0px" },
	);
	pages.forEach((p) => seen.observe(p.sheet));
	// The column changes width (the window, the notes pane): pages fit again, and those drawn are drawn again.
	let lastWidth = wrap.clientWidth;
	new ResizeObserver(() => {
		if (!wrap.clientWidth || wrap.clientWidth === lastWidth) return;
		lastWidth = wrap.clientWidth;
		pages.forEach(fit);
		pages.filter((p) => p.drawn).forEach(draw);
	}).observe(wrap);
}

/**
 * Sizes a page: it fills the column; one much wider than tall (a slide, a
 * spreadsheet) is bigger, so it stays readable, and scrolls sideways. Its
 * words scale along (pdf.js sizes them by --total-scale-factor).
 */
function fit(p) {
	const column = p.sheet.clientWidth || p.sheet.parentElement.clientWidth;
	if (!column) return 0;
	const width = Math.round(column * Math.max(1, p.aspect / WIDE_PAGE));
	p.surface.style.width = `${width}px`;
	p.surface.style.setProperty("--total-scale-factor", String(width / p.width));
	return width;
}

async function draw(p) {
	const width = fit(p);
	if (!width || p.drawn === width) return;
	p.drawn = width;
	const ratio = Math.min(window.devicePixelRatio || 1, 2);
	const vp = p.page.getViewport({ scale: (width / p.width) * ratio });
	p.canvas.width = Math.floor(vp.width);
	p.canvas.height = Math.floor(vp.height);
	await p.page.render({ canvas: p.canvas, canvasContext: p.canvas.getContext("2d"), viewport: vp }).promise.catch(() => {});
}
