// Views own DOM; the resource services receive only the URLs that are in use.
import { trimAttachmentCache } from "../services/attachments.js";
import { trimThumbnailMemory } from "../services/card-thumbs.js";
import { state } from "../models/state.js";
import { forgetParkedTiles } from "../views/thread/day-groups.js";

export function initResources() {
	const trim = () => {
		forgetParkedTiles();
		const active = new Set([state.homeBackgroundUrl]);
		for (const node of document.querySelectorAll("[src],[href]")) {
			if (node.src) active.add(node.src);
			if (node.href) active.add(node.href);
		}
		trimAttachmentCache(active); trimThumbnailMemory(active);
	};
	setInterval(trim, 30000);
	document.addEventListener("visibilitychange", trim);
}
