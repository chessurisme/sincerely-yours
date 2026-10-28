// A PDF in the reader, laid out like an article: its pages one under another,
// each a sheet as wide as the column, drawn by pdf.js (Mozilla, Apache-2.0)
// as they scroll near. The card's summary, tags and details follow below, as
// on any card. pdf.js loads only when a PDF is opened.
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import * as att from "../../models/attachments.js";
import { pdfFile } from "../../models/note.js";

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

/** The pages of the card's PDF, drawn as they come into view. */
export function pdfPagesEl(n) {
	const wrap = document.createElement("div");
	wrap.className = "pdf-pages";
	const status = document.createElement("p");
	status.className = "pdf-pages__status";
	status.textContent = "Opening the PDF…";
	wrap.append(status);
	open(n, wrap, status).catch(() => {
		status.textContent = "This PDF can't be shown here. Download it, or open it full screen.";
		status.classList.add("pdf-pages__status--error");
	});
	return wrap;
}

async function open(n, wrap, status) {
	const source = await pdfSource(n);
	if (!source) throw new Error("no pdf");
	const lib = await loadPdfjs();
	const doc = await lib.getDocument(source).promise;
	if (!wrap.isConnected) {
		// Closed (or another card opened) while it loaded.
		doc.destroy();
		return;
	}
	status.textContent = `${doc.numPages} page${doc.numPages === 1 ? "" : "s"}`;
	const pages = [];
	for (let i = 1; i <= doc.numPages; i++) {
		const page = await doc.getPage(i);
		const vp = page.getViewport({ scale: 1 });
		const sheet = document.createElement("figure");
		sheet.className = "pdf-page";
		sheet.style.setProperty("--ratio", `${vp.width} / ${vp.height}`);
		sheet.setAttribute("aria-label", `Page ${i} of ${doc.numPages}`);
		// The page sits in a box that scrolls sideways, as a wide table or code does.
		const scroller = document.createElement("div");
		scroller.className = "pdf-page__scroll";
		scroller.tabIndex = 0;
		const canvas = document.createElement("canvas");
		canvas.className = "pdf-page__canvas";
		scroller.append(canvas);
		const num = Object.assign(document.createElement("figcaption"), { className: "pdf-page__num", textContent: `${i} / ${doc.numPages}` });
		sheet.append(scroller, num);
		wrap.append(sheet);
		pages.push({ page, sheet, canvas, aspect: vp.width / vp.height, drawn: 0 });
	}
	// A page is drawn as it comes near. It fills the column; one much wider
	// than tall (a slide, a spreadsheet) is drawn bigger, so it stays readable,
	// and scrolls sideways.
	const draw = async (p) => {
		const column = p.sheet.clientWidth;
		const width = Math.round(column * Math.max(1, p.aspect / WIDE_PAGE));
		if (!column || p.drawn === width) return;
		p.drawn = width;
		p.canvas.style.width = `${width}px`;
		const ratio = Math.min(window.devicePixelRatio || 1, 2);
		const vp = p.page.getViewport({ scale: (width / p.page.getViewport({ scale: 1 }).width) * ratio });
		p.canvas.width = Math.floor(vp.width);
		p.canvas.height = Math.floor(vp.height);
		await p.page.render({ canvas: p.canvas, canvasContext: p.canvas.getContext("2d"), viewport: vp }).promise.catch(() => {});
	};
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
	// The column changes width (the window, the notes pane): pages already drawn are drawn again to fit.
	let lastWidth = wrap.clientWidth;
	new ResizeObserver(() => {
		if (wrap.clientWidth === lastWidth) return;
		lastWidth = wrap.clientWidth;
		pages.filter((p) => p.drawn).forEach(draw);
	}).observe(wrap);
}
