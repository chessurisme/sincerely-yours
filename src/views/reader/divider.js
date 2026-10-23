// Pane divider (wide screens).
//
// The note pane starts at the golden ratio (card : note = 1.618 : 1, i.e. 38.2%)
// each time a card opens; drag the divider, or use the arrow keys, to change it.
import { reader, readerDivider } from "./elements.js";

const NOTES_MIN = 260;
const DOC_MIN = 360;

export function setNotesWidth(px) {
	const total = reader.clientWidth;
	const w = Math.round(Math.max(NOTES_MIN, Math.min(px, total - DOC_MIN, total * 0.7)));
	reader.style.setProperty("--notes-w", w + "px");
	readerDivider.setAttribute("aria-valuenow", String(Math.round((w / total) * 100)));
}
