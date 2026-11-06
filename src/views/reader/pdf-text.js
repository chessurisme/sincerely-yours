// A PDF read as text: the reader's "Read as plain text" button swaps its
// pages for their words, as Markdown, page by page. Marker (Datalab's hosted
// github.com/datalab-to/marker, through api/marker.js) reads the PDF, scanned
// pages too (OCR), and writes it as Markdown: headings, lists and tables
// kept. That takes a while, so what it writes is kept on the device (Cache
// Storage, by the PDF's file or link): the next time, it shows at once, even
// offline. A PDF too big to send at once (over 4 MB) is cut into parts on
// the device (services/pdf-split.js), read a couple at a time, and put back
// together in page order; each part is kept as it's done, so a read that
// stops halfway doesn't pay for those pages again. Once read, the Markdown
// is kept in the note too (`pdfText`), so it goes to Drive with the note and
// shows on the other devices without asking Marker again; a card that has it
// opens as text. When Marker can't be asked (not set up, offline), the PDF's
// own words are shown instead (pdf.js), which has no OCR.
import { pdfFile } from "../../models/note.js";
import * as att from "../../models/attachments.js";
import { state } from "../../models/state.js";
import { countMarkerPages } from "../../services/marker-usage.js";
import { splitPdf } from "../../services/pdf-split.js";
import { markdownToCardHTML } from "../../utils/markdown.js";
import { joinBrokenPages } from "../../utils/page-joins.js";
import { addCodeCopy } from "../code-copy.js";
import { openPagePeek } from "./page-peek.js";
import { pdfDoc } from "./pdf.js";
import { PdfComing, waitForPdfFile } from "./pdf-wait.js";

// What api/marker.js takes (Vercel's own limit is 4.5 MB).
const MAX_BYTES = 4 * 1024 * 1024;
// A big PDF's parts: at most this many pages each (shorter parts come back sooner), this many read at once.
const PART_PAGES = 40;
const AT_ONCE = 2;
const POLL_MS = 2500;
const GIVE_UP_MS = 5 * 60 * 1000;
// Bump when what's kept changes shape, so old entries are ignored.
const CACHE = "pdf-markdown-v1";

// Reads in progress, by PDF, so a second press (or the same PDF on another card) waits for the first.
const running = new Map();
// A big PDF's parts being read, by PDF and pages: a read started again (after
// another part failed) waits for these instead of paying for them twice.
const partsRunning = new Map();

/** What a PDF is known by: its file kept in the note, or else its link. */
function pdfKey(n) {
	const file = pdfFile(n);
	if (file) return `file:${file.id}`;
	const a = n.article;
	const url = a && ((a.media && a.media.src) || a.url);
	return /^https?:\/\//.test(url || "") ? `url:${url}` : null;
}

const cacheRequest = (key) => new Request(`/__pdf-markdown/${encodeURIComponent(key)}`);

async function cached(key) {
	try {
		const hit = await (await caches.open(CACHE)).match(cacheRequest(key));
		return hit ? await hit.json() : null;
	} catch (_) {
		return null; // no Cache Storage here (a private window): read it again
	}
}

async function keep(key, value) {
	try {
		await (await caches.open(CACHE)).put(cacheRequest(key), new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } }));
	} catch (_) {
		/* not kept; it's read again next time */
	}
}

/** The PDF's bytes: the file kept in the note, or fetched from its link. */
async function pdfBlob(n) {
	const file = pdfFile(n);
	const blob = file && (await att.blobFor(file.id));
	if (blob) return blob;
	const key = pdfKey(n);
	if (!key || !key.startsWith("url:")) return null;
	const res = await fetch(key.slice(4));
	return res.ok ? res.blob() : null;
}

class MarkerError extends Error {}

const WHY = {
	not_configured: "Reading PDFs as Markdown isn't set up on this server yet.",
	too_big: "A page of this PDF is too big to send to Marker, even made smaller.",
	offline: "You're offline, and this PDF hasn't been read as Markdown before.",
	slow_down: "Marker is busy. Try again in a minute.",
	timeout: "Marker took too long with this PDF.",
};

/**
 * Marker's Markdown split into pages. With paginate on, each page's Markdown
 * is headed by a line like "{0}------------------------------------------------".
 */
