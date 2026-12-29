// Saving something that's already a card doesn't make a second one: the card
// that's there is bumped to the top of the thread instead, with a note from
// the app (a comment) saying when.
import { uid } from "./db.js";

// A link the note is nothing but, made comparable: no "www.", no tracking
// parameters, no "#…", no trailing slash.
function linkKey(md) {
	let text = (md || "").trim().replace(/\\([!-/:-@[-`{-~])/g, "$1");
	const named = /^\[[^\]]*\]\((\S+?)\)$/.exec(text);
	if (named) text = named[1];
	text = text.replace(/^<(.+)>$/, "$1");
	if (!/^https?:\/\/\S+$/i.test(text)) return null;
	try {
		const url = new URL(text);
		for (const key of [...url.searchParams.keys()]) {
			if (/^(utm_|fbclid$|gclid$|igshid$|si$|ref$|ref_src$|mc_)/i.test(key)) url.searchParams.delete(key);
		}
		url.hash = "";
		const host = url.hostname.replace(/^(www\.|m\.)/, "");
		return `${host}${url.pathname.replace(/\/+$/, "")}${url.search}`.toLowerCase();
	} catch (_) {
		return null;
	}
}

const fileKey = (list) =>
	(list || [])
		.map((a) => `${a.name}|${a.size}|${a.type}`)
		.sort()
		.join("\n");

const textKey = (s) => (s || "").replace(/\s+/g, " ").trim();

// Most cards start with other words: no need to read a card's megabytes of photos to know it isn't the same.
const startKey = (s) => (s || "").slice(0, 400).replace(/\s+/g, " ").trimStart().slice(0, 200);
function startsApart(a, b) {
	const k = Math.min(a.length, b.length) - 1; // the last one may be a space at the very end
	return k > 0 && a.slice(0, k) !== b.slice(0, k);
}

/**
 * The note already in `notes` that `draft` ({ title, body, attachments })
 * would repeat, or null. The same link is the same card whatever its title;
 * otherwise the text and files must match.
 */
export function findDuplicate(notes, draft) {
	const link = linkKey(draft.body);
	const body = textKey(draft.body);
	const start = startKey(draft.body);
	const title = textKey(draft.title);
	const files = fileKey(draft.attachments);
	if (!body && !files) return null;
	return (
		notes.find((n) => {
			if (link) return linkKey(n.body) === link && fileKey(n.attachments) === files;
			return !startsApart(start, startKey(n.body)) && textKey(n.body) === body && fileKey(n.attachments) === files && (!title || textKey(n.title) === title);
		}) || null
	);
}

/** An app comment: a note the app left on a card, with no passage. */
export const isAppComment = (c) => !!c && c.from === "app";

/** `note` moved to the top of the thread at `now`, with the app's comment saying so. */
export function bumpNote(note, now = new Date()) {
	const at = now.toISOString();
	const day = now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
	const comment = { id: uid(), from: "app", quote: "", text: `You saved this again on ${day}, so it was bumped to the top.`, createdAt: at, updatedAt: at };
	return { ...note, editedAt: at, updatedAt: at, comments: [...(note.comments || []), comment] };
}
