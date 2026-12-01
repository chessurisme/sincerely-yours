// The tabs over the app (models/tabs.js): panes side by side, each with its
// own tabs; following the route, opening, splitting, closing and moving.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_PANES, MAX_TABS, activeTab, evenPanes, paneSpans, resizeAt, closePane, closeOthers, closeRight, closeTab, dropMissing, duplicateTab, focusOn, focusPane, followRoute, isTabPath, moveTab, openPane, openTab, pickTab, readTabs, splitRight, splitTo, startTabs, tabIn } from "../src/models/tabs.js";

const paths = (pane) => pane.list.map((t) => t.path);

test("tabs: only places are tabs; settings and the editor are not", () => {
	for (const p of ["home", "cards", "shelf", "canvas", "shelf/b1", "canvas/c1", "note/n1"]) assert.ok(isTabPath(p), p);
	for (const p of ["settings", "editor", "display/theme", "note/", "trash"]) assert.ok(!isTabPath(p), p);
});

test("tabs: a route moves the tab in front of the pane in focus, or brings forward one already there", () => {
	let tabs = startTabs();
	tabs = followRoute(tabs, "cards", 1);
	assert.equal(activeTab(tabs).path, "cards");
	tabs = openTab(tabs, "note/a", 2);
	tabs = followRoute(tabs, "cards", 3);
	assert.equal(focusPane(tabs).list.length, 2, "the Cards tab comes forward, none is added");
	assert.equal(activeTab(tabs).path, "cards");
	assert.equal(followRoute(tabs, "settings"), tabs);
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
	const kept = readTabs({ panes: [{ id: "p1", list: [{ id: "a", path: "settings" }] }, { id: "p2", list: [{ id: "b", path: "note/x" }], active: "b" }], focus: "zz" });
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
