// A note as plain text: for copying, downloading and counting words.
import { markdownToCardHTML } from "../utils/markdown.js";
import { DATA_IMAGE_RE, noteText } from "./note.js";
import { allNotesText } from "./annotation-pages.js";

export function wordCount(n) {
	const text = noteText(n).replace(/!\[[^\]]*\]\([^)]*\)/g, "");
	return (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
}

export function noteFileName(n) {
	const slug = (n.title || "")
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60);
	return slug || `note-${n.dayKey}`;
}

/** The note as plain text: rendered markdown, one blank line between blocks. */
export function notePlainText(n) {
	const box = document.createElement("div");
	box.innerHTML = markdownToCardHTML(n.body.replace(DATA_IMAGE_RE, ""));
	const lines = [];
	const walk = (el) => {
		for (const child of el.children) {
			if (child.matches("ul, ol")) {
				const ordered = child.tagName === "OL";
				Array.from(child.children).forEach((li, i) => {
					const cb = li.querySelector('input[type="checkbox"]');
					const mark = cb ? (cb.checked ? "[x] " : "[ ] ") : ordered ? `${i + 1}. ` : "- ";
					lines.push(mark + li.textContent.trim());
				});
				lines.push("");
			} else if (child.matches("blockquote, div")) {
				walk(child);
			} else {
				const t = child.textContent.trim();
				if (t) lines.push(t, "");
			}
		}
	};
	walk(box);
	const body = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
	return n.title ? `${n.title}\n\n${body}` : body;
}

/** The card's text with its notes and comments after it ("## Notes" heading: markdown). */
export function withAnnotation(n, text, heading) {
	const md = heading.startsWith("#");
	const a = allNotesText(n);
	let out = a ? `${text}\n\n${heading}\n\n${a}` : text;
	const comments = (n.comments || []).filter((c) => c.quote);
	if (comments.length) {
		out += `\n\n${md ? "## Comments" : "Comments"}\n\n`;
		out += comments
			.map((c) => (md ? `${c.quote.split("\n").map((l) => `> ${l}`).join("\n")}\n\n${c.text || ""}` : `“${c.quote}”\n${c.text || ""}`).trim())
			.join("\n\n");
	}
	return `${out}\n`;
}
