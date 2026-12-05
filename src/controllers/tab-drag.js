// Dragging a tab, or a tab group by its chip (controllers/strip.js hands it
// the tabs). The tab lifts off its row and follows the pointer, tilted a
// little, while the row closes up behind it. Over a row of tabs, the tabs
// make room where it would land; held over the middle of another tab, that
// tab lights and a drop puts the two in a group (models/tabs.js: groupWith).
// A tab dragged out of its group's tabs leaves the group; one dropped inside
// a group joins it. A chip carries its whole group, tabs and all.
// Over a pane, a tinted area shows what a drop does: its left or right side
// splits the pane there (models/tabs.js: splitTo, splitGroupTo), its middle
// moves the tab or group into that pane. On release it takes its new place;
// Escape, or a drop on nothing, sends it back. Every size is read once, when
// the drag begins, so moving the pointer never lays the page out again.
import { MAX_PANES, groupPane, groupWith, moveGroup, moveTab, paneOf, paneSpans, splitGroupTo, splitTo } from "../models/tabs.js";
import { reduceMotion } from "../views/media-queries.js";
import { roomLeft, roomWidth, strip } from "../views/strip.js";

const START_PX = 6; // a smaller move is still a click
const EDGE = 0.3; // the share of a pane, at each side, that splits it
const JOIN = 0.25; // a tab's middle, past this share at each side, groups with it
const GAP = 2; // between two tabs (.strip__tabs gap)
const ms = (n) => (reduceMotion.matches ? 0 : n);
const root = document.documentElement;

/** Starts listening for tab drags. `get` gives the tabs now; `set` takes new ones and draws them. */
export function initTabDrag({ get, set }) {
	strip.addEventListener("pointerdown", (e) => {
		const tab = e.target.closest(".strip__tab, .strip__group");
		if (!tab || e.button !== 0 || e.target.closest("[data-tab-close]")) return;
		const x0 = e.clientX;
		const y0 = e.clientY;
		let drag = null;
		const move = (ev) => {
			if (!drag) {
				if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < START_PX) return;
				drag = begin(tab, x0, y0, get());
				if (!drag) return stop();
			}
			follow(drag, ev.clientX, ev.clientY, get());
		};
		const up = () => {
			stop();
			if (drag) finish(drag, get, set);
		};
		const key = (ev) => {
			if (ev.key !== "Escape" || !drag) return;
			ev.preventDefault();
			stop();
			drag.spot = null;
			finish(drag, get, set);
		};
		function stop() {
			removeEventListener("pointermove", move);
			removeEventListener("pointerup", up);
			removeEventListener("pointercancel", up);
			removeEventListener("keydown", key, true);
		}
		addEventListener("pointermove", move);
		addEventListener("pointerup", up);
		addEventListener("pointercancel", up);
		addEventListener("keydown", key, true);
	});
}

/** Lifts the tab or group: measures the rows and panes once, and puts a floating copy under the pointer. */
function begin(el, x0, y0, tabs) {
	const gid = el.classList.contains("strip__group") ? el.dataset.groupId : null;
	const id = gid ? null : el.dataset.tabId;
	if (gid ? !groupPane(tabs, gid) : !paneOf(tabs, id)) return null;
	const from = el.getBoundingClientRect();
	const bar = strip.getBoundingClientRect();
	const rows = [...strip.querySelectorAll(".strip__pane")].map((row) => ({
		pane: row.dataset.paneId,
		box: row.getBoundingClientRect(),
		items: [...row.querySelector(".strip__tabs").children].map((item) => ({
			el: item,
			chip: item.classList.contains("strip__group"),
			id: item.dataset.tabId || null,
			group: item.dataset.groupId || item.dataset.group || null,
			folded: item.classList.contains("strip__group--folded"),
			pinned: item.classList.contains("strip__tab--pinned"),
			box: item.getBoundingClientRect(),
		})),
	}));
	// What moves: the tab, or the chip with every tab of its group.
	const lifted = rows.flatMap((r) => r.items).filter((it) => (gid ? it.group === gid : it.id === id));
	const ghost = el.cloneNode(true);
	ghost.classList.add("strip__ghost");
	if (gid) {
		ghost.classList.add("strip__ghost--group");
		const n = lifted.length - 1;
		if (n > 0 && !ghost.querySelector(".strip__group-count")) ghost.insertAdjacentHTML("beforeend", `<span class="strip__group-count">${n}</span>`);
	}
	ghost.removeAttribute("data-tab-id");
	ghost.removeAttribute("data-group-id");
	ghost.setAttribute("aria-hidden", "true");
	if (!gid) {
		ghost.style.width = `${from.width}px`;
		ghost.style.height = `${from.height}px`;
	}
	ghost.style.translate = `${from.left}px ${from.top}px`;
	document.body.append(ghost);
	const zone = document.createElement("div");
	zone.className = "tab-zone";
	zone.setAttribute("aria-hidden", "true");
	zone.innerHTML = `<span class="tab-zone__label"></span>`;
	document.body.append(zone);
	for (const it of lifted) it.el.classList.add("strip__tab--lifted");
	root.classList.add("tab-dragging");
	// The lift itself: the copy grows and tilts a little as it leaves the row.
	requestAnimationFrame(() => ghost.classList.add("strip__ghost--up"));
	const w = lifted.reduce((sum, it) => sum + it.box.width + GAP, 0);
	return { id, gid, lifted: new Set(lifted.map((it) => it.el)), ghost, zone, bar, rows, dx: x0 - from.left, dy: y0 - from.top, w, spot: null, raw: null, lit: null };
}

