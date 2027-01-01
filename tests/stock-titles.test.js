// Titles sites write when they have no name for a thing, and the AI's in their place.
// Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { realTitle, titleAfterAi } from "../src/models/stock-titles.js";

test("stock lines are no title", () => {
	for (const t of ["Take a look! 📌", "Check out this Pin from Kyle Angelo", "Pinterest carousel", "Pin by Ana on Poster", "image", " "]) assert.equal(realTitle(t), "", t);
	for (const t of ["Sony ad campaign", "Check your posture", "Pinterest marketing in 2027"]) assert.equal(realTitle(t), t);
});

test("the AI's title takes the place of the link's own, never of one typed by hand", () => {
	const note = (title, link) => ({ title, article: { title: link } });
	assert.equal(titleAfterAi(note("Ralf Fotos", "Ralf Fotos"), "Mountain Cake"), "Mountain Cake");
	assert.equal(titleAfterAi(note("Check out this Pin from Kyle", "Two Triangles"), "One-Sided Views"), "One-Sided Views");
	assert.equal(titleAfterAi(note("My moodboard", "Ralf Fotos"), "Mountain Cake"), "My moodboard");
	assert.equal(titleAfterAi(note("Ralf Fotos", "Ralf Fotos"), undefined), "Ralf Fotos");
});
