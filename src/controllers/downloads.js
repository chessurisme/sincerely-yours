// The reader's copy, download, print, share and delete buttons, and
// downloading a card as text, a page or its pictures.
import { noteImageBlobs, noteImageSources } from "../models/note-images.js";
import { noteFileName, notePlainText, withAnnotation } from "../models/note-text.js";
import { articleCredit, imageNote, isWebArticle, noteText } from "../models/note.js";
import { session } from "../models/reader-session.js";
import { saveBlob, saveFile } from "../utils/download.js";
import { zipFiles } from "../utils/zip.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { printNote } from "../views/print.js";
import { reader } from "../views/reader/elements.js";
import { chooseCover } from "./cover.js";
import { confirmDeleteNote, shareNote } from "./note-actions.js";
import { flushAnnotation } from "./reader/annotation.js";
import { saveEdit } from "./reader/edit-mode.js";

/**
 * Save a note's pictures as image files (.png, .webp …), not as text. Several
 * pictures: one ZIP file, or each picture on its own — the person chooses.
 */
async function downloadNoteImages(n) {
	const count = noteImageSources(n).length + (n.attachments || []).filter((a) => a.kind === "image").length;
	const saveEach = async () => {
		const images = await noteImageBlobs(n);
		// A short pause between files, so the browser doesn't drop any.
		for (const [i, f] of images.entries()) {
			if (i) await new Promise((r) => setTimeout(r, 250));
			saveBlob(f.name, f.blob);
		}
		toast(images.length ? `Saved ${images.length} image${images.length === 1 ? "" : "s"}` : "Could not save the images");
	};
	if (count < 2) {
		await saveEach();
		return;
	}
	showSheet({
		title: `Save ${count} images`,
		text: "Save them together in one ZIP file, or each as its own image.",
		actions: [
			{
				label: "One ZIP file",
				style: "dark",
				onClick: async () => {
					const images = await noteImageBlobs(n);
					if (!images.length) {
						toast("Could not save the images");
						return;
					}
					saveBlob(`${noteFileName(n)}.zip`, await zipFiles(images));
					toast(`Saved ${images.length} images in a ZIP`);
				},
			},
			{ label: "Separate images", style: "outline", onClick: saveEach },
		],
	});
}

function chooseDownload(n) {
	const name = noteFileName(n);
	// A card that is only pictures downloads as the pictures themselves.
	if (imageNote(n)) {
		downloadNoteImages(n);
		return;
	}
	const pictures = noteImageSources(n).length + (n.attachments || []).filter((a) => a.kind === "image").length;
	showSheet({
		title: "Download",
		text: "Choose a format for this card.",
		actions: [
			...(pictures ? [{ label: pictures === 1 ? "Image" : `Images (${pictures})`, style: "outline", onClick: () => downloadNoteImages(n) }] : []),
			{
				label: "Markdown (.md)",
				style: "outline",
				onClick: () => {
					let md = n.title ? `# ${n.title}\n\n${n.body.trim()}` : n.body.trim();
					if (n.article) md += `\n\n---\n\nSource: [${n.article.source}](${n.article.url})${n.article.license ? `, ${n.article.license}` : ""}`;
					saveFile(`${name}.md`, withAnnotation(n, md, "## Notes"), "text/markdown;charset=utf-8");
				},
			},
			{
				label: "Plain text (.txt)",
				style: "outline",
				onClick: () => {
					const txt = n.article ? `${notePlainText(n)}\n\n${articleCredit(n)}` : notePlainText(n);
					saveFile(`${name}.txt`, withAnnotation(n, txt, "Notes"), "text/plain;charset=utf-8");
				},
			},
			{ label: "PDF", style: "dark", onClick: () => printNote(n) },
		],
	});
}

export function initDownloads() {
	reader.addEventListener("click", async (e) => {
		const btn = e.target.closest("[data-reader-action]");
		if (!btn || btn.disabled || !session.note) return;
		flushAnnotation();
		if (session.editTimer) saveEdit();
		const n = session.note;
		if (btn.dataset.readerAction === "copy") {
			try {
				await navigator.clipboard.writeText(noteText(n));
				toast("Copied");
			} catch (_) {
				toast("Could not copy on this browser");
			}
		}
		// Web pages and products (a shop's options among their pictures).
		if (btn.dataset.readerAction === "cover" && (isWebArticle(n) || (n.article && n.article.type === "product"))) chooseCover(n);
		if (btn.dataset.readerAction === "download") chooseDownload(n);
		if (btn.dataset.readerAction === "share") shareNote(n);
		if (btn.dataset.readerAction === "delete") {
			confirmDeleteNote(n, {
				onDeleted: () => {
					// Nothing of the deleted card may be saved again on the way out.
					clearTimeout(session.annotationTimer);
					session.annotationTimer = 0;
					clearTimeout(session.editTimer);
					session.editTimer = 0;
					session.note = null;
					session.edited = false;
					$("#reader-close").click();
				},
			});
		}
	});
}
