import { test } from "node:test";
import assert from "node:assert/strict";
import { cloneElements, groupInto, peelGroup, withHeld } from "../src/models/canvas-groups.js";
import { colorHex, makeElement, newDoc } from "../src/models/canvas.js";
import { docCode, parseCode } from "../src/models/canvas-code.js";
import { elbowRuns, lineEnds, linePoints, lineSides, shapeElbow, tidyRuns, routePoints } from "../src/models/canvas-lines.js";
import { moveBy } from "../src/models/canvas-boxes.js";
import { foldInfo } from "../src/models/canvas-folding.js";
import { normalizeCanvas, normalizeElement } from "../src/models/canvas-check.js";
import { pageCode, readCode, sniffLang } from "../src/models/canvas-langs.js";
import { foldUnder, mindLayout, organize } from "../src/models/canvas-mind.js";

test("card and shelf designs survive backup and canvas code round trips", () => {
	const doc = newDoc();
	doc.pages[0].elements = [makeElement("card", { noteId: "n1", appearance: "compact" }), makeElement("box", { boxId: "b1", appearance: "original" })];
	const restored = normalizeCanvas(JSON.parse(JSON.stringify(doc)));
	assert.deepEqual(restored.pages[0].elements.map((e) => e.appearance), ["compact", "original"]);
	const parsed = parseCode(docCode(doc));
	assert.deepEqual(parsed.errors, []);
	assert.deepEqual(parsed.doc.pages[0].elements.map((e) => e.appearance), ["compact", "original"]);
	delete doc.pages[0].elements[0].appearance;
	assert.equal(normalizeCanvas(doc).pages[0].elements[0].appearance, "original");
});

test("a canvas survives a backup round trip, bad parts left out", () => {
	const doc = newDoc();
	doc.pages[0].elements.push(makeElement("shape", { x: 10, y: 20, w: 100, h: 50, fill: "yellow", text: "Hi", group: "g1", locked: true }));
	doc.pages[0].elements.push({ id: "bad id!", type: "shape" }, { id: "x1", type: "nope" });
	doc.pages[0].elements.push(makeElement("icon", { icon: "lucide:heart", nodes: [["path", { d: "M1 1L2 2" }], ["script", { src: "x" }], ["path", { d: "javascript:alert(1)" }]] }));
	const out = normalizeCanvas(JSON.parse(JSON.stringify(doc)));
	const els = out.pages[0].elements;
	assert.equal(els.length, 2);
	assert.equal(els[0].fill, "yellow");
	assert.equal(els[0].group, "g1");
	assert.equal(els[0].locked, true);
	assert.deepEqual(els[1].nodes, [["path", { d: "M1 1L2 2" }]]);
});

test("code turns back into the same picture", () => {
	const doc = newDoc();
	const a = makeElement("shape", { x: 0, y: 0, w: 160, h: 96, text: 'Say "hi"\nthere' });
	const b = makeElement("shape", { shape: "star", x: 300, y: 0, w: 120, h: 120, look: "watercolor" });
	const arrow = makeElement("arrow", { x1: 160, y1: 48, x2: 300, y2: 60, from: { id: a.id, side: "r" }, to: { id: b.id, side: "l" }, route: "elbow" });
	const draw = makeElement("draw", { x: 5, y: 5, w: 10, h: 10, points: [0, 0, 5, 5, 10, 10] });
	doc.pages[0].elements.push(a, b, arrow, draw);
	const { doc: back, errors } = parseCode(docCode(doc), doc);
	assert.deepEqual(errors, []);
	const got = back.pages[0].elements;
	assert.equal(got.length, 4);
	assert.equal(got[0].text, 'Say "hi"\nthere');
	assert.equal(got[1].shape, "star");
	assert.equal(got[1].look, "watercolor");
	assert.deepEqual(got[2].from, { id: a.id, side: "r" });
	assert.equal(got[2].route, "elbow");
	assert.deepEqual(got[3].points, [0, 0, 5, 5, 10, 10]);
});

test("code with mistakes keeps the good lines and says which failed", () => {
	const { doc, errors } = parseCode('rectangle #r1 x=1 y=2 w=30 h=20\nblob #b x=1\nellipse #e1 colour=red');
	assert.equal(doc.pages[0].elements.length, 2);
	assert.equal(errors.length, 2);
	assert.equal(errors[0].line, 2);
});

