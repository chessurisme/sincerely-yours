// The file viewer's buttons and keys.
import { $ } from "../views/dom.js";
import { closeFileView, fileview, fileviewMeta } from "../views/file-viewer.js";
import { downloadAttachment } from "./attachments.js";

export function initFileViewer() {
	$("#fileview-close").addEventListener("click", closeFileView);
	$("#fileview-download").addEventListener("click", () => {
		if (fileviewMeta) downloadAttachment(fileviewMeta.id);
	});
	document.addEventListener("keydown", (e) => {
		if (e.key === "Escape" && !fileview.hidden) {
			e.stopImmediatePropagation();
			closeFileView();
		}
	});
}