export function splitPages(md) {
	const parts = md.split(/\n*\{(\d+)\}-{20,}\n*/);
	if (parts.length === 1) return [{ page: 1, markdown: md.trim() }];
	const pages = [];
	if (parts[0].trim()) pages.push({ page: 1, markdown: parts[0].trim() });
	for (let i = 1; i < parts.length; i += 2) {
		const page = pages.length ? pages.length + 1 : Number(parts[i]) + 1;
		pages.push({ page, markdown: (parts[i + 1] || "").trim() });
	}
	return pages;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Sends one PDF (or part of one) to Marker and waits for { markdown, pages }.
 * `say(text)` tells how it's going. Throws a MarkerError saying why it couldn't.
 */
async function sendToMarker(blob, say) {
	let sent;
	for (;;) {
		let res;
		try {
			res = await fetch("/api/marker", { method: "POST", headers: { "Content-Type": "application/pdf" }, body: blob });
		} catch (_) {
			throw new MarkerError("offline");
		}
		sent = await res.json().catch(() => ({}));
		// Many parts at once can go past the server's few a minute: wait, then send again.
		if (res.status === 429) {
			say("Waiting for Marker…");
			await wait((sent.retryAfter || 30) * 1000);
			continue;
		}
		if (!res.ok || !sent.check) throw new MarkerError(sent.error || "failed");
		break;
	}
	const started = Date.now();
	for (;;) {
		const secs = Math.round((Date.now() - started) / 1000);
		say(secs >= 5 ? `${secs}s` : "");
		await wait(POLL_MS);
		if (Date.now() - started > GIVE_UP_MS) throw new MarkerError("timeout");
		let r;
		try {
			r = await fetch(`/api/marker?check=${encodeURIComponent(sent.check)}`);
		} catch (_) {
			continue; // a dropped connection: ask again
		}
		const out = await r.json().catch(() => ({}));
		if (r.status === 429) {
			await wait((out.retryAfter || 10) * 1000);
			continue;
		}
		if (!r.ok) throw new MarkerError(out.error || "failed");
		if (out.done) return out;
	}
}

/**
 * Has Marker read the whole PDF: at once when it's small enough, else in
 * parts. Resolves to its pages [{ page, markdown }], numbered as in the PDF.
 */
async function askMarker(n, key, onStatus) {
	if (state.offline) throw new MarkerError("offline");
	const blob = await pdfBlob(n);
	if (!blob) throw new MarkerError("offline");
	if (blob.size <= MAX_BYTES) {
		onStatus("Sending the PDF to Marker…");
		const out = await sendToMarker(blob, (t) => onStatus(t === "Waiting for Marker…" ? t : `Marker is reading the PDF${t ? ` · ${t}` : "…"}`));
		const pages = splitPages(out.markdown);
		// Counted for the Usage page by what Datalab billed: its page count.
		countMarkerPages(out.pages || pages.length || 1).catch(() => {});
		return pages;
	}
	let parts;
	try {
		parts = await splitPdf(blob, { maxBytes: MAX_BYTES, maxPages: PART_PAGES, pdfjsDoc: await pdfDoc(n), onStatus });
	} catch (_) {
		throw new MarkerError("too_big");
	}
	const total = parts[parts.length - 1].to;
	const results = new Array(parts.length);
	const progress = new Array(parts.length).fill("");
	let done = 0;
	const report = () => {
		const reading = progress.map((t, i) => (t ? `pages ${parts[i].from}–${parts[i].to}` : "")).filter(Boolean);
		onStatus(`${total} pages in ${parts.length} parts · ${done} done${reading.length ? ` · reading ${reading.join(", ")}` : "…"}`);
	};
	report();
	// One part, read by Marker; kept as soon as it's done.
	const sendPart = async (part, partKey, say) => {
		const out = await sendToMarker(part.blob, say);
		// Marker numbers a part's pages from its own first page: back to the PDF's numbers.
		const pages = splitPages(out.markdown).map((p) => ({ page: part.from + p.page - 1, markdown: p.markdown }));
		countMarkerPages(out.pages || part.to - part.from + 1, 0).catch(() => {});
		if (partKey) await keep(partKey, { pages });
		return pages;
	};
	// Each part is read on its own, a few at a time.
	const readPart = async (i) => {
		const part = parts[i];
		const partKey = key && `${key}#${part.from}-${part.to}`;
		const hit = partKey && (await cached(partKey));
		if (hit && Array.isArray(hit.pages)) {
			results[i] = hit.pages;
		} else {
			progress[i] = "…";
			report();
			const say = (t) => {
				progress[i] = t || "…";
				report();
			};
			let run = partKey && partsRunning.get(partKey);
			if (!run) {
				run = sendPart(part, partKey, say);
				if (partKey) {
					partsRunning.set(partKey, run);
					run.finally(() => partsRunning.delete(partKey)).catch(() => {});
				}
			}
			results[i] = await run;
		}
		progress[i] = "";
		done++;
		report();
	};
	// Once a part fails, no new part is started: the read stops, and what's done is kept.
	let next = 0;
	let failed = false;
	const worker = async () => {
		while (next < parts.length && !failed) {
			try {
				await readPart(next++);
			} catch (e) {
				failed = true;
				throw e;
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, parts.length) }, worker));
	countMarkerPages(0, 1).catch(() => {});
	return results.flat();
}

