// How the app reaches 24-hour sharing (controllers/share.js) without paying
// for it up front: the real code is fetched on the first tap. The first-load
// script has no room to spare (scripts/check-budget.js).
import { $ } from "../views/dom.js";

const load = () => import("./share.js");

/** Opens the share sheets for a card. */
export const openShare = (note) => load().then((m) => m.openShare(note));

export function initShare() {
	const row = $("#shared-links-btn");
	if (row) row.addEventListener("click", () => load().then((m) => m.showShared()));
}
