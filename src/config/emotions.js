// The feelings a card can bring up, in four colors by energy and how pleasant
// they are (the mood meter). Gemini picks a card's top few from these
// (api/summarize.js); the search finds cards by them ("mood:blue",
// "mood:nostalgic", or just the word), and Same Space reads them.
// No DOM, so the server and the tests can use it.

export const MOODS = {
	yellow: {
		label: "High energy, pleasant",
		words: ["Absorbed", "Accomplished", "Adoring", "Alert", "Alive", "Amazed", "Amused", "Attentive", "Awe", "Buoyant", "Challenged", "Chatty", "Cheerful", "Competent", "Confident", "Curious", "Delighted", "Desire", "Determined", "Eager", "Ecstatic", "Elated", "Empowered", "Enchanted", "Encouraged", "Energized", "Engaged", "Engrossed", "Enjoyment", "Enraptured", "Enthralled", "Enthusiastic", "Euphoric", "Excited", "Exhilarated", "Fascinated", "Focused", "Glad", "Glowing", "Goofy", "Happy", "Hopeful", "In love", "Infatuated", "Inspired", "Interested", "Joyful", "Motivated", "Optimistic", "Overjoyed", "Playful", "Pleasant", "Pleased", "Productive", "Proud", "Reinvigorated", "Romantic", "Silly", "Stoked", "Successful", "Surprised", "Talkative", "Thrilled", "Upbeat", "Wishful"],
	},
	green: {
		label: "Low energy, pleasant",
		words: ["Accepted", "Affectionate", "Appreciated", "At ease", "Balanced", "Blessed", "Blissful", "Calm", "Carefree", "Chill", "Clear", "Comfortable", "Compassionate", "Connected", "Contemplative", "Content", "Copacetic", "Empathetic", "Even-tempered", "Fulfilled", "Good", "Grateful", "Grounded", "Heard", "Imperturbable", "Included", "Loved", "Loving", "Mellow", "Moved", "Ok", "Peaceful", "Pensive", "Poised", "Present", "Protective", "Refreshed", "Rejuvenated", "Relaxed", "Relieved", "Resigned calm", "Respected", "Reverent", "Safe", "Satisfied", "Secure", "Sensual", "Serene", "Stable", "Supported", "Sympathetic", "Tenderness", "Thankful", "Thoughtful", "Touched", "Tranquil", "Unbothered", "Understood", "Validated", "Valued", "Whole", "Zen"],
	},
	blue: {
		label: "Low energy, unpleasant",
		words: ["Abandon", "Abused", "Alienated", "Apathetic", "Ashamed", "Avoidant", "Bereft", "Bereaved", "Betrayed", "Bittersweet", "Bleh", "Blue", "Bored", "Brooding", "Burdened", "Burned out", "Cancelled", "Crushed", "Dead inside", "Defeated", "Deficient", "Dejected", "Depress", "Desolate", "Despair", "Disappointed", "Disconnected", "Discontented", "Discouraged", "Disenchanted", "Disengaged", "Disgraced", "Disgruntled", "Disgusted", "Disheartened", "Disillusioned", "Dispirited", "Disrespected", "Dissatisfied", "Down", "Empty", "Excluded", "Exhausted", "Fatigued", "Forlorn", "Fragile", "Gaslit", "Ghosted", "Glum", "Grief", "Groggy", "Guilty", "Heartbroken", "Helpless", "Hesitant", "Hollow", "Homesick", "Hopeless", "Humiliated", "Hurting", "Icky", "Inadequate", "Incompetent", "Indifferent", "Insecure", "Invalidated", "Isolated", "Jilted", "Judged", "Lazy", "Letdown", "Lonely", "Longing", "Lost", "Lovesick", "Malaised", "Meh", "Melancholic", "Minimized", "Miserable", "Morose", "Neglected", "Nostalgic", "Numb", "Painful", "Pathetic", "Pessimistic", "Poopy", "Regretful", "Rejected", "Remorseful", "Resentful", "Resigned", "Sad", "Solemn", "Sorrowful", "Spent", "Stuck", "Suffocated", "Sullen", "Tired", "Trapped", "Turned off", "Unappreciated", "Uncomfortable", "Undervalued", "Unhappy", "Unmotivated", "Unseen", "Vulnerable", "Weary", "Welp", "Wistful", "Worthless"],
	},
	red: {
		label: "High energy, unpleasant",
		words: ["Abashed", "Afraid", "Agitated", "Alarmed", "Ambivalent", "Angry", "Anguished", "Annoyed", "Anxious", "Apprehensive", "Astonished", "Concerned", "Conflicted", "Confused", "Contempt", "Dazed", "Discombobulated", "Discomfort", "Displeased", "Distracted", "Distressed", "Dread", "Dumbfounded", "Dysregulated", "Embarrassed", "Enraged", "Envious", "Exasperated", "Flabbergasted", "Fomo", "Foolish", "Frazzled", "Frightened", "Frozen", "Frustrated", "Furious", "Grumpy", "Hate", "Horrified", "Hyper", "Impassioned", "Indecisive", "Indignant", "Irate", "Irked", "Irritable", "Jealous", "Jittery", "Livid", "Mad", "Nauseated", "Nervous", "Obsessed", "Overwhelmed", "Panicked", "Passionate", "Peeved", "Pissed", "Pressured", "Repulsed", "Restless", "Rushed", "Scared", "Scorn", "Shocked", "Spiteful", "Startled", "Strained", "Stressed", "Stunned", "Taken aback", "Tense", "Terrified", "Triggered", "Troubled", "Uncertain", "Uneasy", "Unstable", "Upset", "Vengeful", "Worried"],
	},
};

