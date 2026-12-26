// The reader is needed once a card is opened, not on every open of the app:
// its code (about a third of the app) loads then, from the device's cache.
// The router opens and closes cards through here.
import { report } from "../../models/problems.js";
import { toast } from "../../views/components/sheet.js";

let loading = null;
/** The reader, set up; loaded the first time it is asked for. */
export const loadReader = () =>
	(loading ||= import("./all.js")
		.then((m) => (m.initAll(), m))
		.catch((e) => {
			loading = null;
			throw e;
		}));

/** Whether the reader has been loaded (a card was opened, or is opening). */
export const readerLoaded = () => !!loading;

export async function openReader(id, options) {
	try {
		return (await loadReader()).openReader(id, options);
	} catch (e) {
		report("A card could not open", e, { part: "Reader" });
		toast("That card could not open. Check your connection and try again.");
		return false;
	}
}

export async function closeReader(options) {
	// A reader never loaded was never opened: nothing to close.
	if (!loading) return;
	return (await loading).closeReader(options);
}

// A finger on a card is the first sign it will open: start loading then, so the
// tap that follows finds the reader ready.
export function initReaderLoading() {
	const warm = (e) => {
		if (!e.target.closest?.(".tile, .box__card, .board__tile")) return;
		document.removeEventListener("pointerdown", warm, true);
		loadReader().catch(() => {});
	};
	document.addEventListener("pointerdown", warm, true);
}