test("copies get new ids, and lines between them hold to the copies", () => {
	const a = makeElement("shape", { x: 0, y: 0, w: 10, h: 10, group: "g" });
	const l = makeElement("arrow", { from: { id: a.id, side: "r" }, to: { id: "elsewhere", side: "l" }, group: "g" });
	const [ca, cl] = cloneElements([a, l], 5, 5);
	assert.notEqual(ca.id, a.id);
	assert.equal(cl.from.id, ca.id);
	assert.equal(cl.to, null);
	assert.equal(ca.group, cl.group);
	assert.notEqual(ca.group, "g");
	assert.equal(ca.x, 5);
});

test("an elbow leaves a side straight out of it", () => {
	const pts = routePoints([0, 0], [100, 100], "elbow", { from: "r", to: "t" });
	// Out of the right side: the first leg runs right, level with the start.
	assert.equal(pts[1][1], 0);
	assert.ok(pts[1][0] > 0);
	assert.equal(pts[pts.length - 1][1], 100);
});

test("folding hides what a collapsed thing's lines lead to, and keeps what is reached another way", () => {
	const box = (id, extra = {}) => makeElement("shape", { id, w: 100, h: 50, ...extra });
	const line = (id, from, to, extra = {}) => makeElement("line", { id, from: { id: from, side: "r" }, to: { id: to, side: "l" }, ...extra });
	// root -> a -> a1, a2; root -> b; b -> a2 too (two ways into a2).
	const els = [box("root"), box("a", { collapsed: true }), box("a1"), box("a2"), box("b"), line("l1", "root", "a"), line("l2", "a", "a1"), line("l3", "a", "a2"), line("l4", "root", "b"), line("l5", "b", "a2")];
	const fold = foldInfo(els);
	assert.deepEqual([...fold.hidden].sort(), ["a1", "l2", "l3"]);
	assert.equal(fold.count.get("a"), 1);
	assert.deepEqual([...fold.under.get("a")].sort(), ["a1", "l2", "l3"]);
	assert.equal(fold.sides.get("root"), "r");
	assert.equal(fold.sides.has("a1"), false);
	// A loop can't fold away the thing that is folded, and nothing folded hides nothing.
	const loop = [box("x", { collapsed: true }), box("y", { collapsed: true }), line("m1", "x", "y"), line("m2", "y", "x")];
	assert.deepEqual([...foldInfo(loop).hidden].sort(), ["m1", "m2", "y"]);
	assert.equal(foldInfo([box("root"), box("a"), line("l1", "root", "a")]).hidden.size, 0);
	// An arrow with a head only at its start runs the other way.
	const back = [box("p"), box("q", { collapsed: true }), makeElement("arrow", { id: "r1", from: { id: "p", side: "r" }, to: { id: "q", side: "l" }, startHead: true, endHead: false })];
	assert.deepEqual([...foldInfo(back).hidden].sort(), ["p", "r1"]);
});

test("a group folds as one: its parts with no lines go with the part a line reaches", () => {
	const box = (id, extra = {}) => makeElement("shape", { id, w: 100, h: 50, ...extra });
	const line = (id, from, to) => makeElement("line", { id, from: { id: from, side: "r" }, to: { id: to, side: "l" } });
	// An icon (held by the lines) and its name box, grouped; Kyle leads to two of them, Karen to one of them too.
	const els = [
		box("kyle", { collapsed: true }),
		box("karen"),
		box("i1", { group: "g1" }),
		box("n1", { group: "g1" }),
		box("i2", { group: "g2" }),
		box("n2", { group: "g2" }),
		line("a1", "kyle", "i1"),
		line("a2", "kyle", "i2"),
		line("a3", "karen", "i2"),
	];
	const fold = foldInfo(els);
	// g1 is only reached from Kyle: both parts go. g2 is still reached from Karen: both stay.
	assert.deepEqual([...fold.hidden].sort(), ["a1", "a2", "i1", "n1"]);
	// The group is one thing in the badge, and it moves with Kyle.
	assert.equal(fold.count.get("kyle"), 1);
	assert.deepEqual([...fold.under.get("kyle")].sort(), ["a1", "a2", "i1", "n1"]);
	// Nothing folded, nothing hidden: a group alone is left be.
	assert.equal(foldInfo(els.map((e) => (e.id === "kyle" ? { ...e, collapsed: false } : e))).hidden.size, 0);
});

