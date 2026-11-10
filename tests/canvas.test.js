import { test } from "node:test";
import assert from "node:assert/strict";
import { cloneElements, docCode, makeElement, newDoc, normalizeCanvas, parseCode, routePoints } from "../src/models/canvas.js";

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
