// Lost cards ("is:lost"): placed by Same Space, but like no other card, in no
// Index, linked to nothing, not pinned, and with no notes on them. Nothing in the
// app leads to one, so the search does.
import { SPACE_MIN_CARDS } from "../config/constants.js";
import { linkedNote, linkTargets, shortId } from "./note-links.js";
import { cacheVersion, rowFor } from "./space-cache.js";
import { alike } from "./space-groups.js";
import { state } from "./state.js";

let known = { notes: null, count: -1, indexes: null, version: -1, ids: new Set() };

/** The ids of the lost cards. Worked out again only when the cards, the Indexes or the connections changed. */
export function lostIds() {
	const { notes, indexes } = state;
	if (known.notes === notes && known.count === notes.length && known.indexes === indexes && known.version === cacheVersion()) return known.ids;
	known = { notes, count: notes.length, indexes, version: cacheVersion(), ids: workOut(notes, indexes) };
	return known.ids;
}

function workOut(notes, indexes) {
	if (notes.length < SPACE_MIN_CARDS) return new Set();
	const kept = new Set(indexes.flatMap((x) => x.entries.filter((e) => e.kind === "note").map((e) => e.id)));
	for (const n of notes) {
		// A note on a card, and the card under it, have each other.
		if (n.parentId) kept.add(n.id).add(n.parentId);
		if (n.pinnedAt) kept.add(n.id);
		for (const t of linkTargets(n)) {
			const to = linkedNote(t);
			if (to && to.id !== n.id) kept.add(n.id).add(to.id);
		}
	}
	return new Set(notes.filter((n) => {
		if (kept.has(n.id)) return false;
		const row = rowFor(shortId(n));
		// Not placed yet is not lost: it waits for its turn.
		return !!row && !(row.all || []).some(alike);
	}).map((n) => n.id));
}