test("a group inside a group keeps its own level through group, ungroup, copy and code", () => {
	const part = (id, extra = {}) => makeElement("shape", { id, w: 10, h: 10, ...extra });
	const a = part("a", { group: "g1" });
	const b = part("b", { group: "g1" });
	const c = part("c");
	groupInto([a, b, c], "big");
	assert.deepEqual([a.group, a.sub, c.group, c.sub], ["big", "g1", "big", undefined]);
	// Copies get new ids for both levels, and keep the nesting.
	const [ca, cb, cc] = cloneElements([a, b, c], 5, 5);
	assert.equal(ca.sub, cb.sub);
	assert.notEqual(ca.sub, "g1");
	assert.notEqual(ca.group, "big");
	assert.equal(cc.sub, undefined);
	// Code and backups keep it.
	const doc = newDoc();
	doc.pages[0].elements = [a, b, c];
	const again = parseCode(docCode(doc)).doc.pages[0].elements;
	assert.deepEqual(again.map((e) => [e.group, e.sub]), [["big", "g1"], ["big", "g1"], ["big", undefined]]);
	assert.equal(normalizeElement({ ...a, sub: "a b" }).sub, undefined);
	// Ungroup takes one level: the big group goes, the small one stays, the loose one is free.
	peelGroup([a, b, c]);
	assert.deepEqual([a.group, a.sub, c.group], ["g1", undefined, undefined]);
	peelGroup([a, b]);
	assert.equal(a.group, undefined);
});

test("with a group inside a group, the small group folds as a unit and the big one's loose parts follow the whole", () => {
	const box = (id, extra = {}) => makeElement("shape", { id, w: 100, h: 50, ...extra });
	const line = (id, from, to) => makeElement("line", { id, from: { id: from, side: "r" }, to: { id: to, side: "l" } });
	// Big group: Instagram (icon + name, small group), Facebook (icon + name, small group) and a loose note.
	const parts = [
		box("i1", { group: "big", sub: "g1" }),
		box("n1", { group: "big", sub: "g1" }),
		box("i2", { group: "big", sub: "g2" }),
		box("n2", { group: "big", sub: "g2" }),
		box("note", { group: "big" }),
	];
	const els = [box("kyle", { collapsed: true }), box("karen"), ...parts, line("a1", "kyle", "i1"), line("a2", "kyle", "i2"), line("a3", "karen", "i2")];
	// Instagram is only reached from Kyle: its small group goes. The loose note stays, as Facebook is still held.
	assert.deepEqual([...foldInfo(els).hidden].sort(), ["a1", "a2", "i1", "n1"]);
	// With Karen's line gone too, the whole big group goes, the loose note with it.
	const alone = els.filter((e) => e.id !== "a3");
	assert.deepEqual([...foldInfo(alone).hidden].sort(), ["a1", "a2", "i1", "i2", "n1", "n2", "note"]);
	assert.equal(foldInfo(alone).count.get("kyle"), 2);
});

test("collapsed, a line's label and the curve route survive code and backup round trips", () => {
	const doc = newDoc();
	doc.pages[0].elements = [
		makeElement("shape", { id: "a", w: 100, h: 50, collapsed: true }),
		makeElement("shape", { id: "b", x: 300, w: 100, h: 50 }),
		makeElement("line", { id: "l", from: { id: "a", side: "r" }, to: { id: "b", side: "l" }, route: "curve", label: "Yes, go" }),
		makeElement("comment", { id: "c", collapsed: true }),
	];
	const kept = normalizeCanvas(JSON.parse(JSON.stringify(doc))).pages[0].elements;
	assert.equal(kept[0].collapsed, true);
	assert.equal(kept[3].collapsed, undefined);
	assert.equal(kept[2].route, "curve");
	const code = docCode(doc);
	assert.match(code, /collapsed=1/);
	assert.match(code, /label="Yes, go"/);
	const back = parseCode(code).doc.pages[0].elements;
	assert.equal(back[0].collapsed, true);
	assert.equal(back[1].collapsed, undefined);
	assert.equal(back[2].label, "Yes, go");
	assert.equal(back[2].route, "curve");
	// A curve leaves square to the sides it holds to.
	const pts = routePoints([0, 0], [200, 100], "curve", { from: "r", to: "l" });
	assert.equal(pts.length, 4);
	assert.equal(pts[1][1], 0);
	assert.equal(pts[2][1], 100);
	assert.ok(pts[1][0] > 0 && pts[2][0] < 200);
});

