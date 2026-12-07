// The reader's Cards tab (views/reader/child-cards.js): opening a note,
// New card and Add a card, this card's Move to…, Copy into… and Take out, a
// note's "···", and putting the notes in a new order by dragging a grip (or
// with the arrow keys on it).
import { childrenOf } from "../../models/child-cards.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { haptic } from "../../utils/haptics.js";
import { openPopMenu } from "../../views/components/pop-menu.js";
import { $ } from "../../views/dom.js";
import { fillChildCards } from "../../views/reader/child-cards.js";
import { isDrawer } from "../../views/side.js";
import { cardMenuItems, plainItems, runCardAction } from "../card-actions.js";
import { chooseCardFor, chooseCopyInto, chooseMoveTo, moveNoteTo, takeCardOut } from "../child-cards.js";
import { openEditor } from "../composer/composer.js";
import { go } from "../router.js";

const find = (id) => state.notes.find((n) => n.id === id) || null;

/** A note's "···": the note's own moves first, then the card's own menu. */
function noteMenu(child, anchor) {
	anchor.setAttribute("aria-expanded", "true");
	openPopMenu({
		items: [
			{ id: "child-move", label: "Move to…", key: "M" },
			{ id: "child-copy", label: "Copy into…", key: "O" },
			{ id: "child-out", label: "Take out", key: "K" },
			"-",
			...plainItems(cardMenuItems(child, { openIn: !isDrawer() })),
		],
		anchor,
		label: "Card",
		onClose: () => anchor.setAttribute("aria-expanded", "false"),
		onPick: (action) => {
			if (action === "child-move") chooseMoveTo(child);
			else if (action === "child-copy") chooseCopyInto(child);
			else if (action === "child-out") takeCardOut(child);
			else runCardAction(action, child);
		},
	});
}

// ---- Dragging a note to a new place -----------------------------------------

let drag = null;

function startDrag(e, grip) {
	const row = grip.closest(".child-cards__row");
	const list = row?.parentElement;
	if (!row || !list || e.button > 0) return;
	e.preventDefault();
	grip.setPointerCapture(e.pointerId);
	const rows = [...list.children];
	// Every size is read once, when the drag begins.
	const boxes = rows.map((r) => r.getBoundingClientRect());
	drag = { id: row.dataset.childId, row, rows, boxes, from: rows.indexOf(row), to: rows.indexOf(row), y: e.clientY, pointer: e.pointerId };
	row.classList.add("child-cards__row--dragging");
	haptic("press");
}

function moveDrag(e) {
	if (!drag || e.pointerId !== drag.pointer) return;
	const dy = e.clientY - drag.y;
	const me = drag.boxes[drag.from];
	const mid = me.top + me.height / 2 + dy;
	let to = 0;
	drag.boxes.forEach((b, i) => {
		if (i !== drag.from && mid > b.top + b.height / 2) to = i < drag.from ? i + 1 : i;
	});
	if (dy > 0) to = Math.max(to, drag.from);
	drag.to = Math.max(0, Math.min(drag.rows.length - 1, to));
	// The rows in the way step aside; the one held follows the pointer.
	drag.rows.forEach((r, i) => {
		if (i === drag.from) r.style.transform = `translateY(${dy}px)`;
		else if (drag.from < drag.to && i > drag.from && i <= drag.to) r.style.transform = `translateY(${-me.height}px)`;
		else if (drag.from > drag.to && i >= drag.to && i < drag.from) r.style.transform = `translateY(${me.height}px)`;
		else r.style.transform = "";
	});
}

async function endDrag(e, cancel = false) {
	if (!drag || e.pointerId !== drag.pointer) return;
	const { id, rows, from, to, row } = drag;
	drag = null;
	row.classList.remove("child-cards__row--dragging");
	rows.forEach((r) => (r.style.transform = ""));
	const n = currentReaderNote();
	if (cancel || !n || from === to) return;
	await moveNoteTo(n.id, id, to);
}

/** Up and down arrows on a grip move that note one place. */
async function keyMove(e) {
	const grip = e.target.closest("[data-child-grip]");
	if (!grip || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
	e.preventDefault();
	const n = currentReaderNote();
	if (!n) return;
	const kids = childrenOf(state.notes, n.id);
	const at = kids.findIndex((c) => c.id === grip.dataset.childGrip);
	const to = at + (e.key === "ArrowUp" ? -1 : 1);
	if (at < 0 || to < 0 || to >= kids.length) return;
	await moveNoteTo(n.id, grip.dataset.childGrip, to);
	$(`#reader-child-cards [data-child-grip="${grip.dataset.childGrip}"]`)?.focus();
}

export function initReaderChildCards() {
	const pane = $("#reader-child-cards");
	pane.addEventListener("click", (e) => {
		const n = currentReaderNote();
		if (!n) return;
		const t = e.target;
		const open = t.closest("[data-open-note]");
		if (open) return go(`note/${open.dataset.openNote}`);
		const more = t.closest("[data-child-more]");
		if (more) {
			const child = find(more.dataset.childMore);
			if (child) noteMenu(child, more);
			return;
		}
		if (t.closest("[data-child-new]")) return openEditor(null, { intoCard: n.id });
		if (t.closest("[data-child-add]")) return chooseCardFor(n);
		if (t.closest("[data-child-move-to]")) return chooseMoveTo(n);
		if (t.closest("[data-child-copy-into]")) return chooseCopyInto(n);
		if (t.closest("[data-child-take-out]")) return takeCardOut(n);
	});
	pane.addEventListener("pointerdown", (e) => {
		const grip = e.target.closest("[data-child-grip]");
		if (grip) startDrag(e, grip);
	});
	pane.addEventListener("pointermove", moveDrag);
	pane.addEventListener("pointerup", (e) => endDrag(e));
	pane.addEventListener("pointercancel", (e) => endDrag(e, true));
	pane.addEventListener("keydown", keyMove);
	// A card moved in or out, or the notes put in a new order: draw the tab again.
	document.addEventListener("sy-child-cards", () => {
		const n = currentReaderNote();
		if (n && session.note) fillChildCards(n);
	});
}
