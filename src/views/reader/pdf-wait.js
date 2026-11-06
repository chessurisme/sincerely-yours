// A PDF whose file is still coming down to this device from Drive. The reader's
// PDF views (its pages, and its text) wait on screen for it: "Syncing the PDF…"
// at first, and after WAIT_HINT_MS a hint to check the connection or refresh.
import * as att from "../../models/attachments.js";

export const WAIT_HINT_MS = 20000;
const SYNCING = "Syncing the PDF… it will show here in a moment.";
const SLOW = "This is taking a while. Check your internet connection, or refresh the app.";

/** Thrown when a PDF's file isn't on this device yet. */
export class PdfComing extends Error {
	constructor(fileId) {
		super("The PDF is still syncing to this device.");
		this.fileId = fileId;
	}
}

/**
 * Waits for file `fileId` to come down, while `node` is on screen, then
 * resolves with `onFile()`. `status` says what's happening.
 */
export function waitForPdfFile(fileId, node, status, onFile) {
	const say = (text) => (status.dataset.say = text);
	say(SYNCING);
	const hint = setTimeout(() => node.isConnected && say(SLOW), WAIT_HINT_MS);
	return new Promise((resolve) => {
		const listen = () =>
			att.whenHere(fileId, node, (url) => {
				// Not here yet (the sync gave up for now): keep waiting while the card is on screen.
				if (!url) return listen();
				clearTimeout(hint);
				resolve(onFile());
			});
		listen();
	});
}
