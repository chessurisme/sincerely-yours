// A private card (tagged private, nsfw or hidden) wears a "private" chip and
// turns black, like a browser's incognito window, on its card, in the reader
// and in the Notepad. The colors are styles/components/private.css.
import { isPrivate } from "../models/private-cards.js";

const CHIP = '<svg class="icon icon--12" aria-hidden="true"><use href="#i-hat-glasses" /></svg>private';

/** A new "private" chip, for a card's face. */
export function privateChip(className) {
	const chip = document.createElement("span");
	chip.className = `private-chip ${className}`;
	chip.innerHTML = CHIP;
	return chip;
}

/** Turns `root` black and shows `chip` when the note is private, and back when it isn't. */
export function paintPrivate(root, chip, n) {
	const on = isPrivate(n);
	root.classList.toggle("incognito", on);
	if (chip) chip.hidden = !on;
	return on;
}
