// The tabs over the app (models/tabs.js): following the route, opening,
// closing and the cap on how many stay open.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_TABS, activeTab, closeTab, dropMissing, followRoute, isTabPath, moveTab, openTab, pickTab, readTabs, startTabs } from "../src/models/tabs.js";

test("tabs: only places are tabs; settings and the editor are not", () => {
	for (const p of ["home", "cards", "shelf", "canvas", "shelf/b1", "canvas/c1", "note/n1"]) assert.ok(isTabPath(p), p);
	for (const p of ["settings", "editor", "display/theme", "note/", "trash"]) assert.ok(!isTabPath(p), p);
});

test("tabs: a route moves the tab in front, or brings forward a tab already there", () => {
	let tabs = startTabs();
	tabs = followRoute(tabs, "cards", 1);
	assert.equal(tabs.list.length, 1);
	assert.equal(activeTab(tabs).path, "cards");
	tabs = openTab(tabs, "note/a", 2);
	assert.equal(tabs.list.length, 2);
	assert.equal(activeTab(tabs).path, "note/a");
	tabs = followRoute(tabs, "cards", 3);
	assert.equal(tabs.list.length, 2, "the Cards tab comes forward, none is added");
	assert.equal(activeTab(tabs).path, "cards");
	assert.equal(followRoute(tabs, "settings"), tabs, "settings leaves the tabs alone");
	assert.equal(followRoute(tabs, "cards"), tabs, "the same place changes nothing");
});

test("tabs: a new tab goes just after the one in front", () => {
	let tabs = startTabs();
	tabs = openTab(tabs, "cards", 1);
	tabs = pickTab(tabs, tabs.list[0].id, 2);
	tabs = openTab(tabs, "shelf", 3);
	assert.deepEqual(tabs.list.map((t) => t.path), ["home", "shelf", "cards"]);
});

test("tabs: closing hands the front to a neighbor, and the last tab only goes home", () => {
	let tabs = startTabs();
	tabs = openTab(tabs, "cards", 1);
	tabs = openTab(tabs, "shelf", 2);
	tabs = pickTab(tabs, tabs.list[1].id, 3);
	tabs = closeTab(tabs, tabs.active);
	assert.equal(activeTab(tabs).path, "shelf", "the right-hand neighbor");
	tabs = closeTab(tabs, tabs.active);
	assert.equal(activeTab(tabs).path, "home", "at the end, the left one");
	tabs = followRoute(tabs, "note/x");
	tabs = closeTab(tabs, tabs.active);
	assert.equal(tabs.list.length, 1);
	assert.equal(activeTab(tabs).path, "home");
});

test("tabs: past the cap, the tab used longest ago closes", () => {
	let tabs = startTabs();
	for (let i = 1; i < MAX_TABS; i++) tabs = openTab(tabs, `note/${i}`, 10 + i);
	assert.equal(tabs.list.length, MAX_TABS);
	tabs = openTab(tabs, "note/new", 100);
	assert.equal(tabs.list.length, MAX_TABS);
	assert.ok(!tabs.list.some((t) => t.path === "home"), "Home (used at 0) went");
	assert.equal(activeTab(tabs).path, "note/new");
});

test("tabs: kept tabs are checked, moved and cleaned", () => {
	assert.equal(readTabs(null).list.length, 1);
	assert.equal(readTabs({ list: [{ id: "a", path: "settings" }] }).list[0].path, "home");
	const kept = readTabs({ list: [{ id: "a", path: "cards" }, { id: "b", path: "note/x" }], active: "zzz" });
	assert.equal(kept.active, "a");
	const moved = moveTab(kept, "a", 5);
	assert.deepEqual(moved.list.map((t) => t.id), ["b", "a"]);
	const cleaned = dropMissing(kept, (p) => p !== "note/x");
	assert.equal(cleaned.list[1].path, "home");
	assert.equal(dropMissing(kept, () => true), kept);
});
