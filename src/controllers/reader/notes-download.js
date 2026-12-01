// Downloading a card's notes and comments (Markdown, text or JSON).
import { noteLabel } from "../../models/note-links.js";
import { noteFileName } from "../../models/note-text.js";
import { saveFile } from "../../utils/download.js";
import { showSheet } from "../../views/components/sheet.js";
import { commentOrder } from "../../views/reader/comments.js";
import { allNotesText } from "../../models/annotation-pages.js";
import { portablePictures } from "../../models/picture-layout.js";

function notesExport(n, format) {
	const notes = allNotesText(n);
	const comments = commentOrder(n);
	const name = noteLabel(n);
	if (format === "json") {
		return JSON.stringify(
			{
				card: { id: n.id, title: n.title || "", ...(n.article ? { source: n.article.url } : {}) },
				notes,
				comments: comments.map((c) => ({ passage: c.quote, comment: c.text || "", createdAt: c.createdAt, updatedAt: c.updatedAt || c.createdAt })),
				exportedAt: new Date().toISOString(),
			},
			null,
			2,
		);
	}
	const md = format === "md";
	const out = [md ? `# Notes on ${name}` : `Notes on ${name}`, ""];
	if (n.article) out.push(md ? `Source: [${n.article.source}](${n.article.url})` : `Source: ${n.article.url}`, "");
	const notesPart = [md ? "## Notes" : "NOTES", "", notes || (md ? "_No notes._" : "No notes."), ""];
	const commentsPart = [md ? "## Comments" : "COMMENTS", ""];
	if (!comments.length) commentsPart.push(md ? "_No comments._" : "No comments.", "");
	for (const c of comments) {
		if (!c.quote) {
			commentsPart.push(md ? `_${c.text}_` : c.text, "");
			continue;
		}
		if (md) commentsPart.push(c.quote.split("\n").map((l) => `> ${l}`).join("\n"), "", c.text || "_(empty)_", "");
		else commentsPart.push(`“${c.quote}”`, c.text ? `  ${c.text.replace(/\n/g, "\n  ")}` : "  (empty)", "");
	}
	out.push(...notesPart, ...commentsPart);
	return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export function chooseNotesDownload(n) {
	if (!n) return;
	const name = `${noteFileName(n)}-notes`;
	showSheet({
		title: "Download notes",
		text: "Your notes and comments on this card, in the format you choose.",
		actions: [
			{ label: "Markdown (.md)", style: "outline", onClick: () => saveFile(`${name}.md`, portablePictures(notesExport(n, "md")), "text/markdown;charset=utf-8") },
			{ label: "Plain text (.txt)", style: "outline", onClick: () => saveFile(`${name}.txt`, notesExport(n, "txt"), "text/plain;charset=utf-8") },
			{ label: "JSON (.json)", style: "dark", onClick: () => saveFile(`${name}.json`, notesExport(n, "json"), "application/json") },
		],
	});
}
