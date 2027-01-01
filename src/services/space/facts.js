// What the math worker needs to know about each card besides its numbers: its
// tags, Indexes, links, day, kind and mood. Worked out again only when the
// cards, the Indexes or the feelings changed, and then it is a new list.
import { cardType } from "../../models/note.js";
import { feelingsVersion } from "../../models/feelings.js";
import { linkedNote, linkTargets, shortId } from "../../models/note-links.js";
import { cardMoodCues, dayNumber, isPictureCard } from "../../models/space.js";
import { state } from "../../models/state.js";

let known = { notes: null, count: -1, indexes: null, feelings: -1, facts: [] };

export function factsFor() {
	const feelings = feelingsVersion();
	if (known.notes === state.notes && known.count === state.notes.length && known.indexes === state.indexes && known.feelings === feelings) return known.facts;
	known = { notes: state.notes, count: state.notes.length, indexes: state.indexes, feelings, facts: workOutFacts() };
	return known.facts;
}

function workOutFacts() {
	const listsOf = new Map();
	for (const x of state.indexes) for (const e of x.entries) if (e.kind === "note") (listsOf.get(e.id) || listsOf.set(e.id, []).get(e.id)).push(x.id);
	return state.notes.map((n) => {
		const links = [];
		for (const t of linkTargets(n)) {
			const to = linkedNote(t);
			if (to) links.push(shortId(to));
		}
		return { id: shortId(n), kind: cardType(n), tags: n.tags || [], boxes: listsOf.get(n.id) || [], links, day: dayNumber(n), isPicture: isPictureCard(n), mood: cardMoodCues(n) };
	});
}
