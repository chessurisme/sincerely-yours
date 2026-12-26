// The reader's "Read as text" button, on a PDF: its pages give way to their
// words as Markdown (views/reader/pdf-text.js), and back. Once Marker has read
// a PDF, its Markdown is saved in the note, so it syncs and the card opens
// as text. The page-number button shows each page's number at its side.
import { noted } from "../../models/problems.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { samePdfText } from "../../models/pdf-text.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { renderReaderBody, syncPageNumsButton, syncTextButton } from "../../views/reader/content.js";
import { readerPageNumsBtn, readerTextBtn } from "../../views/reader/elements.js";
import { onReadPdf } from "../../views/reader/pdf-text.js";
import { markDirty } from "../sync.js";

/** Saves a PDF's Markdown in its note (the note may be closed by now). */
async function keepPdfText(id, pages) {
	const base = state.notes.find((x) => x.id === id);
	if (!base || !Array.isArray(pages) || !pages.length) return;
	// Read again with the same words (opened once more): saving it would only send the card up again.
	if (samePdfText(base.pdfText, pages)) return;
	const updated = { ...base, pdfText: { pages, at: new Date().toISOString() }, updatedAt: new Date().toISOString() };
	const saved = await saveNoteChange(updated, { base });
	markDirty();
	if (session.note && session.note.id === id) {
		session.note = saved;
		session.edited = true;
	}
}

export function initReaderPlainText() {
 onReadPdf(async (note, status) => {
  const reader = await import("../../services/pdf-text.js");
  reader.onPdfRead((id, pages) => keepPdfText(id, pages).catch(noted("A PDF's words could not be kept", { part: "PDF" })));
  return reader.readPdfMarkdown(note, status);
 });
	readerTextBtn.addEventListener("click", () => {
		const n = currentReaderNote();
		if (!n) return;
		session.plainText = session.plainText === n.id ? null : n.id;
		syncTextButton(n);
		renderReaderBody(n);
	});
	readerPageNumsBtn.addEventListener("click", () => {
		session.pageNums = !session.pageNums;
		syncPageNumsButton(currentReaderNote());
	});
}
