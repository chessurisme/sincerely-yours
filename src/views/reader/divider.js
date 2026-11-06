// Pane divider (wide screens).
//
// The note pane starts at the golden ratio (card : note = 1.618 : 1, i.e. 38.2%)
// each time a card opens; drag the divider, or use the arrow keys, to change it.
// On narrow screens the notes are a drawer instead, whose height is set the same way.
import { reader, readerDivider } from "./elements.js";
import { rubberClamp } from "../../utils/motion.js";

const NOTES_MIN = 260;
const DOC_MIN = 360;

const NOTES_H_MIN = 200;
const NOTES_H_ROOM = 48; // kept clear at the top, so the card's bar stays in reach

/** The notes drawer's height (narrow screens); drag its header to set it. */
// While it's held (`rubber`), past either end it still follows the finger,
// less and less; let go, it settles back inside.
export function setNotesHeight(px, rubber = false) {
	const max = window.innerHeight - NOTES_H_ROOM;
	const h = Math.round(rubber ? rubberClamp(px, NOTES_H_MIN, max, 120) : Math.max(NOTES_H_MIN, Math.min(px, max)));
	reader.style.setProperty("--notes-h", `${h}px`);
}

export function setNotesWidth(px, rubber = false) {
	const total = reader.clientWidth;
	const max = Math.min(total - DOC_MIN, total * 0.7);
	const w = Math.round(rubber ? rubberClamp(px, NOTES_MIN, max, 100) : Math.max(NOTES_MIN, Math.min(px, max)));
	reader.style.setProperty("--notes-w", w + "px");
	readerDivider.setAttribute("aria-valuenow", String(Math.round((w / total) * 100)));
}
