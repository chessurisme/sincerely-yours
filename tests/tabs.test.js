// The tabs over the app (models/tabs.js): panes side by side, each with its
// own tabs; following the route, opening, splitting, closing and moving.
import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUP_COLORS, closeGroup, groupAdd, groupEdit, groupLeave, groupNew, isSettingsPath, toggleMute, togglePin, ungroup, MAX_PANES, MAX_TABS, activeTab, evenPanes, paneSpans, resizeAt, closePane, closeOthers, closeRight, closeTab, dropMissing, duplicateTab, focusOn, focusPane, followRoute, isTabPath, moveTab, openPane, openTab, pickTab, readTabs, splitRight, splitTo, startTabs, tabIn } from "../src/models/tabs.js";

const paths = (pane) => pane.list.map((t) => t.path);

test("tabs: places and the Settings pages are tabs; the editor is not", () => {
	for (const p of ["home", "cards", "shelf", "canvas", "shelf/b1", "canvas/c1", "note/n1", "settings", "display/theme", "trash"]) assert.ok(isTabPath(p), p);
	for (const p of ["editor", "note/", "nonsense"]) assert.ok(!isTabPath(p), p);
	assert.ok(isSettingsPath("profile/name") && !isSettingsPath("cards"));
});

test("tabs: Settings gets a tab of its own and its pages share it", () => {
	let tabs = followRoute(startTabs(), "cards", 1);
	tabs = followRoute(tabs, "settings", 2);
	assert.deepEqual(paths(focusPane(tabs)), ["cards", "settings"]);
	assert.equal(activeTab(tabs).path, "settings");
	tabs = followRoute(tabs, "display", 3);
	assert.deepEqual(paths(focusPane(tabs)), ["cards", "display"], "a page inside Settings moves the same tab");
	tabs = followRoute(tabs, "cards", 4);
	assert.equal(activeTab(tabs).path, "cards");
	assert.equal(focusPane(tabs).list.length, 2, "Settings stays as a tab to come back to");
	tabs = followRoute(tabs, "usage", 5);
	assert.equal(focusPane(tabs).list.length, 2, "it is reused, not added again");
	assert.equal(activeTab(tabs).path, "usage");
});

test("tabs: a pinned tab stays at the start, survives close others, and loses its group", () => {
	let tabs = followRoute(startTabs(), "cards", 1);
	tabs = openTab(tabs, "shelf", 2);
	tabs = openTab(tabs, "canvas", 3);
	const canvas = activeTab(tabs);
	tabs = togglePin(tabs, canvas.id);
	assert.deepEqual(paths(focusPane(tabs)), ["canvas", "cards", "shelf"]);
	assert.ok(focusPane(tabs).list[0].pinned);
	tabs = closeOthers(tabs, tabs.panes[0].list[2].id);
	assert.deepEqual(paths(focusPane(tabs)), ["canvas", "shelf"], "the pin is kept");
	tabs = togglePin(tabs, canvas.id);
	assert.ok(!focusPane(tabs).list[0].pinned);
	const shelf = focusPane(tabs).list[1];
	tabs = groupNew(tabs, shelf.id, "Work");
	tabs = togglePin(tabs, shelf.id);
	assert.equal(focusPane(tabs).list[0].group, undefined, "a pinned tab is in no group");
	assert.deepEqual(tabs.groups, {}, "an empty group goes");
});

test("tabs: mute is a flag a tab keeps", () => {
	let tabs = startTabs();
	const id = activeTab(tabs).id;
	tabs = toggleMute(tabs, id);
	assert.equal(activeTab(tabs).muted, true);
	assert.equal(readTabs(JSON.parse(JSON.stringify(tabs))).panes[0].list[0].muted, true);
	tabs = toggleMute(tabs, id);
	assert.equal(activeTab(tabs).muted, undefined);
});

test("tabs: groups gather tabs, take a name and color, and go when empty", () => {
	let tabs = followRoute(startTabs(), "cards", 1);
	tabs = openTab(tabs, "shelf", 2);
	tabs = openTab(tabs, "canvas", 3);
	const [a, , c] = focusPane(tabs).list;
	tabs = groupNew(tabs, a.id, "Read");
	const gid = focusPane(tabs).list[0].group;
	assert.ok(gid && tabs.groups[gid].name === "Read" && GROUP_COLORS.includes(tabs.groups[gid].color));
	tabs = groupAdd(tabs, c.id, gid);
	assert.deepEqual(paths(focusPane(tabs)), ["cards", "canvas", "shelf"], "the new member sits next to the group");
	tabs = groupEdit(tabs, gid, { name: "Later", color: "red" });
	assert.deepEqual(tabs.groups[gid], { name: "Later", color: "red" });
	tabs = groupLeave(tabs, a.id);
	assert.ok(tabs.groups[gid], "one tab left in it");
	tabs = closeGroup(tabs, gid);
	assert.deepEqual(paths(focusPane(tabs)), ["cards", "shelf"]);
	assert.deepEqual(tabs.groups, {});
	tabs = openTab(tabs, "cards", 9);
	tabs = groupNew(tabs, activeTab(tabs).id);
	const g2 = activeTab(tabs).group;
	tabs = ungroup(tabs, g2);
	assert.equal(activeTab(tabs).group, undefined);
	assert.deepEqual(tabs.groups, {});
});

