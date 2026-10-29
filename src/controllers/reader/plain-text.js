// The reader's "Read as text" button, on a PDF: its pages give way to their
// words as Markdown (views/reader/pdf-text.js), and back.
import { currentReaderNote, session } from "../../models/reader-session.js";
import { renderReaderBody, syncTextButton } from "../../views/reader/content.js";
import { readerTextBtn } from "../../views/reader/elements.js";

export function initReaderPlainText() {
	readerTextBtn.addEventListener("click", () => {
		const n = currentReaderNote();
		if (!n) return;
		session.plainText = session.plainText === n.id ? null : n.id;
		syncTextButton(n);
		renderReaderBody(n);
	});
}
