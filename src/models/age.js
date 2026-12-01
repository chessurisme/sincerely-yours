// The age check before Google sign-in (COPPA, the US Children's Online
// Privacy Protection Act): someone under 13 may not sign in, so nothing about
// them leaves this device. The question is asked neutrally (month and year of
// birth, never "are you 13?"), and only the answer's outcome is kept, never
// the birth date. controllers/age-check.js asks it.

/** The youngest age that may sign in. */
export const MIN_AGE = 13;

/** The setting that holds the outcome on this device: "ok" or "under". Never synced. */
export const AGE_KEY = "ageCheck";

/**
 * Whole years from a birth month (1–12) and year to `now`. Born in the
 * current month counts as having had the birthday (the day isn't asked).
 * Returns null for an answer that can't be a birth date.
 */
export function ageFrom({ month, year }, now = new Date()) {
	const m = Number(month);
	const y = Number(year);
	if (!Number.isInteger(m) || !Number.isInteger(y) || m < 1 || m > 12) return null;
	const thisYear = now.getFullYear();
	const thisMonth = now.getMonth() + 1;
	if (y > thisYear || (y === thisYear && m > thisMonth) || y < thisYear - 130) return null;
	return thisYear - y - (thisMonth < m ? 1 : 0);
}

/** "ok" when old enough to sign in, "under" when not, null for no answer. */
export function ageOutcome(answer, now = new Date()) {
	const age = ageFrom(answer, now);
	if (age === null) return null;
	return age >= MIN_AGE ? "ok" : "under";
}

/** The years offered, newest first: this year back to 100 years ago. */
export function birthYears(now = new Date()) {
	const y = now.getFullYear();
	return Array.from({ length: 101 }, (_, i) => y - i);
}

/**
 * Whether a person's own pictures may go to the AI (Send to AI, naming a
 * shared picture, a picture card's summary). A child's photo is personal
 * information, and anything collected about a person waits for the check:
 * signed in, and the check said "ok". Public pages' words don't need it.
 */
export function mayShareWithAi({ signedIn, age } = {}) {
	return signedIn === true && age === "ok";
}
