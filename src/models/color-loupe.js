// The rules of the color picker's loupe: which part of a picture it shows, and
// where it sits so the finger and the screen's edges never cover it.

export const CELLS = 11; // squares across the loupe: odd, so one is in the middle

/** How many of the picture's pixels one square covers: one pixel as shown, never less than one of its own. */
export const cellSize = (natural, shown) => Math.max(1, shown > 0 ? natural / shown : 1);

/** Keeps a spot, in the picture's own pixels, on the picture. */
export const onPicture = ({ x, y }, width, height) => ({
	x: Math.min(width - 0.5, Math.max(0.5, x)),
	y: Math.min(height - 0.5, Math.max(0.5, y)),
});

/**
 * Where the loupe goes for a spot at (x, y) in a room of `width`: over the spot
 * when there is height for it, else on the side with more, and slid in from the
 * left and right edges. `shift` is how far it slides.
 */
export function placeLoupe({ x, y, width, height, boxWidth, boxHeight, gap = 8 }) {
	const below = y < boxHeight + gap && height - y > y;
	const half = boxWidth / 2 + gap;
	const middle = width < half * 2 ? width / 2 : Math.min(width - half, Math.max(half, x));
	return { below, shift: middle - x };
}

export const toHex = (rgb) => `#${[...rgb].slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("")}`;
