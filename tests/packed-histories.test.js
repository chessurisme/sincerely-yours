// Histories from before photos were kept once are made small without an edit: on the
// device as it opens, and on Drive (wiki: editor, "Photos in a card").
import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/models/db.js";
import { normalizeNotes } from "../src/models/note-schema.js";
import { state } from "../src/models/state.js";
import { packNote, wholeBody } from "../src/models/version-pictures.js";
import { volumeBlob, volumeJson } from "../src/models/volumes.js";
import { readVolumeText } from "../src/services/volume-read-core.js";
import { volumeDigest } from "../src/services/volume-digest.js";
import { fakeDrive } from "./helpers/drive.js";

const AT = "2026-01-01T00:00:00.000Z";
const photo = (letter) => `![](data:image/jpeg;base64,/9j/${letter.repeat(6000)}==)`;
const texts = [`Two ${photo("A")}`, `One ${photo("A")} ${photo("B")}`, `Nought ${photo("B")}`];
const card = (id, more = {}) => ({ id, title: "Board", body: `Now ${photo("A")}`, createdAt: AT, updatedAt: AT, dayKey: "2026-01-01", ...more });
/** A card as the app used to save it: every photo again in every version. */
const heavy = (id) => card(id, { versions: texts.map((body) => ({ title: "Board", body, savedAt: AT })) });
const count = (n, letter) => JSON.stringify(n).split(letter.repeat(6000)).length - 1;

test("opening the app makes old histories small once, and loses nothing", async () => {
	await db.wipe();
	await db.putRows("notes", [heavy("big"), ...Array.from({ length: 60 }, (_, i) => card(`c${String(i).padStart(2, "0")}`))]);
	await db.putRows("settings", [{ key: "trash", value: [{ trashedAt: AT, note: heavy("binned") }] }]);
	assert.equal(await db.packHistories(), 1);
	const notes = await db.allNotes();
	assert.equal(notes.length, 61, "every card is read, a few at a time");
	const big = notes.find((n) => n.id === "big");
	const [binned] = await db.getSetting("trash");
	for (const n of [big, binned.note]) {
		assert.equal(count(n, "A"), 1);
		assert.equal(count(n, "B"), 1, "a photo no longer on the card is still whole in its history");
		assert.deepEqual(n.versions.map((v) => wholeBody(n, v)), texts);
	}
	assert.equal(big.updatedAt, AT);
	assert.equal(big.body, heavy("big").body);
	assert.equal(await db.getSetting("pendingBackup"), true, "Drive's copy gets small too");
	assert.deepEqual([...(await db.packedIds())], ["big"]);
	await db.setSetting("pendingBackup", false);
	assert.equal(await db.packHistories(), 0);
	assert.equal(await db.getSetting("pendingBackup"), false);
});

test("a device with nothing to make small has nothing to send", async () => {
	await db.wipe();
	await db.putRows("notes", [card("a")]);
	assert.equal(await db.packHistories(), 0);
	assert.equal(await db.getSetting("pendingBackup", false), false);
});

test("a heavy copy from Drive or a backup file comes in small, with the same digest either way", async () => {
	const [note] = normalizeNotes([heavy("big")]);
	assert.equal(count(note, "A"), 1);
	assert.deepEqual(note.versions.map((v) => wholeBody(note, v)), texts);
	assert.equal(packNote(note), note, "packed once is packed");
	assert.equal(await volumeDigest([heavy("big")]), await volumeDigest([note]));
	const read = (n) => readVolumeText(volumeJson("sincerely-yours", 1, [n]));
	assert.equal((await read(heavy("big"))).unpacked, true);
	assert.equal((await read(note)).unpacked, false);
	assert.equal(await volumeBlob("sincerely-yours", 1, [note, card("a")]).text(), volumeJson("sincerely-yours", 1, [note, card("a")]));
});

test("a sync after that doesn't fetch the heavy file, and asks for the small one to go up", async () => {
	const fixture = fakeDrive(), realFetch = globalThis.fetch;
	globalThis.localStorage = { getItem: () => "synthetic", setItem() {}, removeItem() {} };
	const fetched = [];
	globalThis.fetch = async (raw, init) => { if (String(raw).includes("alt=media")) fetched.push(String(raw)); return fixture.fetch(raw, init); };
	await db.wipe(); state.notes = []; state.trash = []; state.deleted = {};
	try {
		const writer = await import("../src/services/drive-sync.js?test=heavy-writer");
		await writer.pullRemote();
		await writer.pushBackup({ app: "sincerely-yours", version: 1, name: "Ada", notes: [heavy("big")], boxes: [], trash: [], deleted: {}, settings: {}, usage: {} });
		const volume = (await db.getSetting("volumeList"))[0];
		const volumeReads = () => fetched.filter((url) => url.includes(`/${volume.fileId}?`)).length;

		const cleared = await import("../src/services/drive-sync.js?test=heavy-new");
		const first = await cleared.pullRemote();
		assert.equal(volumeReads(), 1);
		assert.equal(first.unpacked, true);
		assert.equal(count(first.notes[0], "A"), 1);

		// This device's copy reads differently from the file, at the same time: as after packHistories.
		const mine = { ...first.notes[0], title: "Board, here" };
		state.notes = [mine];
		await db.putRows("settings", [{ key: "historiesPacked", value: { at: AT, ids: ["big"] } }]);
		const opened = await import("../src/services/drive-sync.js?test=heavy-packed");
		const remote = await opened.pullRemote();
		assert.equal(volumeReads(), 1, "not fetched again");
		assert.equal(remote.unpacked, true);
		assert.equal(remote.notes[0], mine);

		// Edited on another device since: another file, so it is read.
		await db.putRows("settings", [{ key: "historiesPacked", value: { at: AT, ids: [] } }]);
		const other = await import("../src/services/drive-sync.js?test=heavy-other");
		await other.pullRemote();
		assert.equal(volumeReads(), 2, "a card that wasn't packed here is always checked");
	} finally { globalThis.fetch = realFetch; }
});
