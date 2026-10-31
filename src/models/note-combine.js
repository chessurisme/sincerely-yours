// Two copies of a note, each changed apart from the other (usually offline).
// The newer copy wins for the card itself, but what was written on top of it is
// kept from both, so a note made on one device isn't wiped by a highlight added
// on another. The result depends only on the two copies, so two devices arrive
// at the same note, and combining it again changes nothing.
import { wins } from "./note-schema.js";

const ordered = (list) => [...list].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));

function unionById(winner, loser) {
	const byId = new Map(winner.map((x) => [x.id, x]));
	for (const x of loser) {
		const cur = byId.get(x.id);
		if (!cur || (x.updatedAt || "") > (cur.updatedAt || "")) byId.set(x.id, x);
	}
	return ordered([...byId.values()]);
}

function combineAnnotations(winner = "", loser = "") {
	if (!loser || winner.includes(loser)) return winner;
	if (!winner || loser.includes(winner)) return loser;
	return `${winner}\n\n---\n\n${loser}`;
}

/** The two copies as one. Returns the winning copy itself when the other adds nothing. */
export function combineNotes(a, b) {
	const [winner, loser] = wins(a, b) ? [a, b] : [b, a];
	const annotation = combineAnnotations(winner.annotation, loser.annotation);
	const lists = {};
	for (const key of ["comments", "highlights", "bookmarks", "annotationPages"]) {
		const mine = winner[key] || [];
		const list = unionById(mine, loser[key] || []);
		if (JSON.stringify(list) !== JSON.stringify(ordered(mine))) lists[key] = list;
	}
	if (annotation === (winner.annotation || "") && !Object.keys(lists).length) return winner;
	// Newer than both by a hair, and the same on every device that does this.
	const updatedAt = new Date(Date.parse(winner.updatedAt) + 1).toISOString();
	return { ...winner, ...lists, ...(annotation ? { annotation } : {}), updatedAt };
}