/** A row's items, without what is being dragged, each at the place it would take with the gap closed. */
function packed(d, row) {
	const others = row.items.filter((it) => !d.lifted.has(it.el));
	let x = row.items[0]?.box.left ?? 0;
	return others.map((it) => {
		const at = { ...it, left: x, right: x + it.box.width };
		x += it.box.width + GAP;
		return at;
	});
}

/** Where a drop at (x, y) would put the tab or group, or null for nowhere. */
function spotAt(d, x, y, tabs) {
	if (y <= d.bar.bottom + 6) {
		const row = d.rows.find((r) => x >= r.box.left && x < r.box.right);
		if (!row) return null;
		const others = packed(d, row);
		// Over the middle of another tab: group with it.
		const over = d.id && others.find((it) => it.id && !it.pinned && x >= it.left + it.box.width * JOIN && x <= it.right - it.box.width * JOIN);
		const self = d.id && paneOf(tabs, d.id)?.list.find((t) => t.id === d.id);
		if (over && !self?.pinned) return { kind: "join", pane: row.pane, target: over.id };
		let index = others.filter((it) => (it.left + it.right) / 2 < x).length;
		// A whole group never lands inside another: it goes before or after it.
		if (d.gid) {
			if (others[index - 1]?.chip) index--;
			while (index > 0 && others[index]?.group && others[index - 1]?.group === others[index].group) index++;
		}
		return { kind: "row", pane: row.pane, index, others };
	}
	const left = roomLeft();
	const width = roomWidth();
	if (x < left) return null;
	const spans = paneSpans(tabs);
	const at = (x - left) / width;
	const span = spans.find((s) => at >= s.x && at < s.x + s.f) || spans[spans.length - 1];
	const within = (at - span.x) / span.f;
	const kind = within < EDGE ? "left" : within > 1 - EDGE ? "right" : "into";
	const from = d.gid ? groupPane(tabs, d.gid) : paneOf(tabs, d.id);
	const own = from.id === span.id;
	const moving = d.gid ? from.list.filter((t) => t.group === d.gid).length : 1;
	const whole = moving === from.list.length;
	if (kind === "into" && own) return null;
	if (kind !== "into" && own && whole) return null;
	if (kind !== "into" && !whole && tabs.panes.length >= MAX_PANES) return { kind: "full", pane: span.id, span, left, width };
	return { kind, pane: span.id, span, left, width };
}

const LABEL = { left: "Split left", right: "Split right", into: "Move here", full: `Up to ${MAX_PANES} panes` };
const GROUP_LABEL = { ...LABEL, into: "Move group here" };

function follow(d, x, y, tabs) {
	d.ghost.style.translate = `${x - d.dx}px ${y - d.dy}px`;
	const spot = spotAt(d, x, y, tabs);
	const was = d.raw;
	d.raw = spot;
	d.spot = spot && spot.kind !== "full" ? spot : null;
	if (spot?.kind === was?.kind && spot?.pane === was?.pane && spot?.index === was?.index && spot?.target === was?.target) return;
	// While over a tab to group with, the row stays closed up so the tab stays under the pointer.
	shiftRows(d, spot?.kind === "row" ? spot : null);
	showZone(d, spot && spot.kind !== "row" && spot.kind !== "join" ? spot : null);
	d.lit?.classList.remove("strip__tab--join");
	d.lit = spot?.kind === "join" ? strip.querySelector(`[data-tab-id="${CSS.escape(spot.target)}"]`) : null;
	d.lit?.classList.add("strip__tab--join");
	d.ghost.classList.toggle("strip__ghost--join", !!d.lit);
}

