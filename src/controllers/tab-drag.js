// Dragging a tab (controllers/strip.js hands it the tabs). The tab lifts off
// its row and follows the pointer, tilted a little, while the row closes up
// behind it. Over a row of tabs, the tabs slide apart where it would land.
// Over a pane, a tinted area shows what a drop does: its left or right side
// splits the pane there (models/tabs.js: splitTo), its middle moves the tab
// into that pane. On release the tab glides into its new place; Escape, or a
// drop on nothing, sends it back. Every size is read once, when the drag
// begins, so moving the pointer never lays the page out again.
import { MAX_PANES, moveTab, paneOf, paneSpans, splitTo } from "../models/tabs.js";
import { reduceMotion } from "../views/media-queries.js";
import { roomLeft, roomWidth, strip } from "../views/strip.js";

const START_PX = 6; // a smaller move is still a click
const EDGE = 0.3; // the share of a pane, at each side, that splits it
const GAP = 2; // between two tabs (.strip__tabs gap)
const ms = (n) => (reduceMotion.matches ? 0 : n);
const root = document.documentElement;

/** Starts listening for tab drags. `get` gives the tabs now; `set` takes new ones and draws them. */
export function initTabDrag({ get, set }) {
	strip.addEventListener("pointerdown", (e) => {
		const tab = e.target.closest(".strip__tab");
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

/** Lifts the tab: measures the rows and panes once, and puts its floating copy under the pointer. */
function begin(tab, x0, y0, tabs) {
	const id = tab.dataset.tabId;
	if (!paneOf(tabs, id)) return null;
	const from = tab.getBoundingClientRect();
	const bar = strip.getBoundingClientRect();
	const rows = [...strip.querySelectorAll(".strip__pane")].map((row) => ({
		pane: row.dataset.paneId,
		box: row.getBoundingClientRect(),
		tabs: [...row.querySelectorAll(".strip__tab")].map((el) => ({ el, id: el.dataset.tabId, box: el.getBoundingClientRect() })),
	}));
	const ghost = tab.cloneNode(true);
	ghost.classList.add("strip__ghost");
	ghost.removeAttribute("data-tab-id");
	ghost.setAttribute("aria-hidden", "true");
	ghost.style.width = `${from.width}px`;
	ghost.style.height = `${from.height}px`;
	ghost.style.translate = `${from.left}px ${from.top}px`;
	document.body.append(ghost);
	const zone = document.createElement("div");
	zone.className = "tab-zone";
	zone.setAttribute("aria-hidden", "true");
	zone.innerHTML = `<span class="tab-zone__label"></span>`;
	document.body.append(zone);
	tab.classList.add("strip__tab--lifted");
	root.classList.add("tab-dragging");
	// The lift itself: the copy grows and tilts a little as it leaves the row.
	requestAnimationFrame(() => ghost.classList.add("strip__ghost--up"));
	return { id, tab, ghost, zone, from, bar, rows, dx: x0 - from.left, dy: y0 - from.top, w: from.width + GAP, x: from.left, y: from.top, spot: null, raw: null };
}

/** Where a drop at (x, y) would put the tab, or null for nowhere. */
function spotAt(d, x, y, tabs) {
	if (y <= d.bar.bottom + 6) {
		const row = d.rows.find((r) => x >= r.box.left && x < r.box.right);
		if (!row) return null;
		const others = row.tabs.filter((t) => t.id !== d.id);
		const index = others.findIndex((t) => x < t.box.left + t.box.width / 2);
		return { kind: "row", pane: row.pane, index: index < 0 ? others.length : index };
	}
	const left = roomLeft();
	const width = roomWidth();
	if (x < left) return null;
	const spans = paneSpans(tabs);
	const at = (x - left) / width;
	const span = spans.find((s) => at >= s.x && at < s.x + s.f) || spans[spans.length - 1];
	const within = (at - span.x) / span.f;
	const kind = within < EDGE ? "left" : within > 1 - EDGE ? "right" : "into";
	const from = paneOf(tabs, d.id);
	const own = from.id === span.id;
	if (kind === "into" && own) return null;
	if (kind !== "into" && own && from.list.length === 1) return null;
	if (kind !== "into" && from.list.length > 1 && tabs.panes.length >= MAX_PANES) return { kind: "full", pane: span.id, span, left, width };
	return { kind, pane: span.id, span, left, width };
}

const LABEL = { left: "Split left", right: "Split right", into: "Move here", full: `Up to ${MAX_PANES} panes` };

function follow(d, x, y, tabs) {
	d.x = x - d.dx;
	d.y = y - d.dy;
	d.ghost.style.translate = `${d.x}px ${d.y}px`;
	const spot = spotAt(d, x, y, tabs);
	const was = d.raw;
	d.raw = spot;
	d.spot = spot && spot.kind !== "full" ? spot : null;
	if (spot?.kind === was?.kind && spot?.pane === was?.pane && spot?.index === was?.index) return;
	shiftRows(d, spot?.kind === "row" ? spot : null);
	showZone(d, spot && spot.kind !== "row" ? spot : null);
}

/** The tabs slide apart where the dragged one would land, and close up where it left. */
function shiftRows(d, spot) {
	for (const row of d.rows) {
		const others = row.tabs.filter((t) => t.id !== d.id);
		const own = others.length !== row.tabs.length;
		const origin = row.tabs.findIndex((t) => t.id === d.id);
		const k = spot && spot.pane === row.pane ? spot.index : own ? others.length : Infinity;
		others.forEach((t, j) => {
			const i = own && j >= origin ? j + 1 : j; // where it is now
			const now = j < k ? j : j + 1; // where it goes, the dragged tab's slot counted
			const by = own ? (now - i) * d.w : j >= k ? d.w : 0;
			t.el.style.translate = by ? `${by}px 0` : "";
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
	d.zone.firstElementChild.textContent = LABEL[spot.kind];
	d.zone.classList.add("tab-zone--on");
}

/** Lets go: the tabs change, and the floating copy glides into the tab's new place (or back to its old one). */
function finish(d, get, set) {
	// The click that ends a drag is not a tap on the tab.
	const swallow = (e) => e.stopPropagation();
	addEventListener("click", swallow, { capture: true, once: true });
	setTimeout(() => removeEventListener("click", swallow, { capture: true }), 0);

	const spot = d.spot;
	const before = get();
	let next = before;
	if (spot?.kind === "row") next = moveTab(before, d.id, spot.pane, spot.index);
	else if (spot?.kind === "into") next = moveTab(before, d.id, spot.pane, Infinity);
	else if (spot) next = splitTo(before, d.id, spot.pane, spot.kind);

	d.zone.classList.remove("tab-zone--on");
	setTimeout(() => d.zone.remove(), ms(200));
	if (next !== before) set(next);
	else for (const row of d.rows) for (const t of row.tabs) t.el.style.translate = "";

	// Where it lands: the drawn tab, kept out of sight until the copy reaches it.
	const landed = strip.querySelector(`[data-tab-id="${CSS.escape(d.id)}"]`) || d.tab;
	landed.classList.add("strip__tab--lifted");
	const to = landed.isConnected ? landed.getBoundingClientRect() : d.from;
	d.ghost.classList.remove("strip__ghost--up");
	const glide = d.ghost.animate([{ translate: `${d.x}px ${d.y}px`, width: d.ghost.style.width }, { translate: `${to.left}px ${to.top}px`, width: `${to.width}px` }], {
		duration: ms(next === before ? 240 : 200),
		easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
		fill: "forwards",
	});
	const done = () => {
		landed.classList.remove("strip__tab--lifted");
		d.tab.classList.remove("strip__tab--lifted");
		d.ghost.remove();
		root.classList.remove("tab-dragging");
	};
	glide.finished.then(done, done);
}
