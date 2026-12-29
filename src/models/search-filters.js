// The search's finer filters as chips: "is:read", "mood:nostalgic", "has:comment",
// "on:last-week", "from:nytimes"… typed in the box become a chip with an icon and
// plain words, like the Same Space and private chips. Only a filter the search
// understands turns into one: "is:nope" stays words. No DOM, so it is tested.
import { emotionNamed, MOOD_GROUPS, moodOf, MOODS } from "../config/emotions.js";
import { colorNamed, PLAIN_WHEN, whenRange } from "./search-when.js";
import { parseQuery } from "./search.js";

const IS = {
	done: ["Done", "i-check"],
	read: ["Read", "i-check"],
	watched: ["Watched", "i-check"],
	finished: ["Finished", "i-check"],
	unread: ["Unread", "i-book-open"],
	todo: ["Not done yet", "i-book-open"],
	undone: ["Not done yet", "i-book-open"],
	pinned: ["Pinned", "i-pin"],
	pin: ["Pinned", "i-pin"],
	link: ["Links", "i-external-link"],
	links: ["Links", "i-external-link"],
	saved: ["Links", "i-external-link"],
	note: ["Written by you", "i-pencil"],
	notes: ["Written by you", "i-pencil"],
	mine: ["Written by you", "i-pencil"],
	written: ["Written by you", "i-pencil"],
	untagged: ["No tags", "i-x"],
	tagged: ["Tagged", "i-list-checks"],
	listed: ["In an Index", "i-list-tree"],
	unlisted: ["In no Index", "i-list-tree"],
	boxed: ["In an Index", "i-list-tree"],
	unboxed: ["In no Index", "i-list-tree"],
};

const HAS = {
	comment: ["Has comments", "i-message-square"],
	comments: ["Has comments", "i-message-square"],
	highlight: ["Has highlights", "i-highlighter"],
	highlights: ["Has highlights", "i-highlighter"],
	note: ["Has notes", "i-notebook-pen"],
	notes: ["Has notes", "i-notebook-pen"],
	bookmark: ["Has bookmarks", "i-bookmark"],
	bookmarks: ["Has bookmarks", "i-bookmark"],
	file: ["Has files", "i-paperclip"],
	files: ["Has files", "i-paperclip"],
	link: ["Has a link", "i-external-link"],
	links: ["Has a link", "i-external-link"],
	pin: ["Pinned", "i-pin"],
	pinned: ["Pinned", "i-pin"],
	done: ["Done", "i-check"],
};

const WHEN = { on: "", date: "", saved: "", when: "", before: "Before ", until: "Before ", after: "After ", since: "Since " };

const cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
const spoken = (s) => s.replace(/-/g, " ");

/**
 * The chip for one finished filter word, or null when it is not one the search
 * knows. `{ query, label, icon, mood? }`: `query` is the word as searched (lower
 * case), `icon` a sprite id, `mood` the mood meter color for a dot instead.
 */
export function filterChip(word) {
	const m = /^([a-z]+):(\S+)$/i.exec(String(word || "").trim());
	if (!m) return null;
	const op = m[1].toLowerCase();
	const arg = m[2].toLowerCase();
	const query = `${op}:${arg}`;
	if (op === "is") {
		const hit = IS[arg];
		return hit ? { query, label: hit[0], icon: hit[1] } : null;
	}
	if (op === "has") {
		const hit = HAS[arg];
		return hit ? { query, label: hit[0], icon: hit[1] } : null;
	}
	if (op === "mood") {
		const what = spoken(arg);
		if (MOODS[what]) return { query, label: `${cap(what)} mood`, mood: what };
		if (MOOD_GROUPS[what]) return { query, label: MOOD_GROUPS[what].label, mood: "" };
		const feeling = emotionNamed(what);
		return feeling ? { query, label: cap(feeling), mood: moodOf(feeling) } : null;
	}
	if (op in WHEN) {
		const kind = WHEN[op] ? op.replace("until", "before") : "on";
		if (!whenRange(kind, arg)) return null;
		return { query, label: `${WHEN[op]}${WHEN[op] ? spoken(arg) : cap(spoken(arg))}`, icon: "i-calendar" };
	}
	if (op === "color" || op === "colour") return colorNamed(arg) ? { query, label: cap(arg), icon: "i-droplet" } : null;
	if (op === "from" || op === "site" || op === "source") return { query, label: `From ${spoken(arg)}`, icon: "i-external-link" };
	if (op === "by" || op === "author") return { query, label: `By ${cap(spoken(arg))}`, icon: "i-user-round" };
	if (op === "in" || op === "index" || op === "box" || op === "shelf") return { query, label: `In ${cap(spoken(arg))}`, icon: "i-list-tree" };
	if (op === "title") return { query, label: `Title: ${spoken(arg)}`, icon: "i-a-large-small" };
	return null;
}

// One chip's worth of a search: a phrase in quotes, a date of two words ("last week"), or a word.
const PIECES = new RegExp(`-?"[^"]+"|${PLAIN_WHEN.source}|\\S+`, "gi");

/**
 * The words of a finished search, one for each chip: `{ words, rest }`. `rest`
 * is what asks for nothing yet ("type:aud", "is:nope"), left in the box to fix.
 */
export function splitWords(text) {
	const words = [];
	const rest = [];
	for (const [piece] of String(text || "").matchAll(PIECES)) {
		const asks = Object.values(parseQuery(piece)).some((part) => part.length);
		(asks ? words : rest).push(piece);
	}
	return { words, rest: rest.join(" ") };
}

/** What a word's chip says: "-apple" is "Not apple", and a phrase keeps curly quotes. */
export function wordLabel(word) {
	const not = word.length > 1 && word.startsWith("-");
	const plain = (not ? word.slice(1) : word).replace(/^"(.+)"$/, "“$1”");
	return not ? `Not ${plain}` : plain;
}
