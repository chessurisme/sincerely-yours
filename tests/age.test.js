// The age check before Google sign-in (models/age.js, COPPA).
import { test } from "node:test";
import assert from "node:assert/strict";
import { AGE_KEY, ageFrom, ageOutcome, birthYears, mayShareWithAi } from "../src/models/age.js";
import { isSyncedKey } from "../src/models/synced-settings.js";

const now = new Date(2026, 11, 1); // 1 December 2026

test("age: whole years from a birth month and year", () => {
	assert.equal(ageFrom({ month: 12, year: 2013 }, now), 13, "a birthday this month counts");
	assert.equal(ageFrom({ month: 1, year: 2014 }, now), 12);
	assert.equal(ageFrom({ month: 11, year: 2013 }, now), 13);
	assert.equal(ageFrom({ month: 6, year: 1990 }, now), 36);
});

test("age: 13 and over may sign in; under 13 may not", () => {
	assert.equal(ageOutcome({ month: 12, year: 2013 }, now), "ok");
	assert.equal(ageOutcome({ month: 1, year: 2014 }, now), "under");
	assert.equal(ageOutcome({ month: 12, year: 2026 }, now), "under");
});

test("age: impossible answers are no answer", () => {
	for (const a of [{ month: 0, year: 2000 }, { month: 13, year: 2000 }, { month: 1, year: 2027 }, { month: 12, year: 1800 }, { month: "", year: "" }, {}]) assert.equal(ageOutcome(a, now), null, JSON.stringify(a));
});

test("age: the outcome stays on this device and the years go back a hundred", () => {
	assert.equal(isSyncedKey(AGE_KEY), false, "never synced to other devices");
	const years = birthYears(now);
	assert.equal(years[0], 2026);
	assert.equal(years.at(-1), 1926);
});

test("age: a person's own pictures go to the AI only once signed in and past the age check", () => {
	// A child's photo is personal information under COPPA; the app's rule is
	// that anything collected about a person waits for the check.
	assert.equal(mayShareWithAi({ signedIn: true, age: "ok" }), true);
	assert.equal(mayShareWithAi({ signedIn: false, age: "ok" }), false, "signed out");
	assert.equal(mayShareWithAi({ signedIn: true, age: null }), false, "never asked");
	assert.equal(mayShareWithAi({ signedIn: true, age: "under" }), false, "under 13");
	assert.equal(mayShareWithAi({}), false);
});
