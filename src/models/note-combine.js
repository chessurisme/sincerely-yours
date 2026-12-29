// Two copies of a note, each changed apart from the other (usually offline).
// The newer copy wins for the card itself, but what was written on top of it is
// kept from both, so a note made on one device isn't wiped by a highlight added
// on another. The result depends only on the two copies, so two devices arrive
// at the same note, and combining it again changes nothing.
import { wins } from "./note-schema.js";
import { allNamed, healVersions } from "./version-pictures.js";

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
	const snapshots = [...(winner.versions || []), ...(loser.versions || [])];
	if (winner.body !== loser.body || (winner.title || "") !== (loser.title || "")) snapshots.push({ title: loser.title || "", body: loser.body, savedAt: loser.updatedAt || loser.createdAt });
	// With their pictures named, so the same version matches however each copy holds it.
	const unique = new Map(allNamed(snapshots).map((snapshot) => [JSON.stringify(snapshot), snapshot]));
	const versions = [...unique.values()].sort((x, y) => y.savedAt.localeCompare(x.savedAt) || JSON.stringify(x).localeCompare(JSON.stringify(y))).slice(0, 20);
	const versionsChanged = JSON.stringify(versions) !== JSON.stringify(allNamed(winner.versions));
	const annotation = combineAnnotations(winner.annotation, loser.annotation);
	const lists = {};
	for (const key of ["comments", "highlights", "bookmarks", "annotationPages"]) {
		const mine = winner[key] || [];
		const list = unionById(mine, loser[key] || []);
		if (JSON.stringify(list) !== JSON.stringify(ordered(mine))) lists[key] = list;
	}
	if (annotation === (winner.annotation || "") && !Object.keys(lists).length && !versionsChanged) return winner;
	// Newer than both by a hair, and the same on every device that does this.
	const updatedAt = new Date(Date.parse(winner.updatedAt) + 1).toISOString();
	return healVersions({ ...winner, ...lists, ...(versions.length ? { versions } : {}), ...(annotation ? { annotation } : {}), updatedAt }, [winner, loser]);
}
