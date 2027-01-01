// Cards that sit in no Index, and the Index each one would fit best, worked out on the
// device from what Same Space and the tags already know. No DOM, tested.
import { sitsOnCard } from "./child-cards.js";
import { mayAsk } from "./orbit-words.js";
import { withoutPrivateTags } from "./private-cards.js";
import { inAnyIndex } from "./search.js";
import { state } from "./state.js";

const NEAREST = 12; // of a card's closest cards, how many have a say

/** In no Index, and Orbit may see it. A note on a card has its home there. */
export const looseCards = () => state.notes.filter((n) => mayAsk(n) && !inAnyIndex(n) && !sitsOnCard(state.notes, n));

const tagsOf = (n) => withoutPrivateTags((n.tags || []).map((t) => t.toLowerCase()));

/**
 * The Index that fits each card, as { card ID: Index ID }; a card nothing fits is left out.
 * An Index fits when it is about one of the card's tags, when half its cards share a tag with
 * it, or when two or more of the card's closest cards are in it. `near(note)` gives those,
 * closest first, as [{ note, s (0 to 100) }].
 */
export function homesFor(cards, { notes, indexes, near }) {
	const byId = new Map(notes.map((n) => [n.id, n]));
	const places = indexes.map((x) => {
		const has = new Set(x.entries.filter((e) => e.kind === "note" && mayAsk(byId.get(e.id))).map((e) => e.id));
		const tags = new Map();
		for (const id of has) for (const t of new Set(tagsOf(byId.get(id)))) tags.set(t, (tags.get(t) || 0) + 1);
		return { id: x.id, has, tags, about: x.about?.tag?.toLowerCase() };
	});
	const homes = {};
	for (const n of cards) {
		const tags = tagsOf(n);
		const close = near(n).slice(0, NEAREST);
		let best = 0;
		for (const p of places) {
			const shared = Math.max(0, ...tags.map((t) => p.tags.get(t) || 0));
			const inside = close.filter((c) => p.has.has(c.note.id));
			const score = (p.about && tags.includes(p.about) ? 3 : 0) + (shared >= 2 && shared >= p.has.size / 2 ? 1 + shared / p.has.size : 0) + (inside.length >= 2 ? inside.reduce((sum, c) => sum + c.s, 0) / 100 : 0);
			if (score > best) [best, homes[n.id]] = [score, p.id];
		}
	}
	return homes;
}