test("Mermaid, D2 and JSON Canvas draw a page, and a page written out reads back the same", () => {
	const flow = `flowchart LR
    start([Start]) --> step[Do it]
    step --> check{Done?}
    check -->|Yes| fin((End))
    check -. Not yet .-> step
    subgraph grp [A group]
      a1 & a2 ==> a3
    end
    odd ~ line
    style step fill:#dce9fd,stroke:#1c64d6
`;
	const drawn = readCode("mermaid", flow);
	assert.equal(drawn.errors.length, 1);
	assert.equal(drawn.errors[0].line, 9);
	const by = new Map(drawn.elements.map((e) => [e.id, e]));
	assert.equal(by.get("start").shape, "oval");
	assert.equal(by.get("check").shape, "kite");
	assert.equal(by.get("fin").shape, "ellipse");
	assert.equal(by.get("step").fill, "blue");
	assert.equal(by.get("grp").type, "frame");
	assert.ok(by.get("step").x > by.get("start").x, "left to right");
	const lines = drawn.elements.filter((e) => e.type === "arrow");
	assert.equal(lines.length, 6);
	assert.equal(lines.find((l) => l.label === "Yes").to.id, "fin");
	assert.equal(lines.find((l) => l.label === "Not yet").dash, true);
	assert.equal(lines.filter((l) => l.weight === "l").length, 2);
	assert.equal(sniffLang(flow), "mermaid");
	for (const lang of ["mermaid", "d2", "jsoncanvas"]) {
		const code = pageCode(lang, drawn.elements);
		const again = readCode(lang, code, drawn.elements);
		assert.deepEqual(again.errors, [], lang);
		assert.deepEqual(again.elements, drawn.elements, `${lang} reads back the same page`);
	}
	assert.equal(sniffLang(pageCode("jsoncanvas", drawn.elements)), "jsoncanvas");
	assert.equal(sniffLang("a -> b"), "");
});

test("code laid over a page keeps what is there, places what is new beside it, and leaves what it can't say", () => {
	const page = [
		makeElement("shape", { id: "a", x: 1000, y: 500, w: 160, h: 96, shape: "star", fill: "pink", text: "A" }),
		makeElement("draw", { id: "ink", x: 0, y: 0, w: 10, h: 10, points: [0, 0, 10, 10] }),
		makeElement("shape", { id: "gone", x: 0, y: 300, w: 100, h: 50, text: "Gone" }),
	];
	const { elements, errors } = readCode("mermaid", 'flowchart TD\n    a["A, renamed"] --> b[New]\n', page);
	assert.deepEqual(errors, []);
	const by = new Map(elements.map((e) => [e.id, e]));
	// The star stays a star where it was (Mermaid has no word for it), with its new words.
	assert.deepEqual([by.get("a").x, by.get("a").y, by.get("a").shape, by.get("a").fill, by.get("a").text], [1000, 500, "star", "pink", "A, renamed"]);
	assert.ok(by.get("b").y > 500 && Math.abs(by.get("b").x - 1000) < 200, "the new thing lands under what it is joined to");
	assert.ok(by.has("ink"), "a drawing has no word in Mermaid: it stays");
	assert.equal(by.has("gone"), false);
	// The page as it is can't be wiped by code that says nothing readable.
	assert.equal(readCode("mermaid", "not a diagram", page).elements, null);
	assert.equal(readCode("jsoncanvas", "{ nodes: oops", page).elements, null);
});

test("a Mermaid mind map becomes a tree of curved branches that can fold, and is written back as one", () => {
	const { elements, errors } = readCode("mermaid", "mindmap\n  root((Big idea))\n    Why\n      Because\n      It matters\n    How\n      id1[Step one]\n");
	assert.deepEqual(errors, []);
	const lines = elements.filter((e) => e.type === "line");
	assert.equal(elements.length - lines.length, 6);
	assert.equal(lines.length, 5);
	assert.ok(lines.every((l) => l.route === "curve" && l.from.side === "r" && l.to.side === "l"));
	const root = elements.find((e) => e.id === "root");
	const why = elements.find((e) => e.text === "Why");
	assert.equal(root.shape, "ellipse");
	assert.ok(why.x > root.x + root.w, "children sit to the right");
	const fold = foldInfo(elements.map((e) => (e.id === why.id ? { ...e, collapsed: true } : e)));
	assert.equal(fold.count.get(why.id), 2);
	const code = pageCode("mermaid", elements);
	assert.match(code, /^mindmap\n {2}root\(\("Big idea"\)\)\n {4}/);
	assert.deepEqual(readCode("mermaid", code, elements).elements, elements);
});

