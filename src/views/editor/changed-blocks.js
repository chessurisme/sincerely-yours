// Which lines (textblocks) a change touched, so a plugin that marks things
// up in the text can redo just those lines on each key press instead of the
// whole note. Used by the wikilink capsules and the color swatches.

/** The ranges of `tr.doc` that `tr` changed, as [from, to] pairs. */
export function changedRanges(tr) {
	const ranges = [];
	const { maps } = tr.mapping;
	// Carried through the steps that came after step `i`, into the final doc.
	const carry = (i, from, to) => {
		for (let j = i + 1; j < maps.length; j++) {
			from = maps[j].map(from, -1);
			to = maps[j].map(to, 1);
		}
		ranges.push([Math.min(from, to), Math.max(from, to)]);
	};
	maps.forEach((map, i) => {
		let moved = false;
		map.forEach((_oldFrom, _oldTo, from, to) => {
			moved = true;
			carry(i, from, to);
		});
		// A step that moves nothing (adding or taking off bold, a link, ...)
		// still changed the text between its ends.
		const step = tr.steps[i];
		if (!moved && step) {
			if (typeof step.from === "number" && typeof step.to === "number") carry(i, step.from, step.to);
			else if (typeof step.pos === "number") carry(i, step.pos, step.pos + 1);
		}
	});
	return ranges;
}

/**
 * Every textblock of `doc` that touches one of `ranges`, once each, as
 * { node, pos }. A range sitting right between two lines takes in both.
 */
export function textblocksIn(doc, ranges) {
	const seen = new Set();
	const out = [];
	const size = doc.content.size;
	for (const [a, b] of ranges) {
		const from = Math.max(0, Math.min(a, size) - 1);
		const to = Math.min(size, Math.max(b, 0) + 1);
		if (from >= to) continue;
		doc.nodesBetween(from, to, (node, pos) => {
			if (!node.isTextblock) return true;
			if (!seen.has(pos)) {
				seen.add(pos);
				out.push({ node, pos });
			}
			return false;
		});
	}
	return out;
}

/**
 * `set`, mapped through `tr`, with the decorations of each textblock in
 * `blocks` made again by `build(node, pos)` (an array of decorations).
 */
export function redoBlocks(set, doc, blocks, build) {
	let next = set;
	const fresh = [];
	for (const { node, pos } of blocks) {
		const old = next.find(pos + 1, pos + node.nodeSize - 1);
		if (old.length) next = next.remove(old);
		fresh.push(...build(node, pos));
	}
	return fresh.length ? next.add(doc, fresh) : next;
}
