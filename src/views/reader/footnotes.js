// A footnote in the reader: a tap on its mark shows the note in a sheet, so
// the place in the article stays. utils/markdown.js makes the marks.
import { showSheet } from "../components/sheet.js";
import { showLinkConfirm } from "../dialogs.js";

export function showFootnote(mark) {
	const n = mark.dataset.footnote;
	const note = mark.closest(".reader__body").querySelector(`li[data-note="${n}"]`);
	if (!note) return;
	const content = document.createElement("div");
	content.className = "sheet__text footnote-text";
	content.append(...note.cloneNode(true).childNodes);
	content.addEventListener("click", (e) => {
		const link = e.target.closest("a[href]");
		if (!link) return;
		e.preventDefault();
		showLinkConfirm(link.href);
	});
	showSheet({ title: `Note ${n}`, content });
}
