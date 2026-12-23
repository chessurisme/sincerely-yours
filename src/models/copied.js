// What was copied last to paste on a canvas: a card (its long-press menu's
// Copy). It lasts while the app is open, like the canvas's own copy of
// elements; the words also go to the clipboard.
let copied = null;

/** Remembers a card and the words copied with it. */
export function copyItem(kind, id, text = "") {
	copied = { kind, id, text, at: Date.now() };
	return copied;
}

/** The card copied last, or null. */
export const copiedItem = () => copied;

/**
 * What a canvas paste would put down: its own elements (copied on the canvas)
 * or the card copied elsewhere, whichever was copied last. A card that has
 * since been deleted is not offered.
 */
export function pasteSource({ clip = null, item = copied, notes = [] } = {}) {
	const live = item && item.kind === "card" && notes.some((n) => n.id === item.id);
	if (clip && (!live || (clip.at || 0) >= item.at)) return { kind: "elements" };
	if (live) return { kind: item.kind, id: item.id };
	return null;
}
