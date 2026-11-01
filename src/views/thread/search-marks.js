// The searched-for words, marked on the cards that matched, without touching
// the cards' own text: the browser's CSS highlights (`::highlight(search)`).
// Browsers without them simply show no marks.

/** Marks every place in `root`'s cards where one of `words` appears (any case). */
export function markSearchWords(root, words) {
	if (typeof CSS === "undefined" || !CSS.highlights || typeof Highlight === "undefined") return;
	CSS.highlights.delete("search");
	const list = (words || []).filter((w) => w.length >= 2);
	if (!list.length) return;
	const ranges = [];
	for (const body of root.querySelectorAll(".card__body, .tile__title")) {
		const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
		for (let t = walker.nextNode(); t; t = walker.nextNode()) {
			const text = t.data.toLowerCase();
			for (const w of list) {
				for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) {
					const r = new Range();
					r.setStart(t, i);
					r.setEnd(t, i + w.length);
					ranges.push(r);
					if (ranges.length > 2000) break;
				}
			}
		}
	}
	if (ranges.length) CSS.highlights.set("search", new Highlight(...ranges));
}
