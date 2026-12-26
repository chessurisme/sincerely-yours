import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/models/db.js";
import { state } from "../src/models/state.js";
import * as drive from "../src/services/google/drive.js";
import { fakeDrive } from "./helpers/drive.js";

const note = (id, body = id) => ({ id, body, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", dayKey: "2026-01-01" });
const payload = (notes) => ({ app: "sincerely-yours", version: 1, notes, boxes: [], trash: [], deleted: {}, settings: {}, usage: {} });

test("Drive generations and file reachability survive conflicts and failures", async (t) => {
	const fixture = fakeDrive(), realFetch = globalThis.fetch;
	globalThis.localStorage = { getItem: () => "synthetic", setItem() {}, removeItem() {} };
	globalThis.fetch = fixture.fetch;
	await db.wipe(); state.notes = []; state.trash = []; state.homeBackgrounds = []; state.remoteSeen = "";
	const client = await import("../src/services/drive-sync.js?test=integrity");
	try {
		await t.test("the first generation restores complete note volumes", async () => {
			await client.pullRemote(); await client.pushBackup(payload([note("a")]));
			const remote = await client.pullRemote({ always: true });
			assert.equal(remote.notes[0].body, "a"); assert.ok(remote.volumes[0].fileId);
		});
		await t.test("a stale manifest cannot overwrite a concurrent writer", async () => {
			await client.pullRemote({ always: true });
			const before = await drive.findBackup();
			const data = await drive.downloadBackup(before.id);
			await drive.uploadBackup(data, { expected: before });
			await assert.rejects(client.pushBackup(payload([note("b")])), (error) => error.code === 412);
			const remote = await client.pullRemote({ always: true });
			assert.deepEqual(remote.notes.map((n) => n.id), ["a"]);
			assert.ok(fixture.requests.some((r) => r.method === "PUT" && r.url.includes("/upload/drive/v2/") && r.headers["If-Match"]));
		});
		await t.test("a new generation never modifies a previously referenced volume", async () => {
			const old = (await client.pullRemote({ always: true })).volumes[0].fileId;
			const bytes = await fixture.files.get(old).blob.arrayBuffer();
			await client.pushBackup(payload([note("a", "Changed")]));
			assert.notEqual((await client.pullRemote({ always: true })).volumes[0].fileId, old);
			assert.deepEqual(await fixture.files.get(old).blob.arrayBuffer(), bytes);
		});
		await t.test("files in Trash are migrated/restorable and never collected", async () => {
			const file = fixture.add("sy-file-trash-file", new Blob(["keep these bytes"]), "2026-01-01T00:00:00.000Z");
			state.notes = []; state.trash = [{ trashedAt: new Date().toISOString(), note: { ...note("trash"), attachments: [{ id: "trash-file", name: "keep.txt", type: "text/plain" }] } }];
			await client.pushFiles();
			assert.ok(fixture.files.has(file.id));
			assert.ok([...fixture.files.values()].some((f) => f.name === "sy-file-trash-file~plain"));
			assert.equal(await (await db.getFile("trash-file")).blob.text(), "keep these bytes");
		});
		await t.test("a cold client reads attachment references even when modifiedTime is already known", async () => {
			const data = { ...payload([]), trash: state.trash };
			const files = await client.pushFiles(data);
			assert.equal(files.complete, true);
			await client.pushBackup(data, { fileRefs: files.refs });
			state.remoteSeen = (await drive.findBackup()).modifiedTime;
			const cold = await import("../src/services/drive-sync.js?test=cold-refs");
			await cold.pullRemote();
			const after = await cold.pushFiles(data);
			assert.deepEqual(after.refs, files.refs); assert.equal(after.changed, false);
		});
		await t.test("a file that is nowhere any more does not hold up the sync", async () => {
			const data = { ...payload([{ ...note("lost"), attachments: [{ id: "lost-file", name: "gone.png", type: "image/png" }] }]), trash: [] };
			const files = await client.pushFiles(data);
			assert.equal(files.complete, true);
			assert.equal(files.refs["lost-file"], undefined);
		});
		await t.test("one failed upload keeps the others, and a file already sent up is used again", async () => {
			const att = (id) => ({ id, name: `${id}.txt`, type: "text/plain" });
			await db.putFile({ id: "ok-file", name: "ok-file.txt", type: "text/plain", size: 2, blob: new Blob(["ok"]) });
			await db.putFile({ id: "bad-file", name: "bad-file.txt", type: "text/plain", size: 3, blob: new Blob(["bad"]) });
			const data = { ...payload([{ ...note("two"), attachments: [att("ok-file"), att("bad-file")] }]), trash: [] };
			const failing = async (raw, init = {}) => {
				if (init.method === "POST" && String(init.body || "").includes("sy-file-bad-file")) return new Response("{}", { status: 500 });
				return fixture.fetch(raw, init);
			};
			globalThis.fetch = failing;
			let first;
			try { first = await client.pushFiles(data); } finally { globalThis.fetch = fixture.fetch; }
			assert.equal(first.complete, false);
			assert.ok(first.refs["ok-file"]);
			const sent = [...fixture.files.values()].filter((f) => f.name === "sy-file-ok-file~plain").length;
			const second = await client.pushFiles(data);
			assert.equal(second.complete, true);
			assert.equal(second.refs["ok-file"].id, first.refs["ok-file"].id);
			assert.equal([...fixture.files.values()].filter((f) => f.name === "sy-file-ok-file~plain").length, sent);
		});
		await t.test("a write checks the backup as it is now, not the tag from minutes before", async () => {
			const pulled = await client.pullRemote();
			const file = fixture.files.get(pulled ? (await drive.findBackup()).id : null);
			// Drive gives the file a new tag without anything written (its metadata moved).
			file.version++;
			await client.pushBackup({ ...payload(pulled.notes), trash: pulled.trash }, { fileRefs: pulled.fileRefs });
			// A real write by someone else in between still stops it.
			const again = await client.pullRemote();
			file.version++; file.modifiedTime = new Date(Date.parse(file.modifiedTime) + 1000).toISOString();
			await assert.rejects(client.pushBackup({ ...payload(again.notes), trash: again.trash }, { fileRefs: again.fileRefs }), (error) => error.code === 412);
		});
		await t.test("a volume committed by another version of the app still reads", async () => {
			await client.pullRemote();
			await client.pushBackup(payload([note("other-version")]));
			const backup = await drive.findBackup();
			const manifest = JSON.parse(await drive.downloadBackup(backup.id));
			// As an older version wrote it: only the cleaned-up digest, worked out under rules this version doesn't share.
			manifest.volumes = manifest.volumes.map(({ sum, ...v }) => ({ ...v, digest: "0".repeat(64) }));
			await drive.uploadBackup(manifest, { expected: backup });
			const remote = await client.pullRemote();
			assert.deepEqual(remote.notes.map((n) => n.id), ["other-version"]);
		});
		await t.test("a volume file that is not what was committed stops the sync", async () => {
			await client.pullRemote();
			await client.pushBackup(payload([note("whole")]));
			const remote = await client.pullRemote();
			assert.match(remote.volumes[0].sum, /^[0-9a-f]{64}$/);
			const file = fixture.files.get(remote.volumes[0].fileId), real = file.blob;
			file.blob = new Blob([JSON.stringify({ app: "sincerely-yours", kind: "volume", n: remote.volumes[0].n, notes: [note("whole", "Swapped")] })]);
			// A device that hasn't read this file yet.
			const cold = await import("../src/services/drive-sync.js?test=cold-sum");
			try { await assert.rejects(cold.pullRemote(), /did not match its committed contents/); } finally { file.blob = real; }
		});
		await t.test("an edit does not download the volume it was in, and still sees Drive's copy of it", async () => {
			await client.pullRemote();
			await client.pushBackup(payload([note("mine", "Before")]));
			state.notes = [{ ...note("mine", "After"), updatedAt: "2026-01-02T00:00:00.000Z" }];
			const from = fixture.requests.length;
			const remote = await client.pullRemote();
			assert.equal(remote.notes[0].body, "Before");
			assert.ok(!fixture.requests.slice(from).some((r) => r.url.includes(`/${remote.volumes[0].fileId}?`)));
			state.notes = [];
		});
		await t.test("other devices are told before the clean-up, and only once the backup is written", async () => {
			const pulled = await client.pullRemote();
			let at = 0;
			await client.pushBackup(payload([note("told")]), { fileRefs: pulled.fileRefs, onSaved: () => { at = fixture.requests.length; } });
			const write = fixture.requests.findLastIndex((r) => r.method === "PUT");
			assert.equal(at, write + 1);
		});
		await t.test("a backup written between its tag and its text is read again, never overwritten", async () => {
			await client.pullRemote();
			await client.pushBackup(payload([note("ours")]));
			const id = (await drive.findBackup()).id;
			// Another device writes just after this one's download has begun.
			let raced = false;
			globalThis.fetch = async (raw, init) => {
				const answer = await fixture.fetch(raw, init);
				if (!raced && String(raw).includes(`/drive/v3/files/${id}?alt=media`)) {
					raced = true;
					const file = fixture.files.get(id), theirs = JSON.parse(await drive.downloadBackup(id));
					file.blob = new Blob([JSON.stringify({ ...theirs, name: "Theirs" })]); file.version++;
					file.modifiedTime = new Date(Date.parse(file.modifiedTime) + 1000).toISOString();
				}
				return answer;
			};
			try {
				const remote = await client.pullRemote();
				assert.ok(raced);
				if (remote.name !== "Theirs") await assert.rejects(client.pushBackup(payload(remote.notes)), (e) => e.code === 412);
			} finally { globalThis.fetch = fixture.fetch; }
			assert.equal((await client.pullRemote()).name, "Theirs");
		});
		await t.test("duplicate first backups are merged before conditional consolidation", async () => {
			fixture.add("sincerely-yours-backup.json", new Blob([JSON.stringify(payload([note("independent-first-writer")]))]));
			const merged = await client.pullRemote();
			assert.ok(merged.notes.some((n) => n.id === "independent-first-writer"));
			await client.pushBackup({ ...payload(merged.notes), trash: merged.trash }, { fileRefs: merged.fileRefs });
			assert.equal((await drive.listBackups()).length, 1);
			const fresh = await client.pullRemote();
			assert.ok(fresh.notes.some((n) => n.id === "independent-first-writer"));
		});
		await t.test("the Drive download holds every volume's cards and their pictures, and imports", async () => {
			const { readArchive } = await import("../src/services/backup-archive.js");
			const { downloadDriveArchive } = await import("../src/services/drive-download.js");
			const { VOLUME_SIZE } = await import("../src/models/volumes.js");
			const many = Array.from({ length: VOLUME_SIZE + 3 }, (_, i) => note(`dl-${i}`));
			many[0] = { ...many[0], attachments: [{ id: "dl-pic", name: "pic.png", type: "image/png", size: 9 }] };
			await db.putFile({ id: "dl-pic", name: "pic.png", type: "image/png", size: 9, blob: new Blob(["png bytes"]) });
			state.notes = many; state.trash = [];
			await client.pullRemote({ always: true });
			const files = await client.pushFiles({ ...payload(many) });
			await client.pushBackup(payload(many), { fileRefs: files.refs });
			// Gone from this device: the picture must come from Drive.
			await db.wipe();
			const before = fixture.requests.filter((r) => r.method !== "GET").length;
			const steps = [];
			const copy = await downloadDriveArchive((done, total) => steps.push([done, total]));
			assert.deepEqual([copy.cards, copy.files, copy.missing], [many.length, 1, 0]);
			assert.deepEqual(steps.at(-1), [1, 1]);
			const back = await readArchive(new File([copy.blob], "drive.zip"));
			assert.deepEqual(back.data.notes.map((n) => n.id).sort(), many.map((n) => n.id).sort());
			assert.equal(new TextDecoder().decode(back.files[0].bytes), "png bytes");
			// Reading only: nothing on Drive was written or removed.
			assert.equal(fixture.requests.filter((r) => r.method !== "GET").length, before);
		});
		await t.test("a rescue brings back every card deleted everywhere, and a sync then keeps them", async () => {
			const { readArchive } = await import("../src/services/backup-archive.js");
			const { rescueDriveArchive } = await import("../src/services/drive-download.js");
			const { mergeRemote } = await import("../src/models/merge.js");
			const { restoreBackup } = await import("../src/models/restore.js");
			const { VOLUME_SIZE } = await import("../src/models/volumes.js");
			const kept = Array.from({ length: VOLUME_SIZE + 5 }, (_, i) => note(`rs-${i}`, `Body ${i}`));
			kept[3] = { ...kept[3], attachments: [{ id: "rs-pic", name: "pic.png", type: "image/png", size: 4 }] };
			await db.putFile({ id: "rs-pic", name: "pic.png", type: "image/png", size: 4, blob: new Blob(["pic!"]) });
			state.notes = kept; state.trash = [];
			await client.pullRemote({ always: true });
			const files = await client.pushFiles(payload(kept));
			await client.pushBackup(payload(kept), { fileRefs: files.refs });
			// Delete All Cards: every card goes, with a marker, and the empty backup goes up.
			const at = new Date().toISOString();
			const wiped = { ...payload([]), deleted: Object.fromEntries(kept.map((n) => [n.id, at])) };
			await client.pullRemote({ always: true });
			const none = await client.pushFiles(wiped);
			await client.pushBackup(wiped, { fileRefs: none.refs });
			assert.equal((await client.pullRemote({ always: true })).notes.length, 0);
			await db.wipe();

			const steps = [];
			const found = await rescueDriveArchive((step) => steps.push(step));
			// Cards from earlier tests are on this Drive too: the rescue finds every old card there is.
			assert.deepEqual([found.missing, found.unread], [0, 0]);
			assert.ok(found.cards >= kept.length);
			assert.ok(steps.includes("cards") && steps.includes("files"));
			const back = await readArchive(new File([found.blob], "rescue.zip"));
			const ids = new Set(back.data.notes.map((n) => n.id));
			assert.ok(kept.every((n) => ids.has(n.id)));
			assert.equal(back.data.notes.find((n) => n.id === "rs-1").body, "Body 1");
			assert.equal(new TextDecoder().decode(back.files.find((x) => x.id === "rs-pic").bytes), "pic!");
			assert.deepEqual(back.data.deleted, {});
			// Newer than the delete markers: a sync with Drive keeps them instead of deleting them again.
			assert.ok(back.data.notes.every((n) => n.updatedAt >= at));
			// Brought back the way the Developer page does it, on a device that still has the markers.
			state.notes = []; state.trash = []; state.boxes = []; state.deleted = wiped.deleted;
			await db.setSetting("deleted", wiped.deleted);
			await restoreBackup(back);
			assert.ok(kept.every((n) => state.notes.some((m) => m.id === n.id)));
			await mergeRemote(await client.pullRemote({ always: true }));
			assert.ok(kept.every((n) => state.notes.some((m) => m.id === n.id)));
		});
		await t.test("cards deleted from the Trash keep their files on Drive for 30 days, and can still be rescued", async () => {
			const { rescueDriveArchive } = await import("../src/services/drive-download.js");
			const at = new Date().toISOString();
			const binned = Array.from({ length: 4 }, (_, i) => ({ trashedAt: at, note: note(`bin-${i}`, `Binned ${i}`) }));
			binned[0] = { ...binned[0], note: { ...binned[0].note, attachments: [{ id: "bin-pic", name: "b.png", type: "image/png", size: 3 }] } };
			await db.putFile({ id: "bin-pic", name: "b.png", type: "image/png", size: 3, blob: new Blob(["bin"]) });
			const live = [note("stay")];
			const withBin = { ...payload(live), trash: binned, deleted: Object.fromEntries(binned.map((e) => [e.note.id, at])) };
			state.notes = live; state.trash = binned;
			await client.pullRemote({ always: true });
			let files = await client.pushFiles(withBin);
			await client.pushBackup(withBin, { fileRefs: files.refs });
			// Empty Trash: their only copy was the backup file itself.
			const later = new Date(Date.now() + 1000).toISOString();
			const emptied = { ...payload(live), deleted: Object.fromEntries(binned.map((e) => [e.note.id, later])) };
			state.trash = [];
			await client.pullRemote({ always: true });
			files = await client.pushFiles(emptied);
			await client.pushBackup(emptied, { fileRefs: files.refs });
			const remote = await client.pullRemote({ always: true });
			const keep = Object.keys(remote.keep || {});
			assert.ok(keep.length >= 2, "the kept list names the cards' own file and the picture");
			assert.ok(Object.values(remote.keep).every((until) => Date.parse(until) > Date.now() + 29 * 864e5));
			// Two days on, a sync clears what is unused, but not what is kept.
			const old = Date.now() - 2 * 864e5;
			const all = [...fixture.files.values()].map((f) => f.id);
			await db.setSetting("orphanVolumes", Object.fromEntries(all.map((id) => [id, old])));
			await db.setSetting("orphanAttachments", Object.fromEntries(all.map((id) => [id, old])));
			files = await client.pushFiles(emptied);
			await client.pushBackup(emptied, { fileRefs: files.refs });
			await client.collectBackupFiles();
			for (const id of keep) assert.ok(fixture.files.has(id), `kept file ${id} is still on Drive`);
			const found = await rescueDriveArchive();
			const { readArchive } = await import("../src/services/backup-archive.js");
			const back = await readArchive(new File([found.blob], "r.zip"));
			for (const e of binned) assert.ok(back.data.notes.some((n) => n.id === e.note.id), `${e.note.id} can be rescued`);
			assert.ok(back.files.some((f) => f.id === "bin-pic"));
			// The picture is newer than the Empty Trash marker, so a sync keeps it.
			assert.ok(back.data.notes.every((n) => n.updatedAt > later));
		});
	} finally { globalThis.fetch = realFetch; delete globalThis.localStorage; }
});
