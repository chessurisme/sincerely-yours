// A little shelf of books, drawn faintly in a space the cards leave empty,
// so a gap in the thread looks meant rather than missing.
//
// Each drawing is an SVG used as a mask (styles/home/thread.css), so it
// takes the theme's own color, light or dark. It is made from a seed, so the
// same space gets the same shelf every time the cards are placed.

/** How tall a shelf is drawn, at most. */
export const SHELF_H = 84;
/** Spaces shorter than this are left plain. */
export const SHELF_MIN = 56;

/** A small, steady random number maker: the same seed, the same numbers. */
function seeded(seed) {
	let s = seed >>> 0 || 1;
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0;
		return s / 2 ** 32;
	};
}

const r1 = (n) => Math.round(n * 10) / 10;

/** The SVG for one shelf, `w` wide and `h` tall, books standing on its foot. */
export function shelfSVG(w, h, seed) {
	const rand = seeded(seed);
	const between = (a, b) => a + rand() * (b - a);
	const foot = h - 4; // where the books stand: just above the shelf board
	const parts = [`<rect x="0" y="${foot}" width="${r1(w)}" height="3" rx="1.5" opacity="0.9"/>`];
	let x = between(0, 14);
	while (x < w) {
		const pick = rand();
		if (pick < 0.08) {
			// A small pot with a round plant in it.
			const pw = between(14, 20);
			const ph = between(10, 14);
			const cx = x + pw / 2;
			parts.push(`<path d="M${r1(x)} ${r1(foot - ph)}h${r1(pw)}l-2 ${r1(ph)}h${r1(-pw + 4)}z" opacity="0.7"/>`);
			parts.push(`<circle cx="${r1(cx)}" cy="${r1(foot - ph - 7)}" r="8" opacity="0.45"/>`);
			parts.push(`<circle cx="${r1(cx - 6)}" cy="${r1(foot - ph - 3)}" r="5" opacity="0.45"/>`);
			x += pw + between(4, 10);
		} else if (pick < 0.18) {
			// A stack of books lying flat.
			const n = 2 + Math.floor(rand() * 3);
			let y = foot;
			for (let k = 0; k < n; k++) {
				const bw = between(22, 34);
				const bh = between(4, 7);
				y -= bh + 1;
				parts.push(`<rect x="${r1(x + between(-2, 3))}" y="${r1(y)}" width="${r1(bw)}" height="${r1(bh)}" rx="1" opacity="${r1(between(0.4, 0.9))}"/>`);
			}
			x += 36 + between(2, 6);
		} else if (pick < 0.26 && x > 20) {
			// A book leaning on the one before it.
			const bw = between(8, 12);
			const bh = between(40, 54);
			parts.push(`<rect x="${r1(x)}" y="${r1(foot - bh)}" width="${r1(bw)}" height="${r1(bh)}" rx="1" opacity="${r1(between(0.35, 0.6))}" transform="rotate(${r1(between(9, 14))} ${r1(x + bw)} ${foot})"/>`);
			x += bw + 14;
		} else if (pick < 0.32) {
			x += between(8, 18); // a little room
		} else {
			// A book standing up, sometimes with a band across its spine.
			const bw = between(6, 15);
			const bh = between(36, Math.min(64, foot - 4));
			const op = r1(between(0.4, 1));
			parts.push(`<rect x="${r1(x)}" y="${r1(foot - bh)}" width="${r1(bw)}" height="${r1(bh)}" rx="1" opacity="${op}"/>`);
			if (rand() < 0.35) parts.push(`<rect x="${r1(x)}" y="${r1(foot - bh + between(5, 10))}" width="${r1(bw)}" height="2" opacity="${r1(op * 0.5)}"/>`);
			x += bw + 1;
		}
	}
	// Faded out toward the edges, so the shelf melts into the page.
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${r1(w)}" height="${h}" viewBox="0 0 ${r1(w)} ${h}">` +
		`<defs><radialGradient id="f"><stop offset="0.35" stop-color="#fff"/><stop offset="0.7" stop-color="#fff" stop-opacity="0.5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
		`<mask id="m"><rect width="100%" height="100%" fill="url(#f)"/></mask></defs>` +
		`<g mask="url(#m)">${parts.join("")}</g></svg>`
	);
}

/**
 * Draws a shelf in each empty space big enough, at the foot of the space,
 * on `box`'s own background layer (its ::before), or clears them.
 * @param {HTMLElement} box
 * @param {{col: number, top: number, bottom: number}[]} spaces
 * @param {number} colW
 * @param {number} gap
 */
export function drawShelves(box, spaces, colW, gap) {
	const masks = [];
	const where = [];
	const sizes = [];
	for (const s of spaces) {
		const room = s.bottom - s.top;
		if (room < SHELF_MIN) continue;
		const h = Math.min(SHELF_H, Math.round(room));
		const seed = s.col * 7919 + Math.round(s.top) * 31 + Math.round(colW);
		masks.push(`url("data:image/svg+xml,${encodeURIComponent(shelfSVG(colW, h, seed))}")`);
		where.push(`${r1(s.col * (colW + gap))}px ${r1(s.bottom - h)}px`);
		sizes.push(`${r1(colW)}px ${h}px`);
	}
	box.classList.toggle("day__cards--shelves", masks.length > 0);
	if (!masks.length) {
		box.style.removeProperty("--shelf-masks");
		return;
	}
	box.style.setProperty("--shelf-masks", masks.join(","));
	box.style.setProperty("--shelf-where", where.join(","));
	box.style.setProperty("--shelf-sizes", sizes.join(","));
}