test("D2 reads names, shapes, groups and every kind of line; JSON Canvas keeps places, sides and folds", () => {
	const d2 = readCode("d2", 'direction: right\n# a note\na: Hello { shape: circle }\ngrp: My group {\n  c: "See"\n  c -> d: yes\n}\na -> b -> grp.c\na <-> grp: both { style.stroke-dash: 3 }\nb -- a\n');
	assert.deepEqual(d2.errors, []);
	const by = new Map(d2.elements.map((e) => [e.id, e]));
	assert.equal(by.get("a").shape, "ellipse");
	assert.equal(by.get("a").w, by.get("a").h);
	assert.equal(by.get("grp").type, "frame");
	assert.equal(by.get("grp").name, "My group");
	assert.equal(by.get("c").text, "See");
	const lines = d2.elements.filter((e) => e.type === "arrow" || e.type === "line");
	assert.equal(lines.length, 5);
	const both = lines.find((l) => l.label === "both");
	assert.deepEqual([both.startHead, both.endHead, both.dash, both.to.id], [true, true, true, "grp"]);
	assert.equal(lines.find((l) => l.from.id === "b" && l.to.id === "a").type, "line");

	const json = JSON.stringify({
		nodes: [
			{ id: "n1", type: "text", x: 10, y: 20, width: 200, height: 80, text: "One", color: "4", collapsed: true },
			{ id: "n2", type: "link", x: 400, y: 20, width: 200, height: 80, url: "https://example.com" },
			{ id: "g1", type: "group", x: 0, y: 0, width: 700, height: 200, label: "All" },
		],
		edges: [{ id: "e1", fromNode: "n1", fromSide: "bottom", toNode: "n2", toSide: "top", toEnd: "none", label: "to" }, { id: "e2", fromNode: "n1", toNode: "nope" }],
	});
	const jc = readCode("jsoncanvas", json);
	assert.equal(jc.errors.length, 1);
	const n1 = jc.elements.find((e) => e.id === "n1");
	assert.deepEqual([n1.x, n1.y, n1.w, n1.h, n1.fill, n1.collapsed], [10, 20, 200, 80, "green", true]);
	const e1 = jc.elements.find((e) => e.id === "e1");
	assert.deepEqual([e1.type, e1.from.side, e1.to.side, e1.label, e1.route], ["line", "b", "t", "to", "curve"]);
	assert.equal(jc.elements.find((e) => e.id === "g1").name, "All");
	const out = JSON.parse(pageCode("jsoncanvas", jc.elements));
	assert.equal(out.nodes.find((n) => n.id === "n1").collapsed, true);
	assert.equal(out.edges[0].fromSide, "bottom");
});

test("a mind map closes up round a fold and makes room again; other diagrams are left alone", () => {
	const { elements } = readCode("mermaid", "mindmap\n  root((Idea))\n    Why\n      One\n      Two\n      Three\n    How\n    Who\n");
	const of = (list, text) => list.find((e) => e.text === text);
	// As laid out, nothing needs to move.
	const open = mindLayout(elements, "root");
	assert.equal(open.root, "root");
	for (const [id, y] of open.ys) assert.equal(y, elements.find((e) => e.id === id).y, id);
	// Why folded: How and Who come up beside it, the root stays, the hidden aren't placed.
	const shut = elements.map((e) => (e.text === "Why" ? { ...e, collapsed: true } : e));
	const plan = mindLayout(shut, of(shut, "How").id);
	assert.equal(plan.ys.get("root"), of(shut, "Idea").y);
	assert.equal(plan.ys.has(of(shut, "One").id), false);
	const gapOf = (a, b) => plan.ys.get(of(shut, b).id) - (plan.ys.get(of(shut, a).id) + of(shut, a).h);
	assert.equal(gapOf("Why", "How"), 16);
	assert.equal(gapOf("How", "Who"), 16);
	assert.ok(plan.ys.get(of(shut, "Who").id) < of(shut, "Who").y, "Who moved up");
	// Opened again from where it closed to: back where it began.
	const moved = shut.map((e) => (plan.ys.has(e.id) ? { ...e, y: plan.ys.get(e.id) } : e)).map((e) => (e.text === "Why" ? { ...e, collapsed: false } : e));
	const back = mindLayout(moved, "root");
	for (const e of elements) if (e.type === "shape") assert.equal(back.ys.get(e.id), e.y, e.text);
	// A flowchart (lines leave by the foot) and a thing with two ways in aren't mind maps.
	assert.equal(mindLayout(readCode("mermaid", "flowchart TD\n a --> b\n a --> c\n").elements, "a"), null);
	assert.equal(mindLayout(readCode("mermaid", "flowchart LR\n a --> c\n b --> c\n").elements, "c"), null);
});

