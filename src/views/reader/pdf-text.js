// A PDF read as plain text: the reader's "Read as plain text" button swaps
// its pages for their words, set as an article's paragraphs, page by page.
// The words come from the PDF itself (pdf.js); a page that has none (a scan,
// a photo of a page) is read by OCR: Tesseract.js (Apache-2.0), which runs
// on the device and loads only the first time a page needs it; the page's
// picture never leaves the device. What's read
// is kept while the app is open, so going back and forth is instant.
import { pdfDoc } from "./pdf.js";

// A page with fewer letters than this is taken for a picture of a page, and read by OCR.
const MIN_LETTERS = 20;
// How wide a page is drawn for OCR: big enough for small print.
const OCR_WIDTH = 2000;

// The text of the PDFs read so far, by card: [{ page, paragraphs, ocr }].
const kept = new Map();

/** Lines from pdf.js's text items, then paragraphs where the gap between lines is wide or the size changes. */
function paragraphsOf(items) {
	const lines = [];
	let line = null;
	for (const it of items) {
		if (typeof it.str !== "string") continue;
		const y = it.transform ? it.transform[5] : 0;
		const h = Math.abs(it.height || (it.transform ? it.transform[3] : 0)) || 10;
		if (!line) line = { text: "", y, h };
		line.text += it.str;
		line.h = Math.max(line.h, h);
		if (it.hasEOL) {
			lines.push(line);
			line = null;
		}
	}
	if (line) lines.push(line);
	const out = [];
	let para = [];
	let prev = null;
	const flush = () => {
		const text = para.reduce((t, l) => (!t ? l : /[A-Za-z]-$/.test(t) ? t.slice(0, -1) + l : `${t} ${l}`), "").replace(/\s+/g, " ").trim();
		if (text) out.push(text);
		para = [];
	};
	for (const l of lines) {
		const text = l.text.trim();
		if (!text) {
			flush();
			prev = null;
			continue;
		}
		// A new paragraph after a wide gap, or where the type changes size (a heading and its text).
		if (prev && (Math.abs(prev.y - l.y) > Math.max(prev.h, l.h) * 1.7 || Math.abs(prev.h - l.h) > Math.max(prev.h, l.h) * 0.2)) flush();
		para.push(text);
		prev = l;
	}
	flush();
	return out;
}

/** OCR's text as paragraphs: blank lines part them, single line breaks are only wrapping. */
function ocrParagraphs(text) {
	return text
		.split(/\n\s*\n/)
		.map((p) => p.replace(/([A-Za-z])-\n/g, "$1").replace(/\s+/g, " ").trim())
		.filter(Boolean);
}

// Whether this browser runs WebAssembly SIMD (the faster OCR engine): a tiny module that uses it, checked.
const SIMD_TEST = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

/**
 * An OCR worker reading English. Its script and engine come with the app (not
 * from a CDN), so they load from the app's own server; only the English
 * language data is fetched from Tesseract's CDN, once, and kept on the device.
 */
async function ocrWorker(onProgress) {
	const simd = (() => {
		try {
			return WebAssembly.validate(SIMD_TEST);
		} catch (_) {
			return false;
		}
	})();
	const [{ createWorker }, worker, core] = await Promise.all([
		import("tesseract.js"),
		import("tesseract.js/dist/worker.min.js?url"),
		simd ? import("tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url") : import("tesseract.js-core/tesseract-core-lstm.wasm.js?url"),
	]);
	const abs = (u) => new URL(u, location.href).href;
	return createWorker("eng", 1, {
		workerPath: abs(worker.default),
		corePath: abs(core.default),
		logger: (m) => {
			if (m.status === "recognizing text") onProgress(m.progress);
		},
	});
}

/** A page drawn on a canvas, wide enough for OCR to read. */
async function pageCanvas(page) {
	const base = page.getViewport({ scale: 1 });
	const vp = page.getViewport({ scale: Math.min(4, OCR_WIDTH / base.width) });
	const canvas = document.createElement("canvas");
	canvas.width = Math.floor(vp.width);
	canvas.height = Math.floor(vp.height);
	const ctx = canvas.getContext("2d");
	ctx.fillStyle = "#fff";
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
	return canvas;
}

/**
 * Reads the card's PDF page by page. `onPage({ page, paragraphs, ocr })` runs
 * as each is ready; `onStatus(text)` says what's happening. Resolves with
 * every page, or throws when the PDF can't be opened.
 */
