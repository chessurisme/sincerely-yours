// The reader's calls to action and lyrics (views/reader/extras.js): ticking a
// card off, buying a product, reading a PDF here, and writing a song's lyrics.
import { db } from "../../models/db.js";
import { pdfFile } from "../../models/note.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { showLinkConfirm } from "../../views/dialogs.js";
import { $ } from "../../views/dom.js";
import { openFileView, openPdfLink } from "../../views/file-viewer.js";
import { fillExtras } from "../../views/reader/extras.js";
import { renderThread } from "../../views/thread/thread.js";
import { markDirty } from "../sync.js";

/** Saves a change to the open card (`fn(note) -> note`) and shows it. */
async function change(fn) {
	const cur = currentReaderNote();
	if (!cur) return null;
	const updated = { ...fn(cur), updatedAt: new Date().toISOString() };
	state.notes = state.notes.map((x) => (x.id === updated.id ? updated : x));
	await db.putNote(updated);
	markDirty({ now: true });
	session.edited = true;
	if (session.note && session.note.id === updated.id) session.note = updated;
	fillExtras(updated);
	renderThread({ keepScroll: true });
	return updated;
}

function editLyrics() {
	const n = currentReaderNote();
	if (!n) return;
	const area = document.createElement("textarea");
	area.className = "name-input lyrics-input";
	area.rows = 12;
	area.placeholder = "Paste or write the lyrics";
	area.setAttribute("aria-label", "Lyrics");
	area.value = n.lyrics || "";
	showSheet({
		title: n.lyrics ? "Edit Lyrics" : "Add Lyrics",
		content: area,
		actions: [
			{
				label: "Save",
				style: "dark",
				onClick: async () => {
					const text = area.value.replace(/\s+$/, "");
					await change(({ lyrics: _old, ...rest }) => (text.trim() ? { ...rest, lyrics: text } : rest));
					toast(text.trim() ? "Lyrics saved" : "Lyrics removed");
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
	setTimeout(() => area.focus(), 350);
}

export function initReaderExtras() {
	$("#reader-cta").addEventListener("click", async (e) => {
		const btn = e.target.closest("[data-cta]");
		const n = currentReaderNote();
		if (!btn || !n) return;
		if (btn.dataset.cta === "buy") showLinkConfirm(n.article.url);
		if (btn.dataset.cta === "read-pdf") {
			const file = pdfFile(n);
			if (file) openFileView(file.id);
			else openPdfLink(n.article.url, n.title || n.article.title);
		}
		if (btn.dataset.cta === "done") {
			const updated = await change(({ doneAt, ...rest }) => (doneAt ? rest : { ...rest, doneAt: new Date().toISOString() }));
			if (updated) toast(updated.doneAt ? "Ticked off" : "Not done yet, then");
		}
	});
	$("#reader-lyrics-edit").addEventListener("click", editLyrics);
}
