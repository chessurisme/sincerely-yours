// What was copied last to paste on a canvas: a card (its long-press menu's
// Copy) or a box (the box page's Copy). It lasts while the app is open, like
// the canvas's own copy of elements; the words also go to the clipboard.
let copied = null;

/** Remembers a card or box (`kind` "card" | "box") and the words copied with it. */
export function copyItem(kind, id, text = "") {
	copied = { kind, id, text, at: Date.now() };
	return copied;
}

/** The card or box copied last, or null. */
export const copiedItem = () => copied;

/**
 * What a canvas paste would put down: its own elements (copied on the canvas)
 * or the card or box copied elsewhere, whichever was copied last. A card or
 * box that has since been deleted is not offered.
 */
export function pasteSource({ clip = null, item = copied, notes = [], boxes = [] } = {}) {
	const live = item && (item.kind === "card" ? notes.some((n) => n.id === item.id) : item.kind === "box" && boxes.some((b) => b.id === item.id));
	if (clip && (!live || (clip.at || 0) >= item.at)) return { kind: "elements" };
	if (live) return { kind: item.kind, id: item.id };
	return null;
}
