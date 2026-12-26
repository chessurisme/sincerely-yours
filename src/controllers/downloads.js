// The reader's copy, download, print, share and delete buttons, and
// downloading a card: as the thing it is (a PDF card its PDF, a video or song
// kept in the note its file, a picture card its pictures), or as text or a page.
import { report } from "../models/problems.js";
import * as attView from "../views/attachments.js";
import * as att from "../models/attachments.js";
import { noteImageBlobs } from "../services/note-images.js";
import { noteImageSources } from "../views/note-images.js";
import { noteFileName, notePlainText, withAnnotation } from "../models/note-text.js";
import { articleCredit, attachmentNote, imageNote, isDocument, isFileCard, isWebArticle, noteText, pdfFile } from "../models/note.js";
import { session } from "../models/reader-session.js";
import { childrenOf } from "../models/child-cards.js";
import { shortName } from "../models/on-this-day.js";
import { state } from "../models/state.js";
import { saveBlob, saveFile } from "../utils/download.js";
import { zipFiles } from "../utils/zip.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { printNote } from "../views/print.js";
import { notePdfMarkdown } from "../models/pdf-text.js";
import { portablePictures } from "../models/picture-layout.js";
import { reader } from "../views/reader/elements.js";
import { downloadAttachment } from "./attachments.js";
import { chooseCover } from "./cover.js";
import { deleteNote, shareNote } from "./note-actions.js";
import { openShare } from "./share-entry.js";

/**
 * Save a note's pictures as image files (.png, .webp …), not as text. Several
 * pictures: one ZIP file, or each picture on its own — the person chooses.
 */