/** The tabs make room where the dragged one would land and close the old gap. */
function shiftRows(d, spot) {
	for (const row of d.rows) {
		const k = spot && spot.pane === row.pane ? spot.index : Infinity;
		packed(d, row).forEach((it, j) => {
			const by = it.left + (j >= k ? d.w : 0) - it.box.left;
			it.el.style.translate = Math.abs(by) > 0.5 ? `${by}px 0` : "";
		});
	}
}

/** The tinted area over a pane: its half for a split, all of it for a move. */
function showZone(d, spot) {
	if (!spot) {
		d.zone.classList.remove("tab-zone--on");
		return;
	}
	const top = d.bar.bottom;
	const paneLeft = spot.left + spot.span.x * spot.width;
	const paneWidth = spot.span.f * spot.width;
	const half = spot.kind === "left" || spot.kind === "right";
	const left = spot.kind === "right" ? paneLeft + paneWidth / 2 : paneLeft;
	const s = d.zone.style;
	s.left = `${left + 6}px`;
	s.top = `${top + 6}px`;
	s.width = `${(half ? paneWidth / 2 : paneWidth) - 12}px`;
	s.height = `${innerHeight - top - 12}px`;
	d.zone.classList.toggle("tab-zone--full", spot.kind === "full");
	d.zone.firstElementChild.textContent = (d.gid ? GROUP_LABEL : LABEL)[spot.kind];
	d.zone.classList.add("tab-zone--on");
}

/** Lets go: remove the floating copy and show the tab in its place. */
function finish(d, get, set) {
	// The click that ends a drag is not a tap on the tab.
	const swallow = (e) => e.stopPropagation();
	addEventListener("click", swallow, { capture: true, once: true });
	setTimeout(() => removeEventListener("click", swallow, { capture: true }), 0);

	const spot = d.spot;
	const before = get();
	let next = before;
	if (spot?.kind === "join") next = groupWith(before, d.id, spot.target);
	else if (spot?.kind === "row") {
		const index = modelIndex(before, d, spot);
		if (d.gid) next = moveGroup(before, d.gid, spot.pane, index);
		else {
			// Right after an open group's chip is inside that group, at its start.
			const prev = spot.others[spot.index - 1];
			next = moveTab(before, d.id, spot.pane, index, prev?.chip && !prev.folded ? { group: prev.group } : {});
		}
	} else if (spot?.kind === "into") next = d.gid ? moveGroup(before, d.gid, spot.pane, Infinity) : moveTab(before, d.id, spot.pane, Infinity);
	else if (spot) next = d.gid ? splitGroupTo(before, d.gid, spot.pane, spot.kind) : splitTo(before, d.id, spot.pane, spot.kind);
	d.lit?.classList.remove("strip__tab--join");

	d.zone.classList.remove("tab-zone--on");
	setTimeout(() => d.zone.remove(), ms(200));
	if (next !== before) set(next);
	for (const row of d.rows) for (const it of row.items) it.el.style.translate = "";
	for (const el of d.lifted) el.classList.remove("strip__tab--lifted");
	d.ghost.remove();
	root.classList.remove("tab-dragging");
}

/**
 * A slot among the drawn items as a place in the pane's tabs, without the
 * ones being moved: before the item now at the slot (a chip counts as its
 * group's first tab; a folded group's tabs, not drawn, sit after its chip),
 * or at the end.
 */
function modelIndex(tabs, d, spot) {
	const pane = tabs.panes.find((p) => p.id === spot.pane);
	if (!pane) return 0;
	const list = pane.list.filter((t) => (d.gid ? t.group !== d.gid : t.id !== d.id));
	const at = spot.others[spot.index];
	if (!at) return list.length;
	const i = at.chip ? list.findIndex((t) => t.group === at.group) : list.findIndex((t) => t.id === at.id);
	return i < 0 ? list.length : i;
}