test("tabs: a route moves the tab in front of the pane in focus, or brings forward one already there", () => {
	let tabs = startTabs();
	tabs = followRoute(tabs, "cards", 1);
	assert.equal(activeTab(tabs).path, "cards");
	tabs = openTab(tabs, "note/a", 2);
	tabs = followRoute(tabs, "cards", 3);
	assert.equal(focusPane(tabs).list.length, 2, "the Cards tab comes forward, none is added");
	assert.equal(activeTab(tabs).path, "cards");
	assert.equal(followRoute(tabs, "editor"), tabs);
	assert.equal(followRoute(tabs, "cards"), tabs);
});

test("tabs: split right puts a copy in a new pane; the focus stays", () => {
	let tabs = followRoute(startTabs(), "note/a");
	const first = focusPane(tabs);
	tabs = splitRight(tabs, tabIn(first).id, 1);
	assert.equal(tabs.panes.length, 2);
	assert.deepEqual(paths(tabs.panes[1]), ["note/a"]);
	assert.equal(tabs.focus, first.id);
	// Many panes, like a notebook app, up to MAX_PANES.
	for (let i = 0; i < 20; i++) tabs = openPane(tabs, `note/${i}`, 2 + i);
	assert.equal(tabs.panes.length, MAX_PANES);
});

test("tabs: a route only changes the pane in focus", () => {
	let tabs = followRoute(startTabs(), "note/a");
	tabs = openPane(tabs, "cards", 1);
	tabs = followRoute(tabs, "shelf", 2);
	assert.deepEqual(paths(tabs.panes[0]), ["shelf"]);
	assert.deepEqual(paths(tabs.panes[1]), ["cards"]);
	tabs = focusOn(tabs, tabs.panes[1].id);
	assert.equal(activeTab(tabs).path, "cards");
	tabs = followRoute(tabs, "note/b", 3);
	assert.deepEqual(paths(tabs.panes[1]), ["note/b"]);
	assert.deepEqual(paths(tabs.panes[0]), ["shelf"]);
});

test("tabs: picking a tab focuses its pane", () => {
	let tabs = startTabs();
	tabs = openPane(tabs, "note/x", 1);
	const other = tabs.panes[1];
	tabs = pickTab(tabs, tabIn(other).id, 2);
	assert.equal(tabs.focus, other.id);
	assert.equal(activeTab(tabs).path, "note/x");
});

test("tabs: closing a pane's last tab closes the pane; the very last only goes home", () => {
	let tabs = startTabs();
	tabs = openPane(tabs, "note/x", 1);
	tabs = focusOn(tabs, tabs.panes[1].id);
	tabs = closeTab(tabs, activeTab(tabs).id);
	assert.equal(tabs.panes.length, 1);
	assert.equal(activeTab(tabs).path, "home");
	tabs = followRoute(tabs, "note/y");
	tabs = closeTab(tabs, activeTab(tabs).id);
	assert.equal(tabs.panes.length, 1);
	assert.equal(activeTab(tabs).path, "home");
});

test("tabs: duplicate, close others, close to the right, within a pane", () => {
	let tabs = startTabs();
	tabs = openTab(tabs, "cards", 1);
	tabs = openTab(tabs, "note/a", 2);
	tabs = openTab(tabs, "shelf", 3);
	const cards = focusPane(tabs).list[1];
	const dup = duplicateTab(tabs, cards.id, 4);
	assert.deepEqual(paths(focusPane(dup)), ["home", "cards", "cards", "note/a", "shelf"]);
	assert.equal(activeTab(dup).path, "cards");
	assert.notEqual(activeTab(dup).id, cards.id);
	assert.deepEqual(paths(focusPane(closeOthers(tabs, cards.id))), ["cards"]);
	const left = closeRight(tabs, cards.id);
	assert.deepEqual(paths(focusPane(left)), ["home", "cards"]);
	assert.equal(activeTab(left).id, cards.id, "the front was closed: this tab takes it");
});

test("tabs: a tab dragged to another pane moves there; an emptied pane closes", () => {
	let tabs = followRoute(startTabs(), "note/a");
	tabs = openPane(tabs, "cards", 1);
	const a = activeTab(tabs);
	const right = tabs.panes[1];
	tabs = moveTab(tabs, a.id, right.id, 0);
	assert.equal(tabs.panes.length, 1);
	assert.deepEqual(paths(tabs.panes[0]), ["note/a", "cards"]);
	assert.equal(activeTab(tabs).path, "note/a");
});

