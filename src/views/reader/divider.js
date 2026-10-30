// Pane divider (wide screens).
//
// The note pane starts at the golden ratio (card : note = 1.618 : 1, i.e. 38.2%)
// each time a card opens; drag the divider, or use the arrow keys, to change it.
// On narrow screens the notes are a drawer instead, whose height is set the same way.
import { reader, readerDivider } from "./elements.js";

const NOTES_MIN = 260;
const DOC_MIN = 360;

const NOTES_H_MIN = 200;
const NOTES_H_ROOM = 48; // kept clear at the top, so the card's bar stays in reach

/** The notes drawer's height (narrow screens); drag its header to set it. */
export function setNotesHeight(px) {
	const h = Math.round(Math.max(NOTES_H_MIN, Math.min(px, window.innerHeight - NOTES_H_ROOM)));
	reader.style.setProperty("--notes-h", `${h}px`);
}

export function setNotesWidth(px) {
	const total = reader.clientWidth;
	const w = Math.round(Math.max(NOTES_MIN, Math.min(px, total - DOC_MIN, total * 0.7)));
	reader.style.setProperty("--notes-w", w + "px");
	readerDivider.setAttribute("aria-valuenow", String(Math.round((w / total) * 100)));
}
