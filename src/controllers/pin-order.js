// Reordering the side panel's Pinned list by hand. Grab a pinned box or card
// (on a phone, press and hold first, so a finger can still scroll) and it
// lifts and follows the pointer up or down while the others slide aside.
// Boxes move among boxes, cards among cards; a card let go over a box (a
// pinned one, or one on the Shelf) goes into it instead (controllers/drop-to-box.js). Let go, and it takes a pin time
// between its new neighbors (models/board.js: pinPlaces), so Home's
// pinned row and the Shelf keep the same order, and it syncs like any pin.
// Every size is read once, when the drag begins.
import { boardNotes, pinPlaces, setPinTime } from "../models/board.js";
import { withoutPrivate } from "../models/private-cards.js";
import { findBox, orderBoxes, setBoxPinTime } from "../models/shelf.js";
import { state } from "../models/state.js";
import { $ } from "../views/dom.js";
import { reduceMotion } from "../views/media-queries.js";
import { refreshShelf } from "../views/shelf.js";
import { renderThread } from "../views/thread/thread.js";
import { boxAt, dropInBox, lightBox } from "./drop-to-box.js";
import { markDirty } from "./sync.js";
import { changeIndex } from "../models/indexes.js";
import { renderPins } from "../views/pins.js";
import { haptic } from "../utils/haptics.js";

const START_PX = 6;
const HOLD_MS = 350; // a finger's press before it lifts
const root = document.documentElement;

const kindOf = (li) => (li.dataset.indexRow ? "index" : li.dataset.boxRow ? "box" : "card");
const idOf = (li) => li.dataset.indexRow || li.dataset.boxRow || li.dataset.cardRow;

export function initPinOrder() {
	const list = $("#side-pins");
	list.addEventListener("pointerdown", (e) => {
		const item = e.target.closest("#side-pins > li");
		if (!item || e.button !== 0 || e.target.closest("[data-card-more], [data-box-more], [data-index-more], [data-side-fold], input")) return;
		const x0 = e.clientX;
		const y0 = e.clientY;
		const touch = e.pointerType === "touch";
		let drag = null;
		let held = !touch;
		const timer = touch ? setTimeout(() => {
			held = true;
			drag = begin(list, item, y0);
		}, HOLD_MS) : 0;
		const move = (ev) => {
			if (!drag) {
				const far = Math.hypot(ev.clientX - x0, ev.clientY - y0) > START_PX;
				if (!held) {
					// A finger that moves before the hold is scrolling.
					if (far) stop();
					return;
				}
				if (!far) return;
				drag = begin(list, item, y0);
			}
			ev.preventDefault();
			follow(drag, ev.clientX, ev.clientY);
		};
		const up = () => {
			stop();
			if (drag) finish(drag);
		};
		const key = (ev) => {
			if (ev.key !== "Escape" || !drag) return;
			ev.preventDefault();
			stop();
			drag.to = drag.from;
			drag.box = null;
			lightBox(null);
			finish(drag);
		};
		function stop() {
			clearTimeout(timer);
			removeEventListener("pointermove", move);
			removeEventListener("pointerup", up);
			removeEventListener("pointercancel", up);
			removeEventListener("keydown", key, true);
		}
		addEventListener("pointermove", move, { passive: false });
		addEventListener("pointerup", up);
		addEventListener("pointercancel", up);
		addEventListener("keydown", key, true);
	});
	// A held finger mustn't scroll the panel or open the phone's menu.
	list.addEventListener("touchmove", (e) => root.classList.contains("pin-dragging") && e.preventDefault(), { passive: false });
	list.addEventListener("contextmenu", (e) => root.classList.contains("pin-dragging") && e.preventDefault());
}