// Groups across the colors, for the search: energy (high or low) and how pleasant.
// "mood:pleasant" finds yellow and green; "mood:high" yellow and red; and so on.
export const MOOD_GROUPS = {
	pleasant: { label: "Pleasant", colors: ["yellow", "green"], says: "pleasant feelings, high or low energy" },
	unpleasant: { label: "Unpleasant", colors: ["blue", "red"], says: "unpleasant feelings, high or low energy" },
	high: { label: "High energy", colors: ["yellow", "red"], says: "high energy, pleasant or unpleasant" },
	low: { label: "Low energy", colors: ["green", "blue"], says: "low energy, pleasant or unpleasant" },
};

/**
 * What a search chip's mood means, for its explanation: a color, a group, or
 * one feeling ("angry", "awe"). Returns { title, text } or null for no mood.
 */
export function moodExplained(key) {
	const word = String(key || "").toLowerCase().replace(/-/g, " ");
	if (MOODS[word]) {
		const m = MOODS[word];
		const sample = m.words.slice(0, 8).join(", ");
		return { title: `${word[0].toUpperCase()}${word.slice(1)}`, text: `${m.label}. Cards whose top feelings are in this color, such as ${sample}.` };
	}
	if (MOOD_GROUPS[word]) {
		const g = MOOD_GROUPS[word];
		const parts = g.colors.map((c) => `${c[0].toUpperCase()}${c.slice(1)} (${MOODS[c].label.toLowerCase()})`).join(" and ");
		return { title: g.label, text: `Groups two colors: ${parts}. Cards whose top feelings are in either one show up.` };
	}
	const feeling = emotionNamed(word);
	if (!feeling) return null;
	const color = moodOf(feeling);
	const cap = `${feeling[0].toUpperCase()}${feeling.slice(1)}`;
	return { title: cap, text: `A feeling in the ${color} color (${MOODS[color].label.toLowerCase()}). Cards whose top feelings include ${feeling} show up.` };
}

/** How many emotions a card keeps, top first. */
export const MAX_EMOTIONS = 3;

// Each emotion, lowercase, to its color. A word is in one color only.
const COLOR_OF = new Map();
for (const [color, { words }] of Object.entries(MOODS)) for (const w of words) COLOR_OF.set(w.toLowerCase(), color);

/** The emotion as kept on a card (lowercase, one space), or "" when it isn't on the list. */
export function emotionNamed(word) {
	const w = typeof word === "string" ? word.toLowerCase().replace(/[\s_]+/g, " ").trim() : "";
	return COLOR_OF.has(w) ? w : "";
}

/** The color ("yellow", "green", "blue" or "red") an emotion is in, or "". */
export function moodOf(word) {
	return COLOR_OF.get(emotionNamed(word)) || "";
}

/** Up to MAX_EMOTIONS emotions from the list, each once, in the order given. */
export function cleanEmotions(list) {
	const out = [];
	for (const w of Array.isArray(list) ? list : []) {
		const e = emotionNamed(w);
		if (e && !out.includes(e)) out.push(e);
		if (out.length >= MAX_EMOTIONS) break;
	}
	return out;
}
