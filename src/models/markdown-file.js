// A Markdown file shared into the app (or dropped on it) becomes a note, not
// a file card: its words are the note's body, so they can be read, edited
// and searched like any other note. This reads the file's title and body.
import { normalizeCallouts } from "./callouts.js";

const MD_NAME = /\.(?:md|markdown|mdown|mkd|mkdn)$/i;
const MD_TYPE = /^text\/(?:x-)?markdown\b/i;

/** The biggest Markdown file read as a note; a bigger one stays a file. */
export const MAX_MARKDOWN_BYTES = 2 * 1024 * 1024;

/** Whether a file ({ name, type }) is Markdown, by its name or its type. */
export function isMarkdownFile(file) {
	return !!file && (MD_NAME.test(file.name || "") || MD_TYPE.test(file.type || ""));
}

/** The file's name without its folder and ".md", tidied: "my-trip_notes.md" → "my trip notes". */
function titleFromName(name) {
	const base = String(name || "")
		.split(/[\\/]/)
		.pop()
		.replace(MD_NAME, "")
		.replace(/[_-]+/g, " ")
		.trim();
	return /^(?:readme|untitled|index|note|shared file)$/i.test(base) ? "" : base;
}

/**
 * A Markdown file's { title, body }. The title is the front matter's `title:`,
 * else a `# Heading` on the first line (taken out of the body), else the
 * file's name. Front matter (the `---` block at the top) is left out, and
 * GitHub's and Obsidian's callouts become the app's (models/callouts.js).
 */
export function markdownFileToNote(name, text) {
	let md = String(text || "")
		.replace(/^﻿/, "")
		.replace(/\r\n?/g, "\n");
	let title = "";
	const front = /^---\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(md);
	if (front) {
		const t = /^title:[ \t]*(.+)$/m.exec(front[1]);
		if (t) title = t[1].trim().replace(/^(["'])(.*)\1$/, "$2").trim();
		md = md.slice(front[0].length);
	}
	md = md.replace(/^\s*\n/, "");
	const h1 = /^#[ \t]+(.+?)[ \t]*#*[ \t]*(?:\n|$)/.exec(md);
	if (h1) {
		if (!title) title = h1[1].trim();
		// The heading is the title now; it isn't kept twice.
		if (h1[1].trim() === title) md = md.slice(h1[0].length).replace(/^\s*\n/, "");
	}
	if (!title) title = titleFromName(name);
	return { title: title.slice(0, 300), body: normalizeCallouts(md).trim() };
}