test("collapsing a thing names the branches under it to fold shut too", () => {
	const { elements } = readCode("mermaid", "mindmap\n  root((Idea))\n    Why\n      One\n        Deep\n      Two\n    How\n      Three\n");
	const id = (text) => elements.find((e) => e.text === text).id;
	const shut = elements.map((e) => (e.id === "root" ? { ...e, collapsed: true } : e));
	assert.deepEqual(foldUnder(shut, "root").sort(), [id("Why"), id("One"), id("How")].sort());
	// Opened again with those folded: only the first step shows.
	const open = elements.map((e) => (foldUnder(shut, "root").includes(e.id) ? { ...e, collapsed: true } : e));
	const hidden = foldInfo(open).hidden;
	assert.equal(hidden.has(id("Why")), false);
	assert.equal(hidden.has(id("How")), false);
	assert.ok(hidden.has(id("One")) && hidden.has(id("Two")) && hidden.has(id("Deep")) && hidden.has(id("Three")));
	assert.deepEqual(foldUnder(elements, "root"), []);
});

test("organizing sets a hand-made map's branches in columns, right to left lines, evenly stacked", () => {
	const box = (id, x, y, extra = {}) => makeElement("shape", { id, x, y, w: 120, h: 48, ...extra });
	const line = (id, from, to, a = "b", b = "t") => makeElement("line", { id, from: { id: from, side: a }, to: { id: to, side: b } });
	// Joined up any old way: lines from feet to heads, things scattered.
	const page = [box("root", 0, 200), box("a", 50, 400), box("b", 300, 0, { w: 200 }), box("a1", 10, 900), box("a2", 700, 20), line("l1", "root", "a"), line("l2", "root", "b"), line("l3", "a", "a1"), line("l4", "a", "a2")];
	const plan = organize(page, "root");
	assert.deepEqual([...plan.sides.values()], [{ from: "r", to: "l" }, { from: "r", to: "l" }, { from: "r", to: "l" }, { from: "r", to: "l" }]);
	// One column for each step out: the first clears the root, the second the widest of the first.
	assert.equal(plan.xs.get("a"), 120 + 96);
	assert.equal(plan.xs.get("b"), 120 + 96);
	assert.equal(plan.xs.get("a1"), 216 + 200 + 96);
	assert.equal(plan.xs.get("a2"), plan.xs.get("a1"));
	assert.equal(plan.xs.has("root"), false);
	// Stacked in the order they sat down the page (b was above a), 16 apart, the root in the middle.
	assert.ok(plan.ys.get("b") < plan.ys.get("a"));
	assert.equal(plan.ys.get("a1") - plan.ys.get("a2"), 48 + 16);
	assert.equal(plan.ys.get("a"), (plan.ys.get("a1") + plan.ys.get("a2")) / 2);
	assert.equal(plan.ys.get("root"), 200);
	// Done once, there is nothing left to move; a branch alone can be set in order too.
	const done = page.map((e) => (plan.sides.has(e.id) ? { ...e, from: { ...e.from, side: "r" }, to: { ...e.to, side: "l" } } : { ...e, x: plan.xs.get(e.id) ?? e.x, y: plan.ys.get(e.id) ?? e.y }));
	const again = organize(done, "root");
	for (const e of done) if (e.type === "shape") assert.deepEqual([again.xs.get(e.id) ?? e.x, again.ys.get(e.id)], [e.x, e.y], e.id);
	assert.equal(organize(page, "a").xs.get("a1"), 50 + 120 + 96);
	// Not a tree (two ways into one thing), or nothing under it: left alone.
	assert.equal(organize([...page, line("l5", "b", "a1")], "root"), null);
	assert.equal(organize(page, "a1"), null);
});

test("a card whose box is reached folds away whole, even when its text has lines leaving it", () => {
	const box = (id, extra = {}) => makeElement("shape", { id, w: 100, h: 50, ...extra });
	const line = (id, from, to) => makeElement("line", { id, from: { id: from, side: "r" }, to: { id: to, side: "l" } });
	// Kyle reaches the card's box (r1); the card's text (t1) leads on to a format (f1).
	const els = [box("kyle", { collapsed: true }), box("r1", { group: "card" }), box("t1", { group: "card" }), box("f1"), line("a", "kyle", "r1"), line("b", "t1", "f1")];
	const fold = foldInfo(els);
	assert.deepEqual([...fold.hidden].sort(), ["a", "b", "f1", "r1", "t1"]);
	// Reached from someone else too: the card stays, whole.
	const kept = [...els, box("karen"), line("c", "karen", "r1")];
	assert.deepEqual([...foldInfo(kept).hidden].sort(), ["a"]);
});

