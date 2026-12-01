// Taps on attachment cards anywhere, and downloading a file.
import * as attView from "../views/attachments.js";
import { findAttachment } from "../models/find-attachment.js";
import { state } from "../models/state.js";
import { toast } from "../views/components/sheet.js";
import { openFileView } from "../views/file-viewer.js";

export async function downloadAttachment(id) {
	const meta = findAttachment(id);
	if (!meta) return;
	if (await attView.download(meta)) return;
	toast(state.driveBackup ? "This file hasn't come down from Google Drive yet. Pull down to sync." : "This file isn't on this device");
}

/**
 * Taps on attachment cards, anywhere they're shown. A FileCard opens the file
 * viewer (download is in there); a playing video keeps its own controls.
 * Returns true when handled.
 */
export function attachmentClick(e) {
	const dl = e.target.closest("[data-download]");
	if (dl) {
		e.preventDefault();
		e.stopPropagation();
		openFileView(dl.dataset.download);
		return true;
	}
	return !!e.target.closest(".att--playing, .att__play, .att__track");
}
