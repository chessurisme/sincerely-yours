// Contents: the card's headings.
import { session } from "../../models/reader-session.js";
import { $$ } from "../dom.js";
import { closeBookmarks } from "./bookmarks.js";
import { readerBody, readerDoc, readerToc, readerTocBtn, readerTocList } from "./elements.js";
import { stagger } from "../../utils/motion.js";

let tocHeads = [];
let tocButtons = [];
let currentIndex = -1;

export function buildToc() {
	tocHeads = session.mode === "read" && session.preview < 0 ? $$("h1, h2, h3, h4, h5, h6", readerBody) : [];
	// A PDF read as text with no headings to go by: its pages, then.
	if (tocHeads.length < 2 && session.mode === "read" && session.preview < 0) {
		const pages = $$(".pdf-text__page", readerBody);
		if (pages.length > 1) tocHeads = pages;
	}
	if (tocHeads.length < 2) tocHeads = [];
	readerTocBtn.hidden = !tocHeads.length;
	closeToc();
	const level = (h) => (/^H\d$/.test(h.tagName) ? Number(h.tagName[1]) : 1);
	const top = Math.min(...tocHeads.map(level));
	readerTocList.replaceChildren(
		...tocHeads.map((h, i) => {
			h.id = `section-${i + 1}`;
			const li = document.createElement("li");
			li.style.setProperty("--level", String(level(h) - top));
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "toc__item";
			btn.dataset.target = h.id;
			btn.textContent = h.classList.contains("pdf-text__page") ? h.getAttribute("aria-label") : h.textContent.trim();
			li.append(btn);
			return li;
		}),
	);
	tocButtons = $$(".toc__item", readerTocList);
	currentIndex = -1;
}

export function openToc() {
	closeBookmarks();
	readerToc.hidden = false;
	readerTocBtn.setAttribute("aria-expanded", "true");
	stagger(readerTocList); // the sections arrive one after the next
	markTocSection();
	const current = readerTocList.querySelector('[aria-current="true"]') || readerTocList.querySelector("button");
	if (current) {
		current.scrollIntoView({ block: "nearest" });
		current.focus({ preventScroll: true });
	}
}

export function closeToc({ refocus = false } = {}) {
	if (readerToc.hidden) return;
	readerToc.hidden = true;
	readerTocBtn.setAttribute("aria-expanded", "false");
	if (refocus) readerTocBtn.focus({ preventScroll: true });
}

/** The heading the reader is under now. */
export function markTocSection() {
	if (readerToc.hidden || !tocHeads.length) return;
	const line = readerDoc.getBoundingClientRect().top + 96;
	// Measuring a heading in each off-screen OCR page forces every page to
	// lay out. Search the page boxes first, then only this page's headings.
	const block = (h) => h.closest(".pdf-text__page") || h;
	const tops = new Map();
	const top = (h) => {
		const el = block(h);
		if (!tops.has(el)) tops.set(el, el.getBoundingClientRect().top);
		return tops.get(el);
	};
	let lo = 0;
	let hi = tocHeads.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (top(tocHeads[mid]) <= line) lo = mid + 1;
		else hi = mid;
	}
	let current = Math.max(0, lo - 1);
	const page = tocHeads[current].closest(".pdf-text__page");
	while (page && current > 0 && block(tocHeads[current]) === page && tocHeads[current].getBoundingClientRect().top > line) current--;
	if (current === currentIndex) return;
	tocButtons[currentIndex]?.setAttribute("aria-current", "false");
	tocButtons[current]?.setAttribute("aria-current", "true");
	currentIndex = current;
}
