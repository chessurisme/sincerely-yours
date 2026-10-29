// Cutting a big PDF into parts small enough to send (api/marker.js takes
// 4 MB), on the device, with pdf-lib (MIT). Each part is a run of pages,
// kept as they are. A part that's still too big is halved, down to a single
// page; a single page too big by itself (a huge scan or photo) is redrawn as
// a JPEG picture of the page, which Marker reads just the same (OCR).
// pdf-lib loads only when a PDF needs cutting.

// A PDF's pages are first guessed at this share of the limit, then measured.
const AIM = 0.8;
// Wide enough for Marker to read small print on a redrawn page.
const REDRAW_WIDTH = 1700;

/**
 * The PDF in parts: [{ from, to, blob }] (page numbers from 1), each at most
 * `maxBytes` and `maxPages`. `pdfjsDoc` (pdf.js's open document) redraws a
 * page too big alone. Throws when the PDF can't be read (a locked one).
 */
export async function splitPdf(blob, { maxBytes, maxPages, pdfjsDoc, onStatus = () => {} }) {
	const { PDFDocument } = await import("pdf-lib");
	const src = await PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false });
	const total = src.getPageCount();
	const parts = [];
	// How many pages to try next, from how big the pages have been so far.
	let guess = Math.max(1, Math.min(maxPages, Math.floor((total * maxBytes * AIM) / blob.size)));
	let start = 0;
	while (start < total) {
		onStatus(`Cutting the PDF into parts · page ${start + 1} of ${total}`);
		let count = Math.min(guess, total - start);
		let part = null;
		for (;;) {
			const bytes = await pagesPdf(PDFDocument, src, start, count);
			if (bytes.length <= maxBytes) {
				part = new Blob([bytes], { type: "application/pdf" });
				break;
			}
			if (count === 1) break;
			count = Math.max(1, Math.floor(count / 2));
		}
		if (!part) part = await redrawnPage(PDFDocument, pdfjsDoc, start + 1, maxBytes);
		parts.push({ from: start + 1, to: start + count, blob: part });
		// The next guess: as many pages as fit at this part's size per page.
		guess = Math.max(1, Math.min(maxPages, Math.floor((count * maxBytes * AIM) / part.size)));
		start += count;
	}
	return parts;
}

/** Pages [start, start + count) of `src` as a PDF of their own. */
async function pagesPdf(PDFDocument, src, start, count) {
	const out = await PDFDocument.create();
	const pages = await out.copyPages(src, Array.from({ length: count }, (_, i) => start + i));
	pages.forEach((p) => out.addPage(p));
	return out.save({ useObjectStreams: true });
}

/** One page drawn as a JPEG on a page of the same size: smaller each try until it fits. */
async function redrawnPage(PDFDocument, pdfjsDoc, number, maxBytes) {
	const page = await pdfjsDoc.getPage(number);
	const base = page.getViewport({ scale: 1 });
	for (const [width, quality] of [
		[REDRAW_WIDTH, 0.8],
		[REDRAW_WIDTH, 0.6],
		[1200, 0.6],
		[900, 0.5],
	]) {
		const vp = page.getViewport({ scale: width / base.width });
		const canvas = document.createElement("canvas");
		canvas.width = Math.floor(vp.width);
		canvas.height = Math.floor(vp.height);
		const ctx = canvas.getContext("2d");
		ctx.fillStyle = "#fff";
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
		const jpeg = await new Promise((r) => canvas.toBlob(r, "image/jpeg", quality));
		const out = await PDFDocument.create();
		const img = await out.embedJpg(await jpeg.arrayBuffer());
		out.addPage([base.width, base.height]).drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
		const bytes = await out.save();
		if (bytes.length <= maxBytes) return new Blob([bytes], { type: "application/pdf" });
	}
	throw new Error("page too big");
}
