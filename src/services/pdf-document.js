// PDF bytes and library lifetime, independent of reader markup.
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import * as attFiles from "./attachments.js";
import { pdfFile } from "../models/note.js";

export class PdfComing extends Error {
 constructor(fileId) { super("The PDF is still syncing to this device."); this.fileId = fileId; }
}

let pdfjs = null;
export async function loadPdfjs() {
	if (!pdfjs) {
		pdfjs = await import("pdfjs-dist");
		pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
	}
	return pdfjs;
}

/** The PDF's bytes: the file kept in the note, or else from its link. */
async function pdfSource(n) {
	const file = pdfFile(n);
	const blob = file && (await attFiles.blobFor(file.id));
	if (blob) return { data: new Uint8Array(await blob.arrayBuffer()) };
	const a = n.article;
	const url = a && ((a.media && a.media.src) || a.url);
	return /^https?:\/\//.test(url || "") ? { url } : null;
}

async function openDoc(n) {
	const source = await pdfSource(n);
	if (!source) {
		const file = pdfFile(n);
		if (file) throw new PdfComing(file.id);
		throw new Error("no pdf");
	}
	const lib = await loadPdfjs();
	const task = lib.getDocument(source);
 const deadline = setTimeout(() => task.destroy(), 60000);
 try { return await task.promise; } finally { clearTimeout(deadline); }
}


const documents = new Map();
function recordFor(note) {
 const key = JSON.stringify([note.id, pdfFile(note)?.id, note.article?.media?.src || note.article?.url]);
 if (!documents.has(key)) {
  const pending = openDoc(note).catch((error) => { documents.delete(key); throw error; });
  documents.set(key, { key, pending, users: 0, idle: false });
 }
 return documents.get(key);
}
export const pdfDoc = (note) => recordFor(note).pending;
function dispose(record) {
 if (!record.idle || record.users) return;
 if (documents.get(record.key) === record) documents.delete(record.key);
 record.pending.then((doc) => doc.destroy()).catch(() => {});
}
export function acquirePdfDocument(note) {
 const record = recordFor(note); record.users++;
 let released = false;
 return { ready: record.pending, release() { if (released) return; released = true; record.users--; dispose(record); } };
}
export function releasePdfDocuments() {
 for (const record of documents.values()) { record.idle = true; dispose(record); }
}