export async function readPdfText(n, { onPage, onStatus, isCancelled = () => false }) {
	const done = kept.get(n.id);
	if (done) {
		done.forEach(onPage);
		return done;
	}
	onStatus("Opening the PDF…");
	const doc = await pdfDoc(n);
	const out = [];
	let worker = null;
	try {
		for (let i = 1; i <= doc.numPages; i++) {
			if (isCancelled()) return out;
			onStatus(`Reading page ${i} of ${doc.numPages}…`);
			const page = await doc.getPage(i);
			const content = await page.getTextContent();
			let paragraphs = paragraphsOf(content.items);
			let ocr = false;
			if (paragraphs.join("").replace(/[^\p{L}\p{N}]/gu, "").length < MIN_LETTERS) {
				const say = (pct) => onStatus(`Scanning page ${i} of ${doc.numPages} for words${pct ? ` · ${Math.round(pct * 100)}%` : "…"}`);
				say(0);
				try {
					if (!worker) worker = await ocrWorker((pct) => say(pct));
					const { data } = await worker.recognize(await pageCanvas(page));
					const read = ocrParagraphs(data.text || "");
					if (read.length) {
						paragraphs = read;
						ocr = true;
					}
				} catch (_) {
					// No OCR (offline the first time, an old browser): the page keeps what it had.
				}
			}
			const p = { page: i, paragraphs, ocr };
			out.push(p);
			if (!isCancelled()) onPage(p);
		}
	} finally {
		if (worker) worker.terminate().catch(() => {});
	}
	kept.set(n.id, out);
	// Only the last few PDFs are kept.
	if (kept.size > 4) kept.delete(kept.keys().next().value);
	return out;
}

/** The plain-text view: a status line, then each page's paragraphs under its number. */
export function pdfTextEl(n) {
	const wrap = document.createElement("div");
	wrap.className = "pdf-text";
	wrap.setAttribute("aria-busy", "true");
	const status = document.createElement("p");
	status.className = "pdf-pages__status";
	wrap.append(status);
	// Lines shimmer where the text will be, until the first page is in.
	const skeleton = document.createElement("div");
	skeleton.className = "pdf-text__skeleton";
	skeleton.setAttribute("aria-hidden", "true");
	for (const w of [96, 90, 94, 72, 0, 92, 88, 95, 60]) {
		const line = document.createElement("span");
		line.className = w ? "pdf-skeleton__line" : "pdf-skeleton__gap";
		if (w) line.style.width = `${w}%`;
		skeleton.append(line);
	}
	wrap.append(skeleton);
	let found = 0;
	// The view is put on the page right away; once it's taken off (back to the pages, another card), reading stops.
	let live = false;
	requestAnimationFrame(() => (live = true));
	readPdfText(n, {
		isCancelled: () => live && !wrap.isConnected,
		onStatus: (text) => (status.dataset.say = text),
		onPage: (p) => {
			skeleton.remove();
			const section = document.createElement("section");
			section.className = "pdf-text__page";
			section.setAttribute("aria-label", `Page ${p.page}`);
			const head = document.createElement("h2");
			head.className = "pdf-text__num";
			head.textContent = `Page ${p.page}`;
			if (p.ocr) {
				const tag = document.createElement("span");
				tag.className = "pdf-text__ocr";
				tag.textContent = "Scanned";
				tag.title = "These words were read from a picture of the page (OCR), so some may be wrong.";
				head.append(tag);
			}
			section.append(head);
			if (p.paragraphs.length) found++;
			for (const text of p.paragraphs) section.append(Object.assign(document.createElement("p"), { textContent: text }));
			if (!p.paragraphs.length) section.append(Object.assign(document.createElement("p"), { className: "pdf-text__none", textContent: "No words could be found on this page." }));
			wrap.append(section);
		},
	})
		.then((all) => {
			status.dataset.say = `${all.length} page${all.length === 1 ? "" : "s"} · plain text`;
			if (all.length && !found) status.dataset.say = "No words could be found in this PDF.";
		})
		.catch(() => {
			skeleton.remove();
			status.dataset.say = "This PDF can't be read here.";
			status.classList.add("pdf-pages__status--error");
		})
		.finally(() => wrap.removeAttribute("aria-busy"));
	return wrap;
}
