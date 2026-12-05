// A new note's title from its words. A note saved with no title takes its
// first H1 ("# Groceries") as the card's title; when that H1 opens the note it
// leaves the words, since the card shows the title above them. A note with
// no H1 keeps no title: its first line stands in for one wherever a name is
// shown (models/on-this-day.js: shortName), and the person can write a shorter
// one over it at any time.

// A fenced code block's lines are code, never a heading.
const FENCE = /^\s*(```|~~~)/;

/** The first H1 in some markdown: { text, line } (its line's index), or null. */
export function firstHeading(body) {
	const lines = String(body || "").split("\n");
	let fenced = false;
	for (let i = 0; i < lines.length; i++) {
		if (FENCE.test(lines[i])) fenced = !fenced;
		if (fenced) continue;
		const m = /^# +(.+?)\s*#*\s*$/.exec(lines[i]);
		if (m && m[1].trim()) return { text: m[1].trim(), line: i };
	}
	return null;
}

/**
 * { title, body } for a new note: as given when it has a title; otherwise the
 * first H1 becomes the title, and leaves the body when it was its first line.
 */
export function titleFromHeading({ title = "", body = "" } = {}) {
	if (String(title).trim()) return { title, body };
	const head = firstHeading(body);
	if (!head) return { title: "", body };
	const lines = body.split("\n");
	const before = lines.slice(0, head.line).join("\n").trim();
	if (before) return { title: head.text, body };
	const rest = lines.slice(head.line + 1).join("\n").replace(/^\s*\n/, "").trim();
	// A note of only the heading keeps its words: an empty card says nothing.
	return rest ? { title: head.text, body: rest } : { title: head.text, body };
}
