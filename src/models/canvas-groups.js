// Groups on the board, and copies of what is picked.
import { bounds, contains, moveBy } from "./canvas-boxes.js";
import { isLinear, newId } from "./canvas.js";

/** Makes `list` one group, `id`. A group already there stays inside it as a smaller group, not merged away. */
export function groupInto(list, id) {
	for (const e of list) {
		if (e.group) e.sub = e.sub || e.group;
		e.group = id;
	}
}

/** Takes one level off each: a smaller group inside becomes the group, or the thing is left free. */
export function peelGroup(list) {
	for (const e of list) {
		if (e.sub) {
			e.group = e.sub;
			delete e.sub;
		} else delete e.group;
	}
}

/**
 * The picked things and, for each picked frame, what it holds (a collapsed one
 * holds what it has folded away) and the lines between those: what copying or
 * duplicating a frame should take.
 */
export function withHeld(all, list) {
	const ids = new Set(list.map((e) => e.id));
	for (const f of list) {
		if (f.type !== "frame") continue;
		const box = bounds(f);
		for (const id of f.holds || []) ids.add(id);
		for (const e of all) if (e.id !== f.id && contains(box, bounds(e))) ids.add(e.id);
	}
	for (const e of all) if (isLinear(e) && !ids.has(e.id) && e.from && e.to && ids.has(e.from.id) && ids.has(e.to.id)) ids.add(e.id);
	return all.filter((e) => ids.has(e.id));
}

/** Copies of elements with new ids (lines between them held to the copies; a group gets a new id), moved by dx, dy. */
export function cloneElements(list, dx = 0, dy = 0) {
	const ids = new Map(list.map((e) => [e.id, newId()]));
	const groups = new Map();
	return list.map((e) => {
		const c = JSON.parse(JSON.stringify(e));
		c.id = ids.get(e.id);
		if (c.group) {
			if (!groups.has(c.group)) groups.set(c.group, newId("g"));
			c.group = groups.get(c.group);
		}
		if (c.sub) {
			if (!groups.has(c.sub)) groups.set(c.sub, newId("g"));
			c.sub = groups.get(c.sub);
		}
		delete c.locked;
		if (Array.isArray(c.holds)) c.holds = c.holds.map((id) => ids.get(id)).filter(Boolean);
		if (Array.isArray(c.kids)) c.kids = c.kids.map((id) => ids.get(id)).filter(Boolean);
		moveBy(c, dx, dy);
		if (isLinear(c)) {
			c.from = c.from && ids.has(c.from.id) ? { ...c.from, id: ids.get(c.from.id) } : null;
			c.to = c.to && ids.has(c.to.id) ? { ...c.to, id: ids.get(c.to.id) } : null;
		}
		return c;
	});
}