/** The PDF's own words (pdf.js), page by page, as Markdown paragraphs: no OCR. */
async function ownWords(n) {
	const doc = await pdfDoc(n);
	const pages = [];
	for (let i = 1; i <= doc.numPages; i++) {
		const content = await (await doc.getPage(i)).getTextContent();
		const escape = (t) => t.replace(/([\\`*_[\]#<>|])/g, "\\$1");
		pages.push({ page: i, markdown: paragraphsOf(content.items).map(escape).join("\n\n") });
	}
	return pages;
}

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

// Keeps Marker's reading in the note (set by controllers/reader/plain-text.js).
let keepInNote = () => {};
export function onPdfRead(fn) {
	keepInNote = fn;
}

/** The Markdown kept in the note, if Marker has read its PDF: [{ page, markdown }], or null. */
export function notePdfPages(n) {
	return n && n.pdfText && Array.isArray(n.pdfText.pages) && n.pdfText.pages.length ? n.pdfText.pages : null;
}

/** The whole PDF as one Markdown text, if Marker has read it (else ""). */
export function notePdfMarkdown(n) {
	const pages = notePdfPages(n);
	return pages ? joinBrokenPages(pages).map((p) => p.markdown).filter(Boolean).join("\n\n").trim() : "";
}

/**
 * The PDF as Markdown: { pages: [{ page, markdown }], from: "marker" | "kept"
 * | "pdf", why? }. Marker's reading is kept in the note and on the device; it
 * runs on even if the view is closed meanwhile, so the next look is instant.
 */
export async function readPdfMarkdown(n, onStatus) {
	const own = notePdfPages(n);
	if (own) return { pages: own, from: "kept" };
	const key = pdfKey(n);
	const hit = key && (await cached(key));
	if (hit && Array.isArray(hit.pages)) {
		keepInNote(n.id, hit.pages);
		return { pages: hit.pages, from: "kept" };
	}
	let job = key && running.get(key);
	if (!job) {
		job = askMarker(n, key, (s) => job.status(s)).then(async (pages) => {
			if (key) await keep(key, { pages, at: new Date().toISOString() });
			keepInNote(n.id, pages);
			return pages;
		});
		job.listeners = new Set();
		job.status = (s) => job.listeners.forEach((f) => f(s));
		job.finally(() => key && running.delete(key)).catch(() => {});
		if (key) running.set(key, job);
	}
	job.listeners.add(onStatus);
	try {
		return { pages: await job, from: "marker" };
	} catch (e) {
		const why = WHY[e instanceof MarkerError ? e.message : ""] || "Marker couldn't read this PDF.";
		onStatus("Reading the PDF's own words…");
		return { pages: await ownWords(n), from: "pdf", why };
	} finally {
		job.listeners.delete(onStatus);
	}
}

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
			skeleton.remove();
			if (e instanceof PdfComing) return waitForPdfFile(e.fileId, wrap, status, () => fillText(n, wrap, onText));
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

/** A pause, so what's waiting (a tap, a scroll, a frame) goes first. */
const breather = () => (globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise((r) => setTimeout(r, 0)));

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