test("a frame folded away by a line takes what is inside it", () => {
	const box = (id, extra = {}) => makeElement("shape", { id, w: 40, h: 20, ...extra });
	const els = [
		box("jere", { collapsed: true, x: -100 }),
		makeElement("frame", { id: "site", x: 0, y: 0, w: 200, h: 100 }),
		box("inside", { x: 10, y: 10 }),
		box("outside", { x: 400, y: 10 }),
		makeElement("line", { id: "l", from: { id: "jere", side: "r" }, to: { id: "site", side: "l" } }),
	];
	const fold = foldInfo(els);
	assert.deepEqual([...fold.hidden].sort(), ["inside", "l", "site"]);
	// It goes where its frame's source goes.
	assert.deepEqual([...fold.under.get("jere")].sort(), ["inside", "l", "site"]);
});

test("copying a frame takes what is inside it, and a collapsed one's copy holds the copies", () => {
	const box = (id, x, y) => makeElement("shape", { id, x, y, w: 40, h: 20 });
	const all = [
		makeElement("frame", { id: "f", x: 0, y: 0, w: 200, h: 100 }),
		box("a", 10, 10),
		box("b", 100, 10),
		box("out", 500, 500),
		makeElement("line", { id: "l", x1: 50, y1: 20, x2: 100, y2: 20, from: { id: "a", side: "r" }, to: { id: "b", side: "l" } }),
		makeElement("line", { id: "far", x1: 50, y1: 20, x2: 500, y2: 510, from: { id: "a", side: "r" }, to: { id: "out", side: "l" } }),
	];
	const picked = withHeld(all, [all[0]]);
	assert.deepEqual(picked.map((e) => e.id), ["f", "a", "b", "l"]);
	// A collapsed frame holds what it has folded away, wherever that lies.
	const shut = [{ ...all[0], collapsed: true, fullH: 100, h: 32, holds: ["a", "b", "out"] }, ...all.slice(1)];
	const withAway = withHeld(shut, [shut[0]]);
	assert.deepEqual(withAway.map((e) => e.id).sort(), ["a", "b", "f", "far", "l", "out"]);
	const copies = cloneElements(withAway, 24, 24);
	const frame = copies.find((c) => c.type === "frame");
	assert.equal(frame.holds.length, 3);
	assert.ok(frame.holds.every((id) => copies.some((c) => c.id === id) && !withAway.some((e) => e.id === id)));
});

test("a color picked by hand is kept, and drawn as picked", () => {
	const el = normalizeElement({ id: "t1", type: "text", text: "Hi", textColor: "#FF6600" });
	assert.equal(el.textColor, "#ff6600");
	assert.equal(normalizeElement({ id: "t2", type: "text", textColor: "#ff66" }).textColor, "ink");
	assert.equal(colorHex("#ff6600", 0), "#ff6600");
	assert.equal(colorHex("#ff6600", 2), "#ff6600");
	// Its light fill is washed toward the page.
	assert.equal(colorHex("#ff6600", 1, "light"), "#ffe0cc");
	assert.equal(colorHex("red", 0), "#d22b24");
});