test("tabs: past the cap, the tab used longest ago closes", () => {
	let tabs = startTabs();
	for (let i = 1; i < MAX_TABS; i++) tabs = openTab(tabs, `note/${i}`, 10 + i);
	tabs = openTab(tabs, "note/new", 100);
	assert.equal(focusPane(tabs).list.length, MAX_TABS);
	assert.ok(!focusPane(tabs).list.some((t) => t.path === "home"));
});

test("tabs: kept tabs are checked, old single rows read as one pane, missing places go home", () => {
	assert.equal(readTabs(null).panes.length, 1);
	const old = readTabs({ list: [{ id: "a", path: "cards" }, { id: "b", path: "note/x" }], active: "b" });
	assert.equal(old.panes.length, 1);
	assert.equal(activeTab(old).path, "note/x");
	const kept = readTabs({ panes: [{ id: "p1", list: [{ id: "a", path: "editor" }] }, { id: "p2", list: [{ id: "b", path: "note/x" }], active: "b" }], focus: "zz" });
	assert.equal(kept.panes.length, 1, "a pane with nothing valid is dropped");
	assert.equal(activeTab(kept).path, "note/x");
	assert.equal(activeTab(dropMissing(kept, () => false)).path, "home");
	assert.equal(dropMissing(kept, () => true), kept);
});

test("tabs: a split takes half its pane's room; dragging the line moves it; closing gives it back", () => {
	let tabs = followRoute(startTabs(), "note/a");
	tabs = openPane(tabs, "note/b", 1);
	tabs = openPane(tabs, "note/c", 2, tabs.panes[1].id);
	const near = (a, b) => Math.abs(a - b) < 1e-9;
	let spans = paneSpans(tabs);
	assert.ok(near(spans[0].f, 0.5) && near(spans[1].f, 0.25) && near(spans[2].f, 0.25));
	assert.ok(near(spans[2].x, 0.75));
	tabs = resizeAt(tabs, 0, 0.3);
	spans = paneSpans(tabs);
	assert.ok(near(spans[0].f, 0.3) && near(spans[1].f, 0.45), "only the two beside the line change");
	assert.ok(near(spans[2].f, 0.25));
	tabs = resizeAt(tabs, 0, 0.99);
	assert.ok(near(paneSpans(tabs)[1].f, 0.08), "each keeps a little room");
	const closed = closePane(tabs, tabs.panes[2].id);
	assert.ok(near(paneSpans(closed)[1].f, 0.33), "its room goes to its left neighbor");
	assert.ok(paneSpans(evenPanes(tabs)).every((p) => near(p.f, 1 / 3)));
	assert.equal(readTabs({ panes: [{ id: "p", list: [{ id: "a", path: "home" }], w: -2 }] }).panes[0].w, 1);
});

test("tabs: a tab dropped on a pane's side becomes a new pane there, taking half its room", () => {
	let tabs = openTab(startTabs("cards"), "note/a", 1);
	const [pane] = tabs.panes;
	const a = activeTab(tabs);
	tabs = splitTo(tabs, a.id, pane.id, "right");
	assert.equal(tabs.panes.length, 2);
	assert.deepEqual(tabs.panes.map(paths), [["cards"], ["note/a"]]);
	assert.equal(tabs.focus, tabs.panes[1].id, "the new pane takes the focus");
	assert.deepEqual(paneSpans(tabs).map((s) => s.f), [0.5, 0.5]);
	// Back to the left of the first: its old pane closes, its room goes to the neighbor.
	tabs = splitTo(tabs, a.id, tabs.panes[0].id, "left");
	assert.deepEqual(tabs.panes.map(paths), [["note/a"], ["cards"]]);
	assert.deepEqual(paneSpans(tabs).map((s) => s.f), [0.25, 0.75]);
	// A lone tab can't split from its own pane.
	assert.equal(splitTo(tabs, a.id, tabs.panes[0].id, "right"), tabs);
});

test("tabs: no split past the most panes, unless the tab's own pane closes", () => {
	let tabs = startTabs();
	for (let i = 1; i < MAX_PANES; i++) tabs = openPane(tabs, `note/${i}`, i);
	const last = tabs.panes[MAX_PANES - 1];
	const full = openTab(tabs, "cards", 99, { pane: last.id });
	assert.equal(splitTo(full, activeTab(full).id, full.panes[0].id), full, "a full set of panes takes no more");
	const lone = tabIn(last);
	const moved = splitTo(tabs, lone.id, tabs.panes[0].id, "left");
	assert.equal(moved.panes.length, MAX_PANES);
	assert.equal(tabIn(moved.panes[0]).id, lone.id);
});
