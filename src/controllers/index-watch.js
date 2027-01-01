// The Smart Indexer, in the background: after the cards, boxes or Indexes
// change, at a quiet moment, it adds new cards to the Indexes a person made
// and set to follow their topic (models/indexes.js: runSmartIndexer). New Indexes are
// never made here: ideas for them wait at the foot of the Index list.
import { noted } from "../models/problems.js";
import { mergeShelves, runSmartIndexer } from "../models/indexes.js";
import { state } from "../models/state.js";
import { renderPins } from "../views/pins.js";
import { markDirty } from "./sync.js";

const CHECK_EVERY_MS = 4000;
const START_AFTER_MS = 6000;
const whenIdle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 50));

let seen = { notes: null, boxes: null, indexes: null };
let busy = false;

/** Runs the Smart Indexer. Resolves how many cards it added. */
export async function checkIndexes() {
	if (busy || !state.ready) return 0;
	busy = true;
	// Taken before the pass, not after: another tab's change can land while it saves, and
	// put older Indexes back. Noted after, that would count as seen and never be looked at.
	const before = { notes: state.notes, boxes: state.boxes, indexes: state.indexes };
	try {
		// Boxes live in the Index now: any box not merged yet becomes an Index.
		const merged = await mergeShelves();
		const added = await runSmartIndexer();
		if (merged.made || merged.joined || merged.pinned) {
			markDirty({ now: true });
			// A box that was pinned shows as its Index, on Home and in the side panel.
			renderPins();
			window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added: 0 } }));
		}
		if (added) {
			markDirty({ now: true });
			window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added } }));
		}
		seen = before;
		return added;
	} finally {
		busy = false;
	}
}

const changed = () => seen.notes !== state.notes || seen.boxes !== state.boxes || seen.indexes !== state.indexes;

export function initIndexWatch() {
	setTimeout(() => {
		whenIdle(() => checkIndexes().catch(noted("The Indexes could not be checked for new matches", { part: "Index" })));
		setInterval(() => {
			if (!document.hidden && changed()) whenIdle(() => checkIndexes().catch(noted("The Indexes could not be checked for new matches", { part: "Index" })));
		}, CHECK_EVERY_MS);
	}, START_AFTER_MS);
}
