// A peek at a PDF's real page, from the text view: tapping a page's number
// at the side (views/reader/pdf-text.js) shows that page as it looks in the
// PDF, drawn by pdf.js, in a small window over the reader. Arrows (or ← →)
// step to the pages before and after; ×, Escape or a tap outside closes it.
import { report } from "../../models/problems.js";
import { chevronLeftIcon, chevronRightIcon, xIcon } from "../icons/lucide.js";
import { pdfDoc } from "./pdf.js";

let box = null; // the window, made the first time it's needed
let shown = null; // { n, page, total, doc, back } while it's open
let drawing = 0; // which draw is the newest, so an older one doesn't land last
let kept = null; // { id, doc }: the last card's PDF, so stepping or peeking again doesn't open it again

function button(cls, label, icon) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = `page-peek__btn ${cls}`;
	b.setAttribute("aria-label", label);
	b.title = label;
	b.innerHTML = icon;
	return b;
}

function build() {
	box = document.createElement("div");
	box.className = "page-peek";
	box.hidden = true;
	box.innerHTML = `<div class="page-peek__card" role="dialog" aria-modal="true" aria-labelledby="page-peek-title">
		<div class="page-peek__bar"><p class="page-peek__title" id="page-peek-title"></p></div>
		<div class="page-peek__stage"><canvas class="page-peek__canvas"></canvas><p class="page-peek__status"></p></div>
	</div>`;
	const bar = box.querySelector(".page-peek__bar");
	const prev = button("page-peek__prev", "Page before", chevronLeftIcon);
	const next = button("page-peek__next", "Page after", chevronRightIcon);
	const close = button("page-peek__close", "Close", xIcon);
	bar.prepend(prev);
	bar.append(next, close);
	prev.addEventListener("click", () => step(-1));
	next.addEventListener("click", () => step(1));
	close.addEventListener("click", closePagePeek);
	// Stepping to the first or last page turns its arrow off: the focus stays in the window.
	for (const b of [prev, next]) b.addEventListener("click", () => b.disabled && close.focus({ preventScroll: true }));
	// A tap on the dark around the window closes it.
	box.addEventListener("click", (e) => {
		if (e.target === box) closePagePeek();
	});
	document.body.append(box);
}

function step(by) {
	if (!shown) return;
	const page = Math.min(shown.total || shown.page, Math.max(1, shown.page + by));
	if (page !== shown.page) show(page);
}

async function show(page) {
	shown.page = page;
	const turn = ++drawing;
	const canvas = box.querySelector(".page-peek__canvas");
	const status = box.querySelector(".page-peek__status");
	const title = box.querySelector(".page-peek__title");
	title.textContent = shown.total ? `Page ${page} of ${shown.total}` : `Page ${page}`;
	box.querySelector(".page-peek__prev").disabled = page <= 1;
	box.querySelector(".page-peek__next").disabled = !!shown.total && page >= shown.total;
	status.textContent = "Opening the page…";
	status.hidden = false;
	canvas.classList.add("is-loading");
	try {
		const doc = await shown.doc;
		if (turn !== drawing) return;
		shown.total = doc.numPages;
		title.textContent = `Page ${page} of ${doc.numPages}`;
		box.querySelector(".page-peek__next").disabled = page >= doc.numPages;
		const pdfPage = await doc.getPage(page);
		if (turn !== drawing) return;
		// As big as fits the window, drawn sharp for the screen.
		const one = pdfPage.getViewport({ scale: 1 });
		const stage = box.querySelector(".page-peek__stage");
		const pad = 32; // the stage's padding, both sides
		const room = Math.max(0.1, Math.min((stage.clientWidth - pad) / one.width, (stage.clientHeight - pad) / one.height)) || 1;
		const ratio = Math.min(window.devicePixelRatio || 1, 2);
		const vp = pdfPage.getViewport({ scale: room * ratio });
		// Drawn off to the side first, so the page on show doesn't blank while the next one draws.
		const off = document.createElement("canvas");
		off.width = Math.floor(vp.width);
		off.height = Math.floor(vp.height);
		await pdfPage.render({ canvas: off, canvasContext: off.getContext("2d"), viewport: vp }).promise;
		if (turn !== drawing) return;
		canvas.width = off.width;
		canvas.height = off.height;
		canvas.style.width = `${Math.floor(one.width * room)}px`;
		canvas.style.height = `${Math.floor(one.height * room)}px`;
		canvas.getContext("2d").drawImage(off, 0, 0);
		canvas.classList.remove("is-loading");
		status.hidden = true;
	} catch (e) {
		report("A PDF page could not be shown", e, { level: "warn", part: "PDF" });
		if (turn !== drawing) return;
		status.textContent = "This page can't be shown here.";
	}
}

/** Shows page `page` of the card's PDF in the peek window. `total`, if known, is how many pages it has. */
export function openPagePeek(n, page, total = 0) {
	if (!box) build();
	const back = document.activeElement;
	if (!kept || kept.id !== n.id) {
		kept = { id: n.id, doc: pdfDoc(n) };
		// One that failed is asked for again next time.
		kept.doc.catch(() => kept && kept.id === n.id && (kept = null));
	}
	shown = { n, page, total, doc: kept.doc, back };
	box.hidden = false;
	document.addEventListener("keydown", onKey, true);
	window.addEventListener("resize", onResize);
	box.querySelector(".page-peek__close").focus({ preventScroll: true });
	show(page);
}

export function closePagePeek() {
	if (!box || box.hidden) return;
	box.hidden = true;
	drawing++;
	document.removeEventListener("keydown", onKey, true);
	window.removeEventListener("resize", onResize);
	const back = shown && shown.back;
	shown = null;
	kept = null;
	if (back && back.isConnected) back.focus({ preventScroll: true });
}

// While it's open, the keys are the peek's: Escape closes it (not the reader
// under it), ← and → step through the pages.
function onKey(e) {
	const keys = { Escape: 0, ArrowLeft: -1, ArrowRight: 1 };
	if (!(e.key in keys) || e.altKey || e.ctrlKey || e.metaKey) return;
	e.preventDefault();
	e.stopPropagation();
	if (keys[e.key]) step(keys[e.key]);
	else closePagePeek();
}

let resizeTimer = 0;
function onResize() {
	clearTimeout(resizeTimer);
	resizeTimer = setTimeout(() => shown && show(shown.page), 150);
}
