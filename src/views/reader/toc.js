// Contents: the card's headings.
import { session } from "../../models/reader-session.js";
import { $$ } from "../dom.js";
import { closeBookmarks } from "./bookmarks.js";
import { readerBody, readerDoc, readerToc, readerTocBtn, readerTocList } from "./elements.js";
import { stagger } from "../../utils/motion.js";

let tocHeads = [];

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
	const line = readerDoc.getBoundingClientRect().top + 96;
	let current = 0;
	tocHeads.forEach((h, i) => {
		if (h.getBoundingClientRect().top <= line) current = i;
	});
	$$(".toc__item", readerTocList).forEach((b, i) => b.setAttribute("aria-current", String(i === current)));
}