async function downloadNoteImages(n) {
	const count = noteImageSources(n).length + (n.attachments || []).filter((a) => a.kind === "image").length;
	const saveEach = async () => {
		const images = await noteImageBlobs(n, noteImageSources(n));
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
					const images = await noteImageBlobs(n, noteImageSources(n));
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

/** The files a card keeps that aren't pictures: a PDF, a video, a song, any other file. */
const keptFiles = (n) => (n.attachments || []).filter((a) => a.kind !== "image");

/** Saves files kept in the note as they are, with a short pause between them so none is dropped. */
async function downloadKept(files) {
	for (const [i, meta] of files.entries()) {
		if (i) await new Promise((r) => setTimeout(r, 250));
		await downloadAttachment(meta.id);
	}
}

/**
 * A PDF card saves its PDF: the one kept in the note, or else fetched from its
 * link; when the site won't let it be fetched, the PDF opens where it lives,
 * to be saved from there.
 */
async function downloadPdf(n) {
	const file = pdfFile(n);
	if (file && (await attView.download(file))) return;
	const a = n.article;
	const url = a && ((a.media && a.media.src) || a.url);
	if (!/^https?:\/\//.test(url || "")) {
		if (file) await downloadAttachment(file.id);
		else toast("This PDF isn't on this device");
		return;
	}
	try {
		const res = await fetch(url);
		if (!res.ok) throw new Error(String(res.status));
		saveBlob(`${noteFileName(n)}.pdf`, await res.blob());
	} catch (e) {
		report("A file could not be downloaded, so it was opened in a new tab", e, { level: "warn", part: "Files" });
		window.open(url, "_blank", "noopener");
	}
}

/**
 * A card's notes (models/child-cards.js) go along inside it, in their order,
 * each under its number and name: an export keeps them with their card.
 */
function withChildren(n, text, markdown) {
	const kids = childrenOf(state.notes, n.id);
	if (!kids.length) return text;
	const parts = kids.map((c, i) => {
		const words = markdown ? c.body.trim() : notePlainText(c);
		const head = `Card #${i + 1}: ${shortName(c)}`;
		return markdown ? `### ${head}\n\n${words}` : `${head}\n\n${words}`;
	});
	return `${text.trimEnd()}\n\n${markdown ? "## Cards on this card" : "Cards on this card"}\n\n${parts.join("\n\n")}\n`;
}

export function chooseDownload(n) {
	const name = noteFileName(n);
	// A PDF card downloads as its PDF, not as a page of its text; once Marker
	// has read it, as its Markdown too.
	if (isDocument(n)) {
		const md = notePdfMarkdown(n);
		if (!md) {
			downloadPdf(n);
			return;
		}
		showSheet({
			title: "Download",
			text: "Save the PDF itself, or the Markdown read from it.",
			actions: [
				{ label: "Markdown (.md)", style: "outline", onClick: () => saveFile(`${name}.md`, withAnnotation(n, n.title ? `# ${n.title}\n\n${md}` : md, "## Notes"), "text/markdown;charset=utf-8") },
				{ label: "PDF", style: "dark", onClick: () => downloadPdf(n) },
			],
		});
		return;
	}
	const files = keptFiles(n);
	const only = attachmentNote(n);
	// A card that is only pictures (pasted, attached, or a picture or carousel
	// saved from a link) downloads as the pictures themselves.
	const pictureCard = isFileCard(n) && files.length === 0 && (n.attachments || []).length > 0;
	if (imageNote(n) || pictureCard || (only && !files.length)) {
		downloadNoteImages(n);
		return;
	}
	// A card that is only its files (a video, a recording, a document) downloads them as they are.
	if (only && files.length === only.length) {
		downloadKept(files);
		return;
	}
	const pictures = noteImageSources(n).length + (n.attachments || []).filter((a) => a.kind === "image").length;
	const fileLabel = files.length === 1 ? `File (.${att.extensionOf(files[0].name, files[0].type).toLowerCase()})` : `Files (${files.length})`;
	showSheet({
		title: "Download",
		text: "Choose a format for this card.",
		actions: [
			...(files.length ? [{ label: fileLabel, style: "outline", onClick: () => downloadKept(files) }] : []),
			...(pictures ? [{ label: pictures === 1 ? "Image" : `Images (${pictures})`, style: "outline", onClick: () => downloadNoteImages(n) }] : []),
			{
				label: "Markdown (.md)",
				style: "outline",
				onClick: () => {
					let md = n.title ? `# ${n.title}\n\n${n.body.trim()}` : n.body.trim();
					if (n.article) md += `\n\n---\n\nSource: [${n.article.source}](${n.article.url})${n.article.license ? `, ${n.article.license}` : ""}`;
					// Pictures at a side as <img>, so other apps draw them beside the words.
					saveFile(`${name}.md`, portablePictures(withChildren(n, withAnnotation(n, md, "## Notes"), true)), "text/markdown;charset=utf-8");
				},
			},
			{
				label: "Plain text (.txt)",
				style: "outline",
				onClick: () => {
					const txt = n.article ? `${notePlainText(n)}\n\n${articleCredit(n)}` : notePlainText(n);
					saveFile(`${name}.txt`, withChildren(n, withAnnotation(n, txt, "Notes"), false), "text/plain;charset=utf-8");
				},
			},
			{ label: "PDF", style: "dark", onClick: () => printNote(n) },
		],
	});
}

/**
 * What the open card's More menu (controllers/reader/more-menu.js) and the
 * reader's own buttons do with it: copy, cover, download, share, delete.
 */
export async function readerAction(action) {
	if (!session.note) return;
	const { flushAnnotation } = await import("./reader/annotation.js");
	flushAnnotation();
	const n = session.note;
	if (action === "copy") {
		try {
			// A PDF Marker has read copies as its Markdown.
			const md = isDocument(n) && notePdfMarkdown(n);
			await navigator.clipboard.writeText(md || noteText(n));
			toast(md ? "Copied as Markdown" : "Copied");
		} catch (e) {
			report("A card could not be copied", e, { level: "warn", part: "Copy" });
			toast("Could not copy on this browser");
		}
	}
	// Web pages and products (a shop's options among their pictures).
	if (action === "cover" && (isWebArticle(n) || (n.article && n.article.type === "product"))) chooseCover(n);
	if (action === "download") chooseDownload(n);
	if (action === "share") shareNote(n);
	if (action === "share-link") openShare(n);
	if (action === "delete") {
		deleteNote(n, {
			onDeleted: () => {
				// Nothing of the deleted card may be saved again on the way out.
				clearTimeout(session.annotationTimer);
				session.annotationTimer = 0;
				session.note = null;
				session.edited = false;
				$("#reader-close").click();
			},
		});
	}
}

export function initDownloads() {
	reader.addEventListener("click", (e) => {
		const btn = e.target.closest("[data-reader-action]");
		if (!btn || btn.disabled || !session.note) return;
		readerAction(btn.dataset.readerAction);
	});
}
