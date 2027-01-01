// Atmosphere already kept on a card: supplied vibe words and feelings.
// These are cues for discovery, not a claim about the person's mental state.
const FAMILIES = {
	calm: ["calm", "peaceful", "serene", "quiet", "gentle", "tranquil", "relaxed", "meditative", "slow", "mellow", "zen"],
	cozy: ["cozy", "cosy", "warm", "intimate", "comforting", "comfortable", "homely", "tender"],
	nostalgic: ["nostalgic", "wistful", "melancholic", "retro", "vintage", "bittersweet", "longing"],
	playful: ["playful", "energetic", "vibrant", "dynamic", "electric", "upbeat", "joyful", "excited"],
	dreamy: ["dreamy", "ethereal", "cosmic", "magical", "surreal", "enchanted", "awe"],
	brooding: ["brooding", "haunting", "eerie", "gloomy", "tense", "dark", "somber", "solemn"],
};
const groups = new Map(Object.entries(FAMILIES).flatMap(([family, words]) => words.map(word => [word, family])));
const FILLER = new Set(["a", "an", "and", "as", "at", "be", "by", "for", "from", "in", "is", "it", "of", "on", "or", "the", "to", "with", "feeling", "feelings", "vibe", "mood", "atmosphere", "sense", "hint", "hints", "touch", "tone"]);

export function moodCues(words) {
	const out = new Set();
	for (const text of words || []) {
		const phrase = String(text).toLowerCase();
		// A negated cue is unknown, rather than evidence for its opposite.
		if (/\b(?:not|without|no longer)\b/.test(phrase)) continue;
		for (const word of phrase.match(/[\p{L}]+/gu) || []) if (!FILLER.has(word)) out.add(groups.get(word) || word);
	}
	return [...out].slice(0, 20);
}

export function sharedMood(a, b) {
	// At most 20 cues each: looking along them is quicker than building a Set for every pair of cards.
	return b ? (a || []).filter(cue => b.includes(cue)) : [];
}

/** Missing mood is unknown. Independent shared cues strengthen the match. */
export function moodScore(a, b) {
	if (!a?.length || !b?.length) return 255;
	const shared = sharedMood(a, b).length;
	return shared ? Math.min(1, 0.55 + 0.2 * shared) * (shared / Math.min(a.length, b.length)) : 0;
}

export const MOOD_PHRASES = { calm: "A calm, gentle atmosphere", cozy: "A warm, cozy feeling", nostalgic: "A nostalgic feeling", playful: "A playful, lively energy", dreamy: "A dreamy atmosphere", brooding: "A dark, reflective atmosphere" };
