// The cork board at the top of home (models/board.js): the pinned cards in a
// row, each held up by a pushpin and tilted a little, as on a real board.
// They're the same cards as on the thread, at their own height (never
// stretched to match each other); a tap opens one, a right-click or long
// press gives its menu ("Unpin from Board" among it).
import { BOARD_SIZE, boardNotes } from "../../models/board.js";
import { state } from "../../models/state.js";
import { tileEl } from "../cards/card.js";

// A slight tilt for each spot on the board, so the cards look pinned by hand.
const TILTS = [-1.6, 1.2, -0.8, 1.8, -1.3, 0.9];

/** The board's small button: "Hide" on the board, "Show" on its folded strip. */
function toggleBtn(hidden) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "board__toggle";
	b.dataset.boardToggle = "";
	b.setAttribute("aria-expanded", String(!hidden));
	b.innerHTML = `<span></span><svg class="icon icon--12" aria-hidden="true"><use href="#i-chevron-${hidden ? "down" : "up"}" /></svg>`;
	b.firstElementChild.textContent = hidden ? "Show" : "Hide";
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

/** Each pinned card is as wide as a card on the thread's columns would be (at most a sixth of the board, at least 150px). */
export function sizeBoard(box) {
	const row = box.querySelector(".board__cards");
	if (!row) return;
	const w = Math.max(150, Math.min(260, (row.clientWidth - 16 * (BOARD_SIZE - 1)) / BOARD_SIZE));
	row.querySelectorAll(".board__tile").forEach((t) => {
		t.style.width = `${w}px`;
		t.style.setProperty("--card-w", `${w}px`);
	});
}
