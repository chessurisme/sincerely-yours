// What shows while offline: the pill under the top bar, the dashed edge of
// cards that haven't synced, and the note about pictures that are waiting.
import { state } from "../models/state.js";
import { showsUnsynced } from "../models/sync-status.js";
import { $ } from "./dom.js";

const pill = $("#offline-pill");

export function paintOffline() {
	pill.hidden = !state.offline;
}

/** Every card on the page (thread, board, shelf) with the edge it should have, without redrawing any. Returns how many are dashed. */
export function paintSyncMarks() {
	const byId = new Map(state.notes.map((n) => [n.id, n]));
	let dashed = 0;
	document.querySelectorAll(".tile[data-id]").forEach((tile) => {
		const n = byId.get(tile.dataset.id);
		const on = !!n && showsUnsynced(n);
		tile.classList.toggle("tile--unsynced", on);
		if (on) dashed++;
	});
	return dashed;
}

export function paintPicturesWaiting() {
	const more = document.querySelector(".offline-more");
	if (more) more.hidden = !document.querySelector(".thread img.pic-offline");
}
