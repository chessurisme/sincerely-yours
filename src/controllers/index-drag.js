// Moving entries by hand on an Index's page.
import { isManual, treeEntries, wouldLoop } from "../models/index-rules.js";
import { addToIndex, entryFacts, findIndex, moveInIndex, rememberIndexes, removeFromIndex, sortIndex } from "../models/indexes.js";
import { state } from "../models/state.js";
import { haptic } from "../utils/haptics.js";
import { toast } from "../views/components/sheet.js";
import { parseHash } from "./route.js";
import { changed, detailEl, indexById, noteById } from "./index-parts.js";

// Hold a card or a section (or grab a grip in My order) and drag it: a copy
// follows the pointer. Dropped on another entry of the same list, it takes
// that place, and the list turns to My order if it was sorted. Dropped on the
// middle of a section's row, it moves into that section.

const HOLD_MS = 450;
let press = null;
let drag = null;
let swallowClick = false;

/** Where the pointer is over: { el, how: "before" | "after" | "into" }, or null. */
function dropAt(x, y) {
	const hit = document.elementFromPoint(x, y);
	const target = hit?.closest("[data-entry-id]");
	if (!target || !detailEl.contains(target) || target === drag.item || drag.item.contains(target)) return null;
	const same = target.closest("[data-owner]") === drag.list;
	const row = target.matches(".index-tree__branch") ? target.querySelector(".index-tree__row") : target;
	const box = row.getBoundingClientRect();
	const at = (y - box.top) / box.height;
	if (target.dataset.entry === "index" && row.contains(hit)) {
		if (at > 0.25 && at < 0.75) return { el: target, how: "into" };
	}
	return { el: target, how: at < 0.5 ? "before" : "after", other: !same };
}

function paintDrop(next) {
	const was = drag.drop;
	if (was?.el === next?.el && was?.how === next?.how) return;
	was?.el.classList.remove("index-drop--before", "index-drop--after", "index-drop--into");
	if (next) next.el.classList.add(`index-drop--${next.how}`);
	drag.drop = next;
}

function beginDrag(e, item) {
	const list = item.closest("[data-owner]");
	if (!list) return;
	const box = item.getBoundingClientRect();
	const ghost = item.cloneNode(true);
	ghost.classList.add("index-ghost");
	ghost.removeAttribute("data-entry-id");
	Object.assign(ghost.style, { width: `${box.width}px`, left: `${box.left}px`, top: `${box.top}px` });
	ghost.setAttribute("aria-hidden", "true");
	document.body.append(ghost);
	item.classList.add("index-dragging");
	drag = { item, list, ghost, dx: e.clientX - box.left, dy: e.clientY - box.top, drop: null, pointer: e.pointerId };
	haptic("press");
}

function moveGhost(e) {
	drag.ghost.style.translate = `${e.clientX - drag.dx - parseFloat(drag.ghost.style.left)}px ${e.clientY - drag.dy - parseFloat(drag.ghost.style.top)}px`;
	paintDrop(dropAt(e.clientX, e.clientY));
}

async function finishDrag(cancel) {
	const { item, list, ghost, drop } = drag;
	paintDrop(null);
	drag = null;
	ghost.remove();
	item.classList.remove("index-dragging");
	swallowClick = true;
	setTimeout(() => (swallowClick = false), 0);
	if (cancel || !drop) return;
	const owner = list.dataset.owner;
	const kind = item.dataset.entry;
	const id = item.dataset.entryId;
	if (drop.how === "into") return moveInto(owner, kind, id, drop.el.dataset.entryId);
	const entriesOf = (ul) => [...ul.querySelectorAll("[data-entry-id]")].filter((x) => x.closest("[data-owner]") === ul);
	if (drop.other) {
		// Into another list, at that place: out of a section, or into one.
		const there = drop.el.closest("[data-owner]");
		const to = entriesOf(there).indexOf(drop.el) + (drop.how === "after" ? 1 : 0);
		return relocate(owner, kind, id, there.dataset.owner, to);
	}
	const items = entriesOf(list);
	const from = items.indexOf(item);
	let to = items.indexOf(drop.el) + (drop.how === "after" ? 1 : 0);
	if (to > from) to--;
	if (from < 0 || to === from) return;
	const index = findIndex(owner);
	if (!index) return;
	rememberIndexes([owner], "move");
	if (!isManual(index)) {
		// Moved by hand: the list keeps the order it showed, then this move.
		await sortIndex(owner, { by: "manual", dir: "asc" });
		toast("Now in My order. Ctrl+Z puts it back.");
	}
	await moveLive(owner, from, to);
}

