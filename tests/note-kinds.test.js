// Notes that become a code, table, contact or countdown card, and the
// ordinary notes that must not.
import assert from "node:assert/strict";
import { test } from "node:test";
import { contactVcard, countdownTo, parseCodeNote, parseContactNote, parseCountdownNote, parseTableNote } from "../src/utils/note-kinds.js";
import { cardType } from "../src/models/note.js";

const now = new Date(2026, 10, 10, 9);

test("a note that is one fenced block is code", () => {
	assert.deepEqual(parseCodeNote("```js\nconst a = 1;\nconsole.log(a);\n```"), { lang: "js", code: "const a = 1;\nconsole.log(a);" });
	assert.deepEqual(parseCodeNote("~~~\nplain\n~~~\n"), { lang: "", code: "plain" });
	assert.equal(parseCodeNote("Look at this:\n```js\nx\n```"), null);
	assert.equal(parseCodeNote("```js\na\n```\n\n```py\nb\n```"), null);
	assert.equal(parseCodeNote("```\n```"), null);
	assert.equal(parseCodeNote("just words"), null);
});

test("a note that is mostly a table is a table", () => {
	const t = parseTableNote("| Item | Price |\n| --- | ---: |\n| Milk | 80 |\n| Eggs | 120 |");
	assert.deepEqual(t.head, ["Item", "Price"]);
	assert.deepEqual(t.rows, [["Milk", "80"], ["Eggs", "120"]]);
	// A title line over it is fine; a long note with a small table in it is not.
	assert.ok(parseTableNote("Groceries\n\n| Item | Price |\n|---|---|\n| Milk | 80 |"));
	assert.equal(parseTableNote("One\nTwo\nThree\nFour\nFive\n| a | b |\n|---|---|\n| 1 | 2 |"), null);
	assert.equal(parseTableNote("a | b"), null);
	assert.equal(parseTableNote("---\nnot a table"), null);
});

test("a name with a phone or an email is a contact", () => {
	const c = parseContactNote("Ana Cruz\n+63 917 123 4567\nana@example.com\nCompany: Canva");
	assert.deepEqual(c, { name: "Ana Cruz", phones: ["+63 917 123 4567"], emails: ["ana@example.com"], more: [{ label: "Company", value: "Canva" }] });
	assert.deepEqual(parseContactNote("Dr. Jose Rizal Jr.\nPhone: (02) 8123-4567").phones, ["(02) 8123-4567"]);
	// As the editor saves it, with its backslashes.
	assert.deepEqual(parseContactNote("Ana Cruz\nana\\@example.com").emails, ["ana@example.com"]);
});

test("ordinary notes are not contacts", () => {
	for (const md of [
		"Call mom\n09171234567 is her new number, save it",
		"Ana Cruz",
		"Meeting notes\nTime: 3pm\nana@example.com",
		"Ideas for the trip.\n+63 917 123 4567",
		"Ana Cruz\nShe said to email her at ana@example.com tomorrow",
		"Buy milk\n2026-11-20",
		"Ana Cruz\n12345",
		"Password\nwifi: 12345678",
	])
		assert.equal(parseContactNote(md), null, md);
});

test("a contact as a vCard", () => {
	const v = contactVcard({ name: "Ana Maria Cruz", phones: ["+63 917 123 4567"], emails: ["ana@example.com"], more: [{ label: "Company", value: "Canva" }] });
	assert.match(v, /^BEGIN:VCARD\r\nVERSION:3\.0\r\nN:Cruz;Ana Maria;;;\r\nFN:Ana Maria Cruz\r\nTEL;TYPE=CELL:\+639171234567\r\nEMAIL:ana@example\.com\r\nORG:Canva\r\nEND:VCARD$/);
});

test("a name and a date is a countdown", () => {
	assert.deepEqual(parseCountdownNote("Trip to Baguio — Dec 20", now), { name: "Trip to Baguio", date: "2026-12-20" });
	assert.deepEqual(parseCountdownNote("Mom's birthday 2027-03-14", now), { name: "Mom's birthday", date: "2027-03-14" });
	assert.deepEqual(parseCountdownNote("Wedding: 5 June 2027", now), { name: "Wedding", date: "2027-06-05" });
	// No year, and long past this year: next year's.
	assert.deepEqual(parseCountdownNote("Anniversary - Feb 14", now), { name: "Anniversary", date: "2027-02-14" });
	// Just past: still this year's ("3 days ago").
	assert.deepEqual(parseCountdownNote("Launch, Nov 7th", now), { name: "Launch", date: "2026-11-07" });
	assert.deepEqual(parseCountdownNote("Trip to Baguio \\- Dec 20", now).name, "Trip to Baguio");
});

test("ordinary notes are not countdowns", () => {
	for (const md of ["Dec 20", "2026-12-20", "I went there. It was Dec 20", "Trip to Baguio — Dec 20\nPack bags", "Remember the thing we said in the long meeting about the budget on Dec 20", "Trip on Feb 30", "Call Ana 09171234567", "Chapter 12"])
		assert.equal(parseCountdownNote(md, now), null, md);
});

test("how far a day is", () => {
	assert.deepEqual(countdownTo("2026-11-22", now), { days: 12, big: "12 days", past: false });
	assert.equal(countdownTo("2026-11-10", now).big, "Today");
	assert.deepEqual(countdownTo("2026-11-07", now), { days: -3, big: "3 days ago", past: true });
});

test("each is its own kind of card, and other notes are still notes", () => {
	const note = (body) => ({ id: "x", body, title: "", createdAt: "2026-01-01T00:00:00.000Z" });
	assert.equal(cardType(note("```js\nlet a;\n```")), "code");
	assert.equal(cardType(note("| a | b |\n|---|---|\n| 1 | 2 |")), "table");
	assert.equal(cardType(note("Ana Cruz\nana@example.com")), "contact");
	assert.equal(cardType(note("Trip to Baguio — 2027-12-20")), "countdown");
	assert.equal(cardType(note("A plain thought about Dec 20.")), "note");
	assert.equal(cardType(note("- [ ] milk\n- [ ] eggs")), "checklist");
});

test("cards are counted by kind, most first", async () => {
	const { cardTypeCounts } = await import("../src/models/note.js");
	const notes = [
		{ id: "a", body: "Just a few words." },
		{ id: "b", body: "More words here." },
		{ id: "c", body: "```js\nx\n```" },
	];
	const counts = cardTypeCounts(notes);
	assert.equal(counts.reduce((sum, [, n]) => sum + n, 0), 3);
	assert.deepEqual(counts[counts.length - 1], ["code", 1]);
	assert.equal(counts[0][1], 2);
	assert.deepEqual(cardTypeCounts([]), []);
});
