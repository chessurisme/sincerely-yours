// Pure PDF text selectors and provider pagination parsing.
import { joinBrokenPages } from "../utils/page-joins.js";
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

export function notePdfPages(n) {
	return n && n.pdfText && Array.isArray(n.pdfText.pages) && n.pdfText.pages.length ? n.pdfText.pages : null;
}

/** The whole PDF as one Markdown text, if Marker has read it (else ""). */
export function notePdfMarkdown(n) {
	const pages = notePdfPages(n);
	return pages ? joinBrokenPages(pages).map((p) => p.markdown).filter(Boolean).join("\n\n").trim() : "";
}

/** Whether a PDF's kept Markdown (a note's `pdfText`) already holds these pages, word for word. */
export function samePdfText(kept, pages) {
	const have = kept && Array.isArray(kept.pages) ? kept.pages : null;
	if (!have || !Array.isArray(pages) || have.length !== pages.length) return false;
	return pages.every((p, i) => p && have[i] && p.page === have[i].page && p.markdown === have[i].markdown);
}