/**
 * Moves an entry from Index `from` to Index `to`, at place `at` among what
 * `to` shows (left where it lands when `at` is null). A place turns `to` to My order.
 */
export async function relocate(from, kind, id, to, at = null) {
	if (from === to) return;
	const target = findIndex(to);
	if (!target) return;
	if (kind === "index" && (id === to || wouldLoop(state.indexes, to, id))) return toast("A section can't go inside itself");
	rememberIndexes([from, to], "move");
	if (at !== null && !isManual(target)) await sortIndex(to, { by: "manual", dir: "asc" });
	await addToIndex(to, kind, id);
	await removeFromIndex(from, kind, id);
	// Added first in the list; then to its place.
	if (at !== null && at > 0) await moveLive(to, 0, at);
	else changed();
	toast(`Moved to ${target.name}. Ctrl+Z puts it back.`);
}

/** Moves an entry from one Index into a section (another Index). */
async function moveInto(owner, kind, id, sectionId) {
	const section = findIndex(sectionId);
	if (!section || sectionId === owner) return;
	if (kind === "index" && (id === sectionId || wouldLoop(state.indexes, sectionId, id))) return toast("A section can't go inside itself");
	rememberIndexes([owner, sectionId], "move");
	await addToIndex(sectionId, kind, id);
	await removeFromIndex(owner, kind, id);
	changed();
	toast(`Moved into ${section.name}`);
}

/** Moves among the entries shown (a gone card is left where it is in the stored list). */
async function moveLive(id, from, to) {
	const index = findIndex(id);
	if (!index) return;
	// The order shown: pinned sections lead it.
	const live = treeEntries(index, noteById(), indexById(), entryFacts());
	const at = (i) => index.entries.indexOf(live[i]);
	await moveInIndex(id, at(from), at(to));
	changed();
}

function pointerDown(e) {
	if (e.button > 0 || drag) return;
	const grip = e.target.closest("[data-grip]");
	const item = e.target.closest("[data-entry-id]");
	if (!item || !detailEl.contains(item)) return;
	if (grip) {
		// A grip moves at once (My order, a mouse or a finger).
		e.preventDefault();
		beginDrag(e, item);
		return;
	}
	// Anything else waits for a held press; its "···" and ID buttons stay buttons.
	if (e.target.closest(".index-tree__more, .index-tree__id, .index-tree__song")) return;
	const start = { x: e.clientX, y: e.clientY };
	press = { item, start, pointer: e.pointerId, timer: setTimeout(() => {
		if (!press) return;
		press = null;
		beginDrag({ clientX: start.x, clientY: start.y, pointerId: e.pointerId }, item);
	}, HOLD_MS) };
}

function pointerMove(e) {
	if (press && Math.hypot(e.clientX - press.start.x, e.clientY - press.start.y) > 8) {
		clearTimeout(press.timer);
		press = null;
	}
	if (drag) moveGhost(e);
}

function pointerUp(e, cancel = false) {
	if (press) {
		clearTimeout(press.timer);
		press = null;
	}
	if (drag) finishDrag(cancel || e.type === "pointercancel");
}

/** Whether something is held or being dragged. */
export const isHolding = () => !!(press || drag);

/** Hears the drags on an Index's page. */
export function wireDrag() {
	detailEl.addEventListener("pointerdown", pointerDown);
	document.addEventListener("pointermove", pointerMove);
	document.addEventListener("pointerup", (e) => pointerUp(e));
	document.addEventListener("pointercancel", (e) => pointerUp(e, true));
	// Held, a finger drags instead of scrolling the page; Escape puts it back.
	document.addEventListener("touchmove", (e) => drag && e.cancelable && e.preventDefault(), { passive: false });
	document.addEventListener("keydown", (e) => e.key === "Escape" && drag && finishDrag(true));
	detailEl.addEventListener("contextmenu", (e) => (press || drag) && e.preventDefault());
	detailEl.addEventListener("click", (e) => {
		if (!swallowClick) return;
		e.preventDefault();
		e.stopImmediatePropagation();
	}, true);
	detailEl.addEventListener("keydown", async (e) => {
		const grip = e.target.closest("[data-grip]");
		if (!grip || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
		e.preventDefault();
		const grips = [...detailEl.querySelectorAll("[data-grip]")];
		const from = grips.indexOf(grip);
		const to = from + (e.key === "ArrowUp" ? -1 : 1);
		if (to < 0 || to >= grips.length) return;
		await moveLive(parseHash().path.slice(6), from, to);
		detailEl.querySelectorAll("[data-grip]")[to]?.focus({ preventScroll: true });
	});
}
