// Why two cards are near each other, in a few words: under each card in Same
// Space, and on a star's card in its map.
import { PRIVATE_TAGS } from "./private-cards.js";
import { MOOD_PHRASES, sharedMood } from "./space-mood.js";
import { entryWhy } from "./space-score.js";
import { cardMoodCues, dayNumber } from "./space.js";
import { state } from "./state.js";

const WORDS = { meaning: "Similar ideas", look: "Similar look", color: "Shared colors", tags: "Shared tags", box: "Same Index", links: "Linked", time: "Saved around the same time" };

/** The strongest one or two reasons, named where there is a name to give ("Both tagged tea"). `e`: b's entry on a's list. */
export function whyWords(e, a, b, mix) {
	const say = (key) => {
		if (key === "tags") {
			const tag = (a.tags || []).find((t) => (b.tags || []).includes(t) && !PRIVATE_TAGS.includes(t.toLowerCase()));
			if (tag) return `Both tagged ${tag}`;
		}
		if (key === "box") {
			const holds = (x, n) => x.entries.some((i) => i.kind === "note" && i.id === n.id);
			const index = state.indexes.find((x) => holds(x, a) && holds(x, b));
			if (index) return `Both in ${index.name}`;
		}
		if (key === "mood") {
			const [cue] = sharedMood(cardMoodCues(a), cardMoodCues(b));
			return cue ? MOOD_PHRASES[cue] || `Shared feeling: ${cue}` : "Similar atmosphere";
		}
		return WORDS[key];
	};
	const reasons = e?.parts ? entryWhy(e, mix).map(say) : [];
	return reasons.length ? reasons.join(" · ") : "Loosely related";
}

const YEAR = 365.25;

/** What makes a surprise one: how long apart the two were saved, or that it is another kind of card. */
export function surpriseWords(a, b) {
	const days = Math.abs(dayNumber(a) - dayNumber(b));
	if (!(days >= 180)) return "Surprise · Similar idea, different kind of card";
	const years = Math.floor(days / YEAR);
	const months = Math.min(11, Math.round(days / (YEAR / 12)));
	return `Surprise · Similar idea, ${years < 1 ? `${months} months` : years === 1 ? "a year" : `${years} years`} apart`;
}
