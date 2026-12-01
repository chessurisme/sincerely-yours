// A note as plain text: for copying, downloading and counting words.
import { marked } from "marked";
import { decodeHTML } from "../utils/html-entities.js";
import { DATA_IMAGE_RE, noteText } from "./note.js";
import { allNotesText } from "./annotation-pages.js";

/** The words written: a file's name is not a word in the note. */
export function wordCount(n) {
	const text = noteText(n.attachments ? { ...n, attachments: [] } : n).replace(/!\[[^\]]*\]\([^)]*\)/g, "");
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

function plainTokens(tokens, inline = false) {
 return tokens.map((token) => {
  if (["image", "hr", "space"].includes(token.type)) return "";
  if (token.type === "br") return "\n";
  if (token.type === "html") return decodeHTML(token.text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "").replace(/<[^>]*>/g, ""));
  if (token.type === "list") return token.items.map((item, i) => {
   const mark = item.task ? (item.checked ? "[x] " : "[ ] ") : token.ordered ? `${Number(token.start || 1) + i}. ` : "- ";
   return mark + plainTokens(item.tokens);
  }).join("\n");
  if (token.type === "table") return [token.header, ...token.rows].map((row) => row.map((cell) => plainTokens(cell.tokens || [], true)).join(" ")).join("\n");
  if (token.tokens) return plainTokens(token.tokens, ["strong", "em", "del", "link", "text", "heading", "paragraph"].includes(token.type));
  return decodeHTML(token.text || "");
 }).filter(Boolean).join(inline ? "" : "\n\n");
}

/** Readable text from Markdown tokens, without mounting a DOM or the editor parser. */
export function notePlainText(n) {
 const body = plainTokens(marked.lexer(n.body.replace(DATA_IMAGE_RE, ""))).trim();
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
