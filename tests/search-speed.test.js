import assert from "node:assert/strict";
import { test } from "node:test";
import { editDistance, lastSearchWasClose, prepareSearch, searchNotes } from "../src/models/search.js";

const at = "2026-01-01T00:00:00.000Z";
const note = (id, body, extra = {}) => ({ id, body, title: "", createdAt: at, updatedAt: at, dayKey: "2026-01-01", ...extra });
const ids = (list) => list.map((n) => n.id);

// The old way of counting slips, letter by letter, to check the quick one against.
function slowDistance(a, b) {
	const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i && j ? 0 : i + j)));
	for (let i = 1; i <= a.length; i++)
		for (let j = 1; j <= b.length; j++) {
			d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
		}
	return d[a.length][b.length];
}

let seed = 42;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const word = (letters = "abcde", min = 0, span = 9) => Array.from({ length: min + Math.floor(rnd() * span) }, () => letters[Math.floor(rnd() * letters.length)]).join("");

test("the quick slip count agrees with the slow one", () => {
	for (let k = 0; k < 5000; k++) {
		const a = word();
		const b = word();
		const slow = slowDistance(a, b);
		for (const max of [0, 1, 2]) {
			// Within `max`: the exact count. Past it: only that it's past.
			const quick = editDistance(a, b, max);
			if (slow <= max) assert.equal(quick, slow, `${a} / ${b} / ${max}`);
			else assert.ok(quick > max, `${a} / ${b} / ${max}`);
		}
	}
	// Long words (bigger than the kept rows) and empty ones.
	const long = "a".repeat(300);
	assert.equal(editDistance(long, `${long}b`), 1);
	assert.equal(editDistance("", ""), 0);
	assert.equal(editDistance("", "ab"), 2);
	assert.equal(editDistance("abc", ""), 3);
	assert.equal(editDistance("ab", "ba"), 1);
});

test("close matches find the same notes as checking every note's words", () => {
	const notes = Array.from({ length: 120 }, (_, i) => note(`n${i}`, Array.from({ length: 12 }, () => word("abcdef", 2, 8)).join(" ")));
	// The old close match: every word of every note, one note at a time.
	const slowClose = (q) =>
		notes.filter((n) =>
			q.split(" ").every((w) => {
				const text = `n${n.id}\n${n.body}`.toLowerCase();
				if (text.includes(w)) return true;
				const max = w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0;
				if (!max) return false;
				const own = new Set(text.match(/[\p{L}\p{N}]+/gu));
				return [...own].some((x) => slowDistance(w, x) <= max || (x.length > w.length && slowDistance(w, x.slice(0, w.length)) <= max));
			}),
		);
	let closeSeen = 0;
	for (let k = 0; k < 300; k++) {
		const q = Array.from({ length: 1 + Math.floor(rnd() * 2) }, () => word("abcdefg", 4, 6)).join(" ");
		const found = ids(searchNotes(notes, q));
		if (lastSearchWasClose()) {
			closeSeen++;
			assert.deepEqual(found, ids(slowClose(q)), q);
		}
	}
	assert.ok(closeSeen > 20, "enough searches were close matches");
});

test("a note changed is searched as it now is", () => {
	let notes = [note("a", "apple pie"), note("b", "mountain trip")];
	assert.deepEqual(ids(searchNotes(notes, "bananna")), []);
	// Same length of list, one note swapped for its new copy.
	notes = [notes[0], note("b", "banana bread")];
	assert.deepEqual(ids(searchNotes(notes, "bananna")), ["b"]);
	assert.equal(lastSearchWasClose(), true);
	// And changed back: the old word is gone.
	notes = [notes[0], note("b", "mountain trip")];
	assert.deepEqual(ids(searchNotes(notes, "bananna")), []);
	// A note added to the same list.
	notes.push(note("c", "banana split"));
	assert.deepEqual(ids(searchNotes(notes, "bananna")), ["c"]);
});

test("odd notes and odd searches don't break close matches", () => {
	const notes = [note("a", ""), note("b", "Café crème brûlée"), note("c", "日本語のノート"), note("d", "x".repeat(5000)), note("e", "pictures", { pictureText: "handwritten grocery list" })];
	assert.deepEqual(ids(searchNotes(notes, "creme")), ["b"]); // "crème" is one letter off
	assert.deepEqual(ids(searchNotes(notes, "crèmes")), ["b"]);
	assert.deepEqual(ids(searchNotes(notes, "grocerry")), ["e"]);
	assert.deepEqual(ids(searchNotes(notes, "日本語")), ["c"]);
	assert.deepEqual(ids(searchNotes(notes, "zzzzzzzz")), []);
	assert.deepEqual(ids(searchNotes(notes, "   ")).length, 5);
	assert.deepEqual(ids(searchNotes([], "anything")), []);
	// Short words are never forgiven, even beside a long one.
	assert.deepEqual(ids(searchNotes(notes, "grocerry xyz")), []);
});

test("getting ready a little at a time ends, and gives the same results", () => {
	const notes = Array.from({ length: 50 }, (_, i) => note(`n${i}`, `word${i} cobalt${i % 5}`));
	let turns = 0;
	// No time at all each turn: still one note further every turn.
	while (!prepareSearch(notes, () => 0)) assert.ok(++turns < 100, "it moves forward each turn");
	assert.ok(turns > 1);
	assert.equal(prepareSearch(notes), true);
	assert.deepEqual(ids(searchNotes(notes, "cobalx3")), ["n3", "n8", "n13", "n18", "n23", "n28", "n33", "n38", "n43", "n48"]);
});

test("typing a word nobody wrote stays quick", () => {
	const notes = Array.from({ length: 1500 }, (_, i) => note(`n${i}`, Array.from({ length: i % 50 ? 150 : 5000 }, () => word("abcdefghijklmnoprstuvwy", 3, 7)).join(" ")));
	prepareSearch(notes);
	let worst = 0;
	for (const q of ["q", "qq", "qqq", "qqqq", "qqqqz", "qqqqzz", "qqqqzzz", "qqqqzzzx"]) {
		const t = performance.now();
		assert.deepEqual(searchNotes(notes, q), []);
		worst = Math.max(worst, performance.now() - t);
	}
	if (process.env.PERFORMANCE_TESTS) assert.ok(worst < 100, `slowest key took ${Math.round(worst)}ms`);
});

test("an absent letter can still be a forgiven substitution", () => {
	const notes = [note("hello", "hello café")];
	prepareSearch(notes);
	assert.deepEqual(ids(searchNotes(notes, "zello")), ["hello"]);
	assert.deepEqual(ids(searchNotes(notes, "zzllo")), []);
	assert.deepEqual(ids(searchNotes(notes, "cafz")), ["hello"]);
});