/** Lifts the item: measures it and the others of its kind once. */
function begin(list, item, y0) {
	const kind = kindOf(item);
	const items = [...list.children].filter((li) => kindOf(li) === kind);
	const boxes = items.map((li) => li.getBoundingClientRect());
	const from = items.indexOf(item);
	item.classList.add("side-pin--lifted");
	root.classList.add("pin-dragging");
	haptic("press");
	return { kind, item, items, boxes, from, to: from, y0, h: boxes[from].height };
}

function follow(d, x, y) {
	// A card over a box: that box lights, and the list stays as it was.
	if (d.kind === "card") {
		d.box = boxAt(document.elementFromPoint(x, y));
		lightBox(d.box);
		d.item.classList.toggle("side-pin--boxing", !!d.box);
	}
	const dy = y - d.y0;
	const top = d.boxes[0].top - d.boxes[d.from].top;
	const bottom = d.boxes[d.boxes.length - 1].bottom - d.boxes[d.from].bottom;
	const by = Math.max(top, Math.min(bottom, dy));
	d.item.style.translate = `0 ${by}px`;
	// The slot it would take: how many of the others have their middle above its middle.
	const mid = d.boxes[d.from].top + d.h / 2 + by;
	let to = 0;
	d.boxes.forEach((r, i) => {
		if (i !== d.from && r.top + r.height / 2 < mid) to++;
	});
	if (to === d.to) return;
	d.to = to;
	// Those it passed slide the other way, by its height.
	d.items.forEach((li, i) => {
		if (i === d.from) return;
		const shift = i < d.from && i >= to ? d.h : i > d.from && i <= to ? -d.h : 0;
		li.style.translate = shift ? `0 ${shift}px` : "";
	});
}

/** Lets go: the moved item takes a pin time between its new neighbors, and the list is drawn again in that order. */
async function finish(d) {
	const swallow = (e) => e.stopPropagation();
	addEventListener("click", swallow, { capture: true, once: true });
	setTimeout(() => removeEventListener("click", swallow, { capture: true }), 0);
	const settle = () => {
		for (const li of d.items) li.style.translate = "";
		d.item.classList.remove("side-pin--lifted", "side-pin--boxing");
		root.classList.remove("pin-dragging");
	};
	if (d.box) {
		settle();
		return dropInBox(d.box.id, idOf(d.item));
	}
	if (d.to === d.from) {
		d.item.style.translate = "";
		setTimeout(settle, reduceMotion.matches ? 0 : 200);
		return;
	}
	// The order as it is (newest pin first), without the moved one, then its new neighbors.
	const id = idOf(d.item);
	if (d.kind === "index") {
		settle();
		return placeIndex(id, d.to);
	}
	const order = (d.kind === "box" ? orderBoxes(state.boxes.filter((b) => b.pinnedAt)) : withoutPrivate(boardNotes())).filter((x) => x.id !== id);
	const { when, moved } = pinPlaces(
		order.map((x) => x.pinnedAt),
		d.to,
	);
	settle();
	const setTime = d.kind === "box" ? setBoxPinTime : setPinTime;
	if (d.kind === "box" && !findBox(id)) return;
	await setTime(id, when);
	for (const m of moved) await setTime(order[m.index].id, m.pinnedAt);
	if (d.kind === "box") refreshShelf();
	else renderThread({ keepScroll: true });
	markDirty({ now: true });
}

/** A pinned Index takes a pin time between its new neighbors, so the Index list follows too. */
async function placeIndex(id, to) {
	const order = (state.indexes || []).filter((x) => x.pinnedAt && x.id !== id).sort((a, b) => (a.pinnedAt < b.pinnedAt ? 1 : -1));
	const { when, moved } = pinPlaces(
		order.map((x) => x.pinnedAt),
		to,
	);
	const pinAt = (xid, pinnedAt) => changeIndex(xid, (x) => (x.pinnedAt ? { ...x, pinnedAt } : x));
	await pinAt(id, when);
	for (const m of moved) await pinAt(order[m.index].id, m.pinnedAt);
	renderPins();
	window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added: 0 } }));
	markDirty({ now: true });
}
