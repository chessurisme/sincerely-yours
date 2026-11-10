// The Drive backup's volumes: which card goes in which, and what makes one change.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assignVolumes, listMap, normalizeVolumeList, roman, VOLUME_SIZE, volumeFile, volumeJson, volumeMap, volumeName, volumeNumber, volumeRev } from "../src/models/volumes.js";

const note = (i, extra = {}) => ({ id: `n${String(i).padStart(4, "0")}`, title: `Card ${i}`, body: "words", createdAt: new Date(Date.UTC(2025, 0, 1) + i * 3600000).toISOString(), updatedAt: "2025-01-01T00:00:00.000Z", ...extra });
const many = (count, from = 0) => Array.from({ length: count }, (_, i) => note(from + i));
const sizes = (v) => [...v].map(([n, notes]) => `${n}:${notes.length}`).join(" ");

test("names and file names", () => {
	assert.equal(roman(1), "I");
	assert.equal(roman(4), "IV");
	assert.equal(roman(49), "XLIX");
	assert.equal(volumeName(12), "Volume XII");
	assert.equal(volumeFile(7), "sincerely-yours-volume-0007.json");
	assert.equal(volumeNumber("sincerely-yours-volume-0007.json"), 7);
	assert.equal(volumeNumber("sincerely-yours-backup.json"), 0);
});

test("cards are dealt fifty to a volume, in the order saved", () => {
	const v = assignVolumes(many(120));
	assert.equal(sizes(v), `1:${VOLUME_SIZE} 2:${VOLUME_SIZE} 3:20`);
	assert.equal(v.get(1)[0].id, "n0000");
	assert.equal(v.get(3)[19].id, "n0119");
});

test("a card stays in its volume, and new cards go in the last one", () => {
	const first = assignVolumes(many(70));
	const known = volumeMap(first);
	// One more card: only the last volume grows.
	const next = assignVolumes([...many(70), note(70)], known);
	assert.equal(sizes(next), "1:50 2:21");
	assert.equal(volumeRev(next.get(1)), volumeRev(first.get(1)));
	assert.notEqual(volumeRev(next.get(2)), volumeRev(first.get(2)));
});

test("a delete leaves a space; nothing after it moves", () => {
	const all = many(120);
	const known = volumeMap(assignVolumes(all));
	const less = all.filter((n) => n.id !== "n0010");
	const v = assignVolumes(less, known);
	assert.equal(sizes(v), "1:49 2:50 3:20");
	// A new card goes at the end, not into the space.
	const more = assignVolumes([...less, note(120)], known);
	assert.equal(sizes(more), "1:49 2:50 3:21");
});

test("too many spaces: the cards are dealt out afresh", () => {
	const all = many(400);
	const known = volumeMap(assignVolumes(all));
	// Nine in ten cards gone: eight volumes hold what fits in one.
	const few = all.filter((_, i) => i % 10 === 0);
	assert.equal(sizes(assignVolumes(few, known)), "1:40");
});

test("an emptied volume is left out, and a full one takes no more than fifty", () => {
	const all = many(60);
	const known = volumeMap(assignVolumes(all));
	const v = assignVolumes(all.slice(50), known);
	assert.equal(sizes(v), "2:10");
	// Two devices each put new cards in the same volume: the overflow moves on.
	const crowded = Object.fromEntries(many(60).map((n) => [n.id, 1]));
	assert.equal(sizes(assignVolumes(many(60), crowded)), "1:50 2:10");
});

test("a volume's fingerprint follows its cards", () => {
	const a = many(3);
	const rev = volumeRev(a);
	assert.equal(volumeRev(many(3)), rev);
	assert.notEqual(volumeRev([a[0], { ...a[1], body: "other words", updatedAt: "2025-02-02T00:00:00.000Z" }, a[2]]), rev);
	assert.notEqual(volumeRev(a.slice(0, 2)), rev);
	// The same card written out in another order is the same card.
	const { title, ...rest } = a[1];
	assert.equal(volumeRev([a[0], { ...rest, title }, a[2]]), rev);
});

test("a volume's file reads back as its cards", () => {
	const a = many(2);
	const data = JSON.parse(volumeJson("sincerely-yours", 3, a));
	assert.equal(data.kind, "volume");
	assert.equal(data.n, 3);
	assert.deepEqual(data.notes, a);
});

test("Drive's list of volumes is read with care", () => {
	assert.equal(normalizeVolumeList(undefined), null);
	const list = normalizeVolumeList([{ n: 2, ids: ["b", 5], rev: "x" }, { n: 1, ids: ["a"] }, { n: 1, ids: ["dup"] }, { n: 0, ids: [] }, null]);
	assert.deepEqual(list, [
		{ n: 1, ids: ["a"], rev: "", bytes: 0 },
		{ n: 2, ids: ["b"], rev: "x", bytes: 0 },
	]);
	assert.deepEqual(listMap(list), { a: 1, b: 2 });
});
