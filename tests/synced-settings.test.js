// Settings that sync with Drive (models/synced-settings.js): the newer change
// of each wins, a tie settles on Drive's copy, and device-only settings never
// leave the device. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { compareSyncedSettings, loadSyncedSettings, normalizeSyncedSettings, noteSyncedSetting, syncedSettingsPayload } from "../src/models/synced-settings.js";

const start = (values, stamps) => loadSyncedSettings(new Map([...Object.entries(values), ["settingsStamps", stamps]]));

test("only settings that sync go in the backup, with when they changed", () => {
	start({ theme: "dark", calloutPresets: [{ id: "my-1", label: "Recipe", icon: "pencil", color: "#8a2be2" }], deviceId: "abc", driveBackup: true }, { theme: "2026-11-01T00:00:00.000Z" });
	const out = syncedSettingsPayload();
	assert.deepEqual(Object.keys(out).sort(), ["calloutPresets", "theme"]);
	assert.equal(out.theme.at, "2026-11-01T00:00:00.000Z");
	assert.equal(out.calloutPresets.at, "");
});

test("the newer change wins, either way", () => {
	start({ theme: "dark", columns: 4 }, { theme: "2026-11-02T00:00:00.000Z", columns: "2026-11-01T00:00:00.000Z" });
	const { take, stale } = compareSyncedSettings({ theme: { value: "light", at: "2026-11-01T00:00:00.000Z" }, columns: { value: 5, at: "2026-11-03T00:00:00.000Z" } });
	assert.deepEqual(take, [["columns", 5, "2026-11-03T00:00:00.000Z"]]);
	assert.equal(stale, true); // Drive's theme is older: it needs this device's
});

test("what Drive lacks is sent up; what this device lacks comes down", () => {
	start({ canvasComponents: [{ id: "c1" }] }, { canvasComponents: "2026-11-01T00:00:00.000Z" });
	const { take, stale } = compareSyncedSettings({ reminders: { value: { on: true }, at: "2026-11-01T00:00:00.000Z" } });
	assert.deepEqual(take, [["reminders", { on: true }, "2026-11-01T00:00:00.000Z"]]);
	assert.equal(stale, true);
});

test("a tie settles on Drive's copy, so two devices stop trading", () => {
	start({ theme: "dark" }, {});
	const remote = { theme: { value: "light", at: "" } };
	const first = compareSyncedSettings(remote);
	assert.deepEqual(first, { take: [["theme", "light", ""]], stale: false });
	noteSyncedSetting("theme", "light", "");
	assert.deepEqual(compareSyncedSettings(remote), { take: [], stale: false });
});

test("a change made here is newer than the one it replaced", () => {
	start({ theme: "dark" }, { theme: "2026-11-01T00:00:00.000Z" });
	noteSyncedSetting("theme", "light", "2026-11-05T00:00:00.000Z");
	assert.deepEqual(compareSyncedSettings({ theme: { value: "dark", at: "2026-11-01T00:00:00.000Z" } }), { take: [], stale: true });
});

test("a board too big to send is not replaced by Drive's older copy", () => {
	const big = { doc: { pages: [{ elements: [{ src: "x".repeat(2 * 1024 * 1024) }] }] }, title: "" };
	start({ canvasScratch: big }, { canvasScratch: "2026-11-05T00:00:00.000Z" });
	assert.equal("canvasScratch" in syncedSettingsPayload(), false);
	const older = { canvasScratch: { value: { doc: { pages: [{ elements: [] }] }, title: "" }, at: "2026-11-01T00:00:00.000Z" } };
	assert.deepEqual(compareSyncedSettings(older), { take: [], stale: false });
	// A later change on another device still comes in.
	const newer = { canvasScratch: { value: older.canvasScratch.value, at: "2026-11-06T00:00:00.000Z" } };
	assert.deepEqual(compareSyncedSettings(newer).take, [["canvasScratch", newer.canvasScratch.value, "2026-11-06T00:00:00.000Z"]]);
});

test("Drive's settings are read with care", () => {
	assert.deepEqual(normalizeSyncedSettings({ theme: { value: "dark", at: 5 }, backupKey: { value: "secret", at: "x" }, bad: 1 }), { theme: { value: "dark", at: "" } });
	assert.deepEqual(normalizeSyncedSettings(null), {});
});
