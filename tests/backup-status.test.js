// Security & Data and Recovery show one status, worked out in one place.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { HELP } from "../src/config/help.js";
import { backupHealth, backupStatus } from "../src/models/backup-status.js";

const on = { driveBackup: true, needsSignIn: false, syncing: false, offline: false, syncWaits: "", syncStuck: false, pendingBackup: false };
const short = (change) => backupStatus({ ...on, ...change }).short;

test("the status says what is really going on, the thing to act on first", () => {
	assert.equal(short({}), "Up to date");
	assert.equal(short({ pendingBackup: true }), "Changes waiting");
	assert.equal(short({ syncStuck: true, pendingBackup: true }), "Couldn't sync");
	assert.equal(short({ syncStuck: true, cardsToCome: 12 }), "12 to come");
	assert.equal(short({ cardsToCome: 12 }), "Up to date");
	assert.equal(short({ syncWaits: "loss" }), "Waiting for you");
	assert.equal(short({ syncWaits: "locked" }), "Locked");
	assert.equal(short({ offline: true, syncStuck: true }), "Offline");
	assert.equal(short({ syncing: true, pendingBackup: true }), "Syncing…");
	assert.equal(short({ needsSignIn: true, offline: true }), "Sign in needed");
	assert.equal(short({ driveBackup: false, pendingBackup: true }), "Off");
});

test("the last backup's age and size, only while backup is on", () => {
	const now = Date.parse("2026-12-24T12:00:00.000Z");
	const at = (minutes) => new Date(now - minutes * 60000).toISOString();
	const health = (minutes, more) => backupHealth({ driveBackup: true, at: at(minutes), now, ...more });
	assert.equal(health(0), "Last backed up just now.");
	assert.equal(health(1), "Last backed up 1 minute ago.");
	assert.equal(health(59.8), "Last backed up 1 hour ago.");
	assert.equal(health(120, { bytes: 2 * 1024 * 1024 }), "Last backed up 2 hours ago, about 2.0 MB without pictures and files.");
	assert.equal(health(5, { driveBackup: false }), "");
	assert.equal(backupHealth({ driveBackup: true, now }), "");
	assert.match(health(5, { migrating: true }), /waiting for all files/);
});

test("both pages have the status, and every ⓘ has its words", () => {
	const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
	const page = (name) => html.split(`data-page="${name}"`)[1].split("</section>")[0];
	for (const name of ["data", "recovery"]) for (const part of ["data-backup-status", "data-backup-health"]) assert.ok(page(name).includes(part), `${name} shows ${part}`);
	for (const [, key] of html.matchAll(/data-info="([^"]+)"/g)) assert.ok(HELP[key], `HELP has "${key}"`);
	const recovery = page("recovery");
	assert.equal(recovery.match(/class="info-btn"/g).length, recovery.match(/<li\b/g).length, "every Recovery row has an ⓘ");
});
