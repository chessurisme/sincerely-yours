// The file viewer. Opening a FileCard shows the file before anything
// downloads. Text files (notes, data, code) read in a monospaced, read-only
// pane; other files show what they are and offer the download.
import * as att from "../models/attachments.js";
import { findAttachment } from "../models/find-attachment.js";
import { state } from "../models/state.js";
import { isSubtitleName, parseSubtitles, subtitlesLength, timecode } from "../utils/subtitles.js";
import { $ } from "./dom.js";

export const fileview = $("#fileview");
const fileviewBody = $("#fileview-body");
export let fileviewMeta = null;
let fileviewReturnFocus = null;

export async function openFileView(id) {
	const meta = findAttachment(id);
	if (!meta) return;
	fileviewMeta = meta;
	fileviewReturnFocus = document.activeElement;
	$("#fileview-ext").textContent = att.extensionOf(meta.name, meta.type);
	$("#fileview-name").textContent = meta.name;
	fileviewBody.replaceChildren();
	fileview.hidden = false;
	$("#fileview-close").focus({ preventScroll: true });
	$("#fileview-download").hidden = false;
	// A PDF reads right here, in the browser's own PDF reader.
	if (meta.type === "application/pdf" || /\.pdf$/i.test(meta.name)) {
		const url = await att.urlFor(meta.id);
		if (fileviewMeta !== meta) return;
		if (url) {
			fileviewBody.append(pdfFrame(url, meta.name));
			return;
		}
	}
	const read = await att.readText(meta).catch(() => null);
	if (fileviewMeta !== meta) return; // closed or switched meanwhile
	const cues = read && isSubtitleName(meta.name) ? parseSubtitles(read.text, meta.name) : [];
	if (cues.length) {
		fileviewBody.append(subtitlesView(cues, read.text, meta));
		return;
	}
	if (read) {
		const pre = document.createElement("pre");
		pre.className = "fileview__text";
		pre.tabIndex = 0;
		pre.setAttribute("aria-label", `Contents of ${meta.name}`);
		pre.textContent = read.text;
		fileviewBody.append(pre);
		if (read.truncated) {
			const note = document.createElement("p");
			note.className = "fileview__note";
			note.textContent = `Showing the first ${att.sizeLabel(att.TEXT_LIMIT)} of ${att.sizeLabel(meta.size)}. Download it to see the rest.`;
			fileviewBody.append(note);
		}
		return;
	}
	const here = !!(await att.blobFor(meta.id));
	const box = document.createElement("div");
	box.className = "fileview__empty";
	const badge = document.createElement("span");
	badge.className = "att__ext fileview__badge";
	badge.textContent = att.extensionOf(meta.name, meta.type);
	const name = document.createElement("p");
	name.className = "fileview__empty-name";
	name.textContent = meta.name;
	const info = document.createElement("p");
	info.className = "fileview__empty-text";
	info.textContent = here
		? `${att.sizeLabel(meta.size)} · This file can't be shown here. Download it to open it in another app.`
		: state.driveBackup
			? "This file hasn't come down from Google Drive yet. Pull down on your notes to sync."
			: "This file isn't on this device.";
	box.append(badge, name, info);
	fileviewBody.append(box);
}

/**
 * A PDF in the browser's own reader. Phones whose browser has none show
 * the way out instead: the download (or the page it came from).
 */
function pdfFrame(src, name) {
	const box = document.createElement("div");
	box.className = "fileview__pdf";
	const frame = document.createElement("iframe");
	frame.className = "fileview__pdf-frame";
	frame.src = src;
	frame.title = name;
	box.append(frame);
	if (!navigator.pdfViewerEnabled) {
		const note = document.createElement("p");
		note.className = "fileview__note";
		note.textContent = "This browser can't show PDFs inside the app. Download it to read it in another app.";
		box.prepend(note);
	}
	return box;
}

/** A PDF the card only links to (it was too big to keep): read from its address. */
export function openPdfLink(url, name) {
	if (!/^https?:\/\//.test(url || "")) return;
	fileviewMeta = null;
	fileviewReturnFocus = document.activeElement;
	$("#fileview-ext").textContent = "PDF";
	$("#fileview-name").textContent = name || "Document";
	$("#fileview-download").hidden = true;
	fileviewBody.replaceChildren(pdfFrame(url, name || "Document"));
	fileview.hidden = false;
	$("#fileview-close").focus({ preventScroll: true });
}

// Subtitles read as a script: each line under its timecode, in subtitle
// type on a dark strip, with how many lines and how long at the top. "Raw"
// shows the file as written.
function subtitlesView(cues, raw, meta) {
	const box = document.createElement("div");
	box.className = "subs-view";
	const head = document.createElement("div");
	head.className = "subs-view__head";
	const stats = document.createElement("p");
	stats.className = "subs-view__stats";
	stats.textContent = `${cues.length.toLocaleString()} lines · runs ${timecode(subtitlesLength(cues))}`;
	const toggle = document.createElement("button");
	toggle.type = "button";
	toggle.className = "subs-view__toggle";
	toggle.textContent = "Raw";
	toggle.setAttribute("aria-pressed", "false");
	head.append(stats, toggle);
	const list = document.createElement("ol");
	list.className = "subs-view__list";
	list.tabIndex = 0;
	list.setAttribute("aria-label", `Lines in ${meta.name}`);
	for (const c of cues) {
		const li = document.createElement("li");
		li.className = "subs-view__cue";
		const t = document.createElement("span");
		t.className = "subs-view__time";
		t.textContent = timecode(c.start);
		t.title = `${timecode(c.start, { millis: true })} → ${timecode(c.end, { millis: true })}`;
		const text = document.createElement("span");
		text.className = "subs-view__text";
		text.textContent = c.text;
		li.append(t, text);
		list.append(li);
	}
	const pre = document.createElement("pre");
	pre.className = "fileview__text";
	pre.tabIndex = 0;
	pre.hidden = true;
	pre.textContent = raw;
	toggle.addEventListener("click", () => {
		const rawOn = pre.hidden;
		pre.hidden = !rawOn;
		list.hidden = rawOn;
		toggle.setAttribute("aria-pressed", String(rawOn));
		toggle.textContent = rawOn ? "Lines" : "Raw";
	});
	box.append(head, list, pre);
	return box;
}

export function closeFileView() {
	if (fileview.hidden) return;
	fileview.hidden = true;
	fileviewMeta = null;
	fileviewBody.replaceChildren();
	if (fileviewReturnFocus && fileviewReturnFocus.isConnected) fileviewReturnFocus.focus({ preventScroll: true });
	fileviewReturnFocus = null;
}
