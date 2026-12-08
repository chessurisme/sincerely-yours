// The Smart Indexer, in the background: after the cards, boxes or Indexes
// change, at a quiet moment, it adds new cards to the Indexes a person made
// and set to follow their topic (models/indexes.js: runSmartIndexer). It also
// looks for topics worth an Index (8 cards or more under one tag or in one box)
// and lights a dot on Index in the side panel and on Home. A dot only: an
// Index is never made here. The person decides on the Index page.
import { mergeShelves, runSmartIndexer, waitingSuggestions } from "../models/indexes.js";
import { state } from "../models/state.js";
import { $$ } from "../views/dom.js";
import { markDirty } from "./sync.js";

const CHECK_EVERY_MS = 4000;
const START_AFTER_MS = 6000;
const whenIdle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 50));

let seen = { notes: null, boxes: null, indexes: null, dismissed: null };
let busy = false;
let waiting = 0;

/** How many Indexes are suggested now (as last counted). */
export const suggestionsWaiting = () => waiting;

function paintDots() {
	for (const el of $$("[data-index-dot]")) el.hidden = !waiting;
}

/** Runs the Smart Indexer and counts the suggestions. Resolves how many cards it added. */
export async function checkIndexes() {
	if (busy || !state.ready) return 0;
	busy = true;
	try {
		// The Shelf lives in the Index now: any box not merged yet becomes an Index.
		const merged = await mergeShelves();
		const added = await runSmartIndexer();
		if (merged.made || merged.joined) {
			markDirty({ now: true });
			window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added: 0 } }));
		}
		if (added) {
			markDirty({ now: true });
			window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added } }));
		}
		waiting = waitingSuggestions().length;
		paintDots();
		seen = { notes: state.notes, boxes: state.boxes, indexes: state.indexes, dismissed: state.indexDismissed };
		return added;
	} finally {
		busy = false;
	}
}

const changed = () => seen.notes !== state.notes || seen.boxes !== state.boxes || seen.indexes !== state.indexes || seen.dismissed !== state.indexDismissed;

export function initIndexWatch() {
	setTimeout(() => {
		whenIdle(() => checkIndexes().catch(() => {}));
		setInterval(() => {
			if (!document.hidden && changed()) whenIdle(() => checkIndexes().catch(() => {}));
		}, CHECK_EVERY_MS);
	}, START_AFTER_MS);
}
