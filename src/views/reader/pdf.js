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
import { db } from "../../models/db.js";
import { pdfFile } from "../../models/note.js";
import { readerDoc } from "./elements.js";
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
let open = null; // { id, wrap, ready: Promise, doc: Promise }

// Grey sheets with lines shimmering on them stand in for the pages while the PDF opens.
const SKELETON_PAGES = 2;

function skeletonEl() {
	const sheet = document.createElement("div");
	sheet.className = "pdf-skeleton";
	sheet.setAttribute("aria-hidden", "true");
	for (const w of [62, 92, 88, 95, 70, 0, 90, 84, 93, 56]) {
		const line = document.createElement("span");
		line.className = w ? "pdf-skeleton__line" : "pdf-skeleton__gap";
		if (w) line.style.width = `${w}%`;
		sheet.append(line);
	}
	return sheet;
}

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
	fillPages(n, wrap, onText);
	return wrap;
}

/** A PDF whose file is still coming down to this device from Drive. */
class PdfComing extends Error {
	constructor(fileId) {
		super("The PDF is still syncing to this device.");
		this.fileId = fileId;
	}
}

/** Loads the card's PDF into `wrap` (its pages, or a note that it's syncing). */
function fillPages(n, wrap, onText) {
	wrap.replaceChildren();
	wrap.setAttribute("aria-busy", "true");
	const status = document.createElement("p");
	status.className = "pdf-pages__status";
	// Said in an attribute (shown by the CSS), so it isn't part of the text marks are found in.
	status.dataset.say = "Opening the PDF…";
	wrap.append(status);
	for (let i = 0; i < SKELETON_PAGES; i++) wrap.append(skeletonEl());
	const doc = openDoc(n);
	// A PDF still syncing rejects here, before load() waits for it: handled below, so it isn't an unhandled error.
	doc.catch(() => {});
	const ready = load(doc, wrap, status)
		.catch((e) => {
			if (e instanceof PdfComing) return waitForFile(n, e.fileId, wrap, onText);
			status.dataset.say = "This PDF can't be shown here. Download it to read it.";
			status.classList.add("pdf-pages__status--error");
		})
		.finally(() => {
			wrap.querySelectorAll(".pdf-skeleton").forEach((s) => s.remove());
			wrap.removeAttribute("aria-busy");
		});
	open = { id: n.id, wrap, ready, doc };
	ready.then(onText);
	// Once its pages are in: back to where the reader left off, then keep track of where it is.
	ready.then(() => {
		resumeAt(n.id, wrap);
		watchPosition(n.id, wrap);
	});
	return ready;
}

/** Waits, on screen, for the file to come down; then loads the PDF into the same place. */
function waitForFile(n, fileId, wrap, onText) {
	wrap.querySelectorAll(".pdf-skeleton").forEach((s) => s.remove());
	wrap.removeAttribute("aria-busy");
	const status = wrap.querySelector(".pdf-pages__status");
	status.dataset.say = "Syncing the PDF… it will show here in a moment.";
	return new Promise((resolve) => {
		const listen = () =>
			att.whenHere(fileId, wrap, (url) => {
				// Not here yet (the sync gave up for now): keep waiting while the card is on screen.
				if (!url) return listen();
				resolve(fillPages(n, wrap, onText));
			});
		listen();
	});
}

// Where the reader left off in each PDF: the page at the top, and how far down
// it. Kept on this device (settings, by note ID; the newest KEEP_POSITIONS).
const POSITIONS = "pdfPositions";
const KEEP_POSITIONS = 100;
let saveTimer = 0;
let watching = null;

async function savedPositions() {
	try {
		return (await db.getSetting(POSITIONS, {})) || {};
	} catch (_) {
		return {};
	}
}

/** The page at the top of the reader, and how far down that page the top is. */
function topPosition(wrap) {
	const top = readerDoc.getBoundingClientRect().top + 40;
	const sheets = [...wrap.querySelectorAll(".pdf-page")];
	const at = sheets.findIndex((s) => s.getBoundingClientRect().bottom > top);
	if (at < 0) return null;
	const r = sheets[at].getBoundingClientRect();
	return { page: at + 1, offset: Math.min(1, Math.max(0, (top - r.top) / r.height)) };
}

/** Scrolling in this PDF saves its place (after a short pause), while it's on show. */
function watchPosition(id, wrap) {
	if (watching) readerDoc.removeEventListener("scroll", watching);
	watching = () => {
		clearTimeout(saveTimer);
		saveTimer = setTimeout(async () => {
			const pos = wrap.isConnected ? topPosition(wrap) : null;
			if (!pos) return;
			const all = await savedPositions();
			const next = { ...all, [id]: { ...pos, at: Date.now() } };
			const kept = Object.fromEntries(Object.entries(next).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP_POSITIONS));
			await db.setSetting(POSITIONS, kept).catch(() => {});
		}, 400);
	};
	readerDoc.addEventListener("scroll", watching, { passive: true });
}

/** Scrolls the reader to the place saved for this PDF, if there is one. */
async function resumeAt(id, wrap) {
	const pos = (await savedPositions())[id];
	const sheet = pos && wrap.querySelectorAll(".pdf-page")[pos.page - 1];
	if (!sheet || !wrap.isConnected) return;
	const r = sheet.getBoundingClientRect();
	readerDoc.scrollTop += r.top - readerDoc.getBoundingClientRect().top + pos.offset * r.height - 40;
}

async function openDoc(n) {
	const source = await pdfSource(n);
	if (!source) {
		const file = pdfFile(n);
		if (file) throw new PdfComing(file.id);
		throw new Error("no pdf");
	}
	const lib = await loadPdfjs();
	return lib.getDocument(source).promise;
}

/** Takes the marks off the pages' words (highlights, comments, bookmarks), to be marked again. */
function clearMarks(wrap) {
	wrap.querySelectorAll("mark[data-hl], .comment-mark").forEach((m) => m.replaceWith(...m.childNodes));
	wrap.querySelectorAll(".bookmark-pin").forEach((b) => b.remove());
	wrap.normalize();
}

async function load(docReady, wrap, status) {
	const lib = await loadPdfjs();
	const doc = await docReady;
	status.dataset.say = `${doc.numPages} page${doc.numPages === 1 ? "" : "s"}`;
	const pages = [];
	// A page is drawn as it comes near: watched from the moment it's made, so
	// the first pages show while the rest are still being laid out.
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
		// The page itself: its picture, its words over it, and its pins. It
		// shimmers until its picture is drawn.
		const surface = document.createElement("div");
		surface.className = "pdf-page__surface pdf-page__surface--loading";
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
		// The real page takes the place of a stand-in, while there are any left.
		const stand = wrap.querySelector(".pdf-skeleton");
		if (stand) stand.replaceWith(sheet);
		else wrap.append(sheet);
		const p = { page, sheet, surface, canvas, width: vp.width, aspect: vp.width / vp.height, drawn: 0 };
		fit(p);
		pages.push(p);
		seen.observe(sheet);
		await new lib.TextLayer({ textContentSource: page.streamTextContent(), container: words, viewport: vp }).render().catch(() => {});
	}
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
	p.surface.classList.remove("pdf-page__surface--loading");
}


/** The card's open PDF (pdf.js's document), the one on show if it's this card's. */
export function pdfDoc(n) {
	return open && open.id === n.id ? open.doc : openDoc(n);
}
