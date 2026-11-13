import assert from "node:assert/strict";
import test from "node:test";
import { searchIcons } from "../src/models/icon-search.js";

const names = ["house", "house-plug", "home", "warehouse", "heart", "heart-handshake", "arrow-up", "arrow-up-right", "arrow-down", "mail"];
const tags = { house: "home living building residence", "house-plug": "electricity power", heart: "love like favorite", mail: "email message letter", "arrow-up": "direction top" };

test("a name word comes before a name part, and both before a tag", () => {
	// "house": the icon itself, then names with the word, then a name that holds it.
	assert.deepEqual(searchIcons(names, tags, "house"), ["house", "house-plug", "warehouse"]);
});

test("a tag finds the icon, after the names that say it", () => {
	// "home" is a name (home), and a tag of house.
	assert.deepEqual(searchIcons(names, tags, "home"), ["home", "house"]);
	assert.deepEqual(searchIcons(names, tags, "love"), ["heart"]);
	assert.deepEqual(searchIcons(names, tags, "email"), ["mail"]);
});

test("every word has to fit, in the name or the tags, in any order", () => {
	assert.deepEqual(searchIcons(names, tags, "arrow up"), ["arrow-up", "arrow-up-right"]);
	assert.deepEqual(searchIcons(names, tags, "up arrow"), ["arrow-up", "arrow-up-right"]);
	assert.deepEqual(searchIcons(names, tags, "arrow top"), ["arrow-up"]);
	assert.deepEqual(searchIcons(names, tags, "arrow nothing"), []);
});

test("a tag word, exactly, comes before one hidden inside another name", () => {
	const list = ["clover", "heart", "glove"];
	assert.deepEqual(searchIcons(list, { heart: "love like" }, "love"), ["heart", "glove", "clover"]);
});

test("the start of a tag word finds it, and with no tags it still searches names", () => {
	assert.deepEqual(searchIcons(names, tags, "resid"), ["house"]);
	assert.deepEqual(searchIcons(names, null, "heart"), ["heart", "heart-handshake"]);
	assert.deepEqual(searchIcons(names, null, ""), names);
	assert.equal(searchIcons(names, tags, "", 3).length, 3);
});
