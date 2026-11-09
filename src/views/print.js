// Printing a card, or saving it as a PDF.
import { noteFileName } from "../models/note-text.js";
import { articleCredit } from "../models/note.js";
import { dayLabel } from "../utils/dates.js";
import { fullDate } from "../utils/format.js";
import { escapeHTML } from "../utils/html.js";
import { markdownToCardHTML, parseQuoteNote, quoteNoteToCardHTML } from "../utils/markdown.js";
import { allNotesText } from "../models/annotation-pages.js";

/** PDF through the browser's own print dialog ("Save as PDF"), no library needed. */
export function printNote(n) {
	const quote = parseQuoteNote(n.body);
	// Every picture now, not when scrolled to: the print waits for them all (below),
	// and nothing scrolls in the hidden frame.
	const eager = (html) => html.replace(/ loading="lazy"/g, "");
	const body = eager(quote ? quoteNoteToCardHTML(quote) : markdownToCardHTML(n.body));
	const a = allNotesText(n);
	const frame = document.createElement("iframe");
	frame.setAttribute("aria-hidden", "true");
	frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
	frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHTML(n.title || noteFileName(n))}</title>
<style>
@page { margin: 18mm; }
body { font: 11pt/1.6 Georgia, "Iowan Old Style", serif; color: #17211f; max-width: 40em; margin: 0 auto; }
.eyebrow { text-align: center; font: 600 8pt/1.4 system-ui, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #0e5e63; margin: 0 0 4pt; }
h1 { text-align: center; font-size: 22pt; line-height: 1.2; margin: 0 0 18pt; }
img { max-width: 100%; border-radius: 6pt; }
a { color: #0e5e63; }
mark { background: #ffe1cc; }
.notes, .meta { margin-top: 20pt; padding-top: 10pt; border-top: 1px solid #d9e3e1; }
.meta { font: 9pt/1.5 system-ui, sans-serif; color: #5f6d69; }
h2 { font: 600 8pt/1.4 system-ui, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #5f6d69; margin: 0 0 6pt; }
.notes p { margin: 0 0 6pt; }
blockquote { margin: 0 0 4pt; padding-left: 8pt; border-left: 2pt solid #ffb98c; color: #5f6d69; font-style: italic; }
.callout { display: flex; gap: 6pt; margin: 0 0 4pt; padding: 6pt 8pt; border-radius: 6pt; background: #eef3f2; } .callout[data-color="gray"] { background: #ebeeed; } .callout[data-color="brown"] { background: #f1e7df; } .callout[data-color="orange"] { background: #fde8d9; } .callout[data-color="yellow"] { background: #fbf2c7; } .callout[data-color="green"] { background: #e0f2e0; } .callout[data-color="blue"] { background: #e0ecfb; } .callout[data-color="purple"] { background: #ece4fb; } .callout[data-color="pink"] { background: #fbe2ec; } .callout[data-color="red"] { background: #fbe1df; } .callout[style] { --cream-light: #fff; background: var(--co-bg, #eef3f2); } .callout__icon:empty { display: none; } .callout__body > :last-child { margin-bottom: 0; }
</style></head><body>
<p class="eyebrow">${escapeHTML(dayLabel(n.dayKey))}</p>
${n.title ? `<h1>${escapeHTML(n.title)}</h1>` : ""}
<main>${body}</main>
${a ? `<section class="notes"><h2>Notes</h2>${eager(markdownToCardHTML(a))}</section>` : ""}
${(n.comments || []).length ? `<section class="notes"><h2>Comments</h2>${n.comments.map((c) => `${c.quote ? `<blockquote>${escapeHTML(c.quote)}</blockquote>` : ""}<p>${escapeHTML(c.text || "")}</p>`).join("")}</section>` : ""}
<section class="meta"><h2>Metadata</h2>Date Added: ${escapeHTML(fullDate(n.createdAt))}<br>Last Edited: ${escapeHTML(fullDate(n.updatedAt || n.createdAt))}${n.article ? `<br>${escapeHTML(articleCredit(n))}` : ""}</section>
</body></html>`;
	frame.addEventListener("load", () => {
		const imgs = Array.from(frame.contentDocument.images);
		Promise.all(imgs.map((img) => (img.complete ? null : new Promise((r) => (img.onload = img.onerror = r))))).then(() => {
			frame.contentWindow.focus();
			frame.contentWindow.print();
			setTimeout(() => frame.remove(), 60000);
		});
	});
	document.body.appendChild(frame);
}
