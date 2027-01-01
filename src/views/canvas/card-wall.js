// The Canvas's "Add a card" list, and the one in Orbit's chat, as the cards
// themselves, in two columns like the reader's Same Day tab. More are drawn as the list is scrolled.
import "../../styles/components/card-wall.css";
import { TYPE_LABEL } from "../../models/card-types.js";
import { cardType } from "../../models/note.js";
import { shortName } from "../../models/on-this-day.js";
import { tileEl } from "../cards/card.js";

/** How many cards are drawn at a time. */
const BATCH = 24;

/** One card: its own face as a single button, so its checkboxes and links take no taps here. */
function wallTile(n) {
	const tile = tileEl(n);
	for (const part of tile.children) part.inert = true;
	const type = TYPE_LABEL[cardType(n) || "note"] || "";
	const name = shortName(n) || type;
	tile.dataset.card = n.id;
	tile.draggable = true;
	tile.tabIndex = 0;
	tile.setAttribute("role", "button");
	tile.setAttribute("aria-label", type && type !== name ? `${name}, ${type}` : name);
	return tile;
}

function box(cls) {
	const el = document.createElement("div");
	el.className = cls;
	return el;
}

/** Fills `list` (what scrolls) with `cards`. `stop` ends the drawing of more. `picked(id)`, where more than one can be picked: whether a card is. */
export function cardWall(list, cards, { picked = null } = {}) {
	const wall = box("cv-wall");
	const columns = [box("cv-wall__col"), box("cv-wall__col")];
	const waiting = box("cv-wall__col cv-wall__new");
	const end = box("cv-wall__end");
	wall.append(...columns, waiting);
	list.replaceChildren(wall, end);
	list.scrollTop = 0;
	let drawn = 0;

	// Each card goes under the shorter column. The observer gives the sizes
	// after layout and before paint, so nothing is measured twice or seen moving.
	const sizes = new ResizeObserver((entries) => {
		sizes.disconnect();
		// A card that is cut fades out at its end, as on Cards. Read before anything moves.
		const cut = entries.map(({ target: { firstElementChild: c } }) => c.scrollHeight > c.clientHeight + 2);
		const tall = columns.map((c) => c.offsetHeight);
		const into = columns.map(() => []);
		for (const { target, borderBoxSize } of entries) {
			const i = tall[1] < tall[0] ? 1 : 0;
			into[i].push(target);
			const { blockSize, inlineSize } = borderBoxSize[0];
			// A picture not read yet has no height of its own: taken as an upright photo, or the columns end up uneven.
			const unread = [...target.querySelectorAll("img")].some((p) => !p.complete);
			tall[i] += unread ? Math.max(blockSize, (inlineSize * 4) / 3) : blockSize;
		}
		entries.forEach(({ target }, i) => target.firstElementChild.classList.toggle("card--clipped", cut[i]));
		columns.forEach((c, i) => c.append(...into[i]));
		if (drawn < cards.length) near.observe(end);
	});
	const near = new IntersectionObserver((entries) => {
		if (!entries.some((e) => e.isIntersecting)) return;
		// Watched afresh after each batch: an end still in view would say nothing new.
		near.disconnect();
		more();
	}, { root: list, rootMargin: "600px" });

	function more() {
		const tiles = cards.slice(drawn, drawn + BATCH).map(wallTile);
		if (picked) for (const t of tiles) t.setAttribute("aria-pressed", String(picked(t.dataset.card)));
		drawn += tiles.length;
		waiting.append(...tiles);
		for (const tile of tiles) sizes.observe(tile);
	}
	more();
	return {
		stop() {
			sizes.disconnect();
			near.disconnect();
		},
	};
}
