// The cork board at the top of home (models/board.js): the pinned cards in
// columns, each held up by a pushpin and tilted a little, as on a real board.
// They're the same cards as on the thread, at their own height (never
// stretched to match each other). A short card goes under the one before it
// when there's room there, so the board's bottom isn't left empty beside a
// tall card. A tap opens one, a right-click or long press gives its menu
// ("Unpin from Board" among it).
import { BOARD_SIZE, boardNotes } from "../../models/board.js";
import { state } from "../../models/state.js";
import { tileEl } from "../cards/card.js";
import { threadInner } from "../elements.js";
import { CARD_GAP, columnCount } from "./masonry.js";

// A slight tilt for each spot on the board, so the cards look pinned by hand.
const TILTS = [-1.6, 1.2, -0.8, 1.8, -1.3, 0.9];
// The space between two cards in one column: room for the lower one's pin.
const STACK_GAP = 24;

/** The board's small round button: an eye to show it again on the folded strip, a crossed-out eye to hide it. */
function toggleBtn(hidden) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "board__toggle";
	b.dataset.boardToggle = "";
	b.setAttribute("aria-expanded", String(!hidden));
	const label = hidden ? "Show the board" : "Hide the board";
	b.setAttribute("aria-label", label);
	b.title = label;
	b.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${hidden ? "eye" : "eye-off"}" /></svg>`;
	return b;
}

/** The board, or null when nothing is pinned. Hidden, it folds to a thin strip that brings it back. */
export function boardEl() {
	const notes = boardNotes().slice(0, BOARD_SIZE);
	if (!notes.length) return null;
	const board = document.createElement("section");
	board.className = "board";
	board.setAttribute("aria-label", "Pinned cards");
	if (state.boardHidden) {
		board.classList.add("board--folded");
		const what = document.createElement("span");
		what.className = "board__folded-label";
		what.innerHTML = `<svg class="icon icon--12" aria-hidden="true"><use href="#i-pin" /></svg><span></span>`;
		what.lastElementChild.textContent = `Pinned · ${notes.length}`;
		board.append(what, toggleBtn(true));
		return board;
	}
	const label = document.createElement("span");
	label.className = "board__label";
	label.textContent = "Pinned";
	const row = document.createElement("div");
	row.className = "board__cards";
	notes.forEach((n, i) => {
		const tile = tileEl(n);
		tile.classList.add("board__tile");
		// A disc can't take a pin: it goes on the board in a paper sleeve, seen through its window.
		if (tile.querySelector(".cd")) tile.classList.add("board__tile--sleeve");
		tile.style.setProperty("--tilt", `${TILTS[i % TILTS.length]}deg`);
		tile.prepend(Object.assign(document.createElement("span"), { className: "board__pin" }));
		row.append(tile);
	});
	const count = document.createElement("span");
	count.className = "board__count";
	count.textContent = `${notes.length} / ${BOARD_SIZE}`;
	board.append(label, row, count, toggleBtn(false));
	return board;
}

/**
 * A pinned card is a small copy of its card on home: laid out at the width
 * home's columns give it (so its text, pictures and crop are the same), then
 * zoomed down to a sixth of the board (at least 150px).
 *
 * Then the cards are packed: the tallest card sets the board's height, and
 * each card goes under the first column that still has room for it, or
 * starts a column of its own. The row is a grid of 1px rows, so a card's
 * place is its column and the row its top is on.
 */
export function sizeBoard(box) {
	const row = box.querySelector(".board__cards");
	if (!row) return;
	const mini = Math.max(150, Math.min(260, (row.clientWidth - 16 * (BOARD_SIZE - 1)) / BOARD_SIZE));
	const cols = columnCount();
	const home = Math.max(mini, (threadInner.clientWidth - CARD_GAP * (cols - 1)) / cols);
	const tiles = [...row.querySelectorAll(".board__tile")];
	tiles.forEach((t) => {
		t.style.width = `${home}px`;
		t.style.setProperty("--card-w", `${home}px`);
		t.style.setProperty("--mini", String(mini / home));
	});
	// offsetHeight is before the zoom; on the board a card is that times the zoom.
	const heights = tiles.map((t) => Math.ceil(t.offsetHeight * (mini / home)));
	const tallest = Math.max(0, ...heights);
	const bottoms = [];
	tiles.forEach((t, i) => {
		let col = bottoms.findIndex((b) => b + STACK_GAP + heights[i] <= tallest);
		if (col < 0) {
			col = bottoms.length;
			bottoms.push(-STACK_GAP);
		}
		const top = bottoms[col] + STACK_GAP;
		t.style.gridColumn = String(col + 1);
		t.style.gridRow = `${top + 1} / span ${Math.max(1, heights[i])}`;
		bottoms[col] = top + heights[i];
	});
}