test("bold, italic, underline and strike are kept, and go through code", () => {
	const el = normalizeElement({ id: "t1", type: "text", text: "Hi", bold: true, italic: "yes", strike: true });
	assert.equal(el.bold, true);
	assert.equal(el.italic, false);
	assert.equal(el.strike, true);
	const doc = { v: 1, pages: [{ id: "p1", name: "Page 1", elements: [el, normalizeElement({ id: "s1", type: "shape", text: "Box", underline: true, fill: "#123456" })] }] };
	const code = docCode(doc);
	assert.match(code, /bold=1/);
	assert.match(code, /fill=#123456/);
	const back = parseCode(code).doc.pages[0].elements;
	assert.equal(back[0].bold, true);
	assert.equal(back[0].strike, true);
	assert.equal(back[1].underline, true);
	assert.equal(normalizeElement(back[1]).fill, "#123456");
});

// The board from the report: three boxes in a column, an arrow from the foot of
// the lowest round to the left side of the top one.
function loopBoard() {
	const boxes = [
		{ id: "a", type: "shape", x: -288, y: -176, w: 160, h: 112 },
		{ id: "c", type: "shape", x: -288, y: 176, w: 160, h: 112 },
	].map((e) => normalizeElement(e));
	const byId = new Map(boxes.map((e) => [e.id, e]));
	const arrow = normalizeElement({ id: "l", type: "arrow", route: "elbow", from: { id: "c", side: "b" }, to: { id: "a", side: "l" }, split: -0.03, endHead: true });
	return { boxes, byId, arrow };
}
const square = (pts) => pts.every((p, i) => !i || Math.abs(p[0] - pts[i - 1][0]) < 0.01 || Math.abs(p[1] - pts[i - 1][1]) < 0.01);

test("shaping an elbow by hand keeps it as drawn, then slides one piece", () => {
	const { byId, arrow } = loopBoard();
	const before = linePoints(arrow, byId);
	// The upright piece on the left (the third of four).
	const k = before.findIndex((p, i) => i && p[0] === before[i - 1][0] && p[0] < -300) - 1;
	const shaped = shapeElbow(before, k);
	Object.assign(arrow, { runs: shaped.runs, runsFrom: shaped.runsFrom });
	assert.deepEqual(linePoints(arrow, byId), before);
	const runs = arrow.runs.slice();
	runs[shaped.idx] = -400;
	arrow.runs = runs;
	const after = linePoints(arrow, byId);
	assert.ok(square(after));
	assert.ok(after.some((p) => p[0] === -400));
	// Its ends still hold to the boxes.
	assert.deepEqual(after[0], [-208, 288]);
	assert.deepEqual(after[after.length - 1], [-288, -120]);
});

test("sliding a piece through an end puts in new turns, and a bent line can bend more", () => {
	const { byId, arrow } = loopBoard();
	const before = linePoints(arrow, byId);
	// The last piece, into the top box's left side.
	const shaped = shapeElbow(before, before.length - 2);
	Object.assign(arrow, { runs: shaped.runs, runsFrom: shaped.runsFrom });
	const runs = arrow.runs.slice();
	runs[shaped.idx] = -150; // up past the box's middle
	arrow.runs = runs;
	const after = linePoints(arrow, byId);
	assert.equal(after.length, before.length + 2);
	assert.ok(square(after));
	// It still goes into the left side across, from the left.
	const [p, q] = after.slice(-2);
	assert.equal(p[1], q[1]);
	assert.ok(p[0] < q[0]);
	// Again on the new turns: more pieces, still square.
	const more = shapeElbow(after, 1);
	assert.ok(more);
	Object.assign(arrow, { runs: more.runs, runsFrom: more.runsFrom });
	assert.ok(square(linePoints(arrow, byId)));
});

test("a straight elbow can be bent, and pieces slid flat are taken out", () => {
	const a = [0, 0];
	const b = [200, 0];
	const pts = [a, b];
	const shaped = shapeElbow(pts, 0);
	const sides = { runs: shaped.runs.slice(), runsFrom: shaped.runsFrom };
	assert.equal(elbowRuns(a, b, sides).length, 5);
	sides.runs[shaped.idx] = 60;
	const bent = routePoints(a, b, "elbow", sides);
	assert.equal(bent.length, 6);
	assert.ok(square(bent));
	// Slid back flat: its runs are taken out and the route is worked out again.
	sides.runs[shaped.idx] = 0;
	assert.deepEqual(tidyRuns(a, b, sides), { runs: [], runsFrom: "" });
});

test("an elbow's pieces move with it and go through code", () => {
	const el = normalizeElement({ id: "l", type: "arrow", route: "elbow", x1: 0, y1: 0, x2: 200, y2: 100, runs: [50, 80], runsFrom: "x" });
	moveBy(el, 10, 20);
	assert.deepEqual(el.runs, [60, 100]);
	const code = docCode({ v: 1, pages: [{ id: "p1", name: "Page 1", elements: [el] }] });
	assert.match(code, /runsFrom=x runs="60 100"/);
	const back = parseCode(code).doc.pages[0].elements[0];
	assert.deepEqual([back.runs, back.runsFrom], [[60, 100], "x"]);
	assert.deepEqual(normalizeElement({ ...el, runs: [1, "x"] }).runs, []);
	assert.deepEqual(normalizeElement({ ...el, runsFrom: "z" }).runs, []);
	assert.deepEqual(lineSides(el).runs, [60, 100]);
	assert.ok(lineEnds(el, new Map()));
});

test("an elbow arrow with no length yet still has two ends, so its heads can be drawn", async () => {
	const { linePath } = await import("../src/views/canvas/render.js");
	for (const route of ["straight", "elbow", "arc", "curve"]) {
		const el = { type: "line", x1: 40, y1: 60, x2: 40, y2: 60, route };
		const { start, end } = linePath(el, new Map());
		assert.deepEqual([start[0], end[0]], [[40, 60], [40, 60]], route);
		assert.ok(start[1] && end[1], route);
	}
	assert.deepEqual(routePoints([40, 60], [40, 60], "elbow"), [[40, 60], [40, 60]]);
});
