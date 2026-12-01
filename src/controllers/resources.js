// Views own DOM; the resource services receive only the URLs that are in use.
import { trimAttachmentCache } from "../services/attachments.js";
import { trimThumbnailMemory } from "../services/card-thumbs.js";
import { state } from "../models/state.js";
import { forgetParkedTiles } from "../views/thread/day-groups.js";
import { allTiles } from "../views/thread/virtual.js";

export function initResources() {
	const trim = () => {
		forgetParkedTiles();
		const active = new Set([state.homeBackgroundUrl]);
		// Parked cards are out of the page but come back with the same <img>,
		// so their pictures are still in use. A video's src ends in "#t=0.1".
		const nodes = [...document.querySelectorAll("[src],[href]"), ...allTiles().flatMap((tile) => [...tile.querySelectorAll("[src]")])];
		for (const node of nodes) {
			if (node.src) active.add(String(node.src).split("#")[0]);
			if (node.href) active.add(String(node.href).split("#")[0]);
		}
		trimAttachmentCache(active); trimThumbnailMemory(active);
	};
	setInterval(trim, 30000);
	document.addEventListener("visibilitychange", trim);
}
