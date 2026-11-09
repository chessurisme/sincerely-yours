// Files dragged onto the app from the computer: as on Google Drive, the
// screen says "Drop to save", and each file dropped is saved at once as a
// card of its own (controllers/share-target.js). Dropped into something that
// takes files itself (a picture into a note being written), it's left to that.
import { toast } from "../views/components/sheet.js";
import { lockWall } from "../views/elements.js";
import { saveDroppedFiles } from "./share-target.js";

// Where a drop belongs to the thing under it, not to the app.
const OWN_DROP = ".ProseMirror, textarea, input, [contenteditable='true'], #editor-body, #editor-atts, .app--canvas #canvas";

const hasFiles = (e) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");

export function initDropUpload() {
	const veil = document.createElement("div");
	veil.className = "drop-veil";
	veil.hidden = true;
	veil.setAttribute("aria-hidden", "true");
	veil.innerHTML = `<div class="drop-veil__box"><svg class="icon icon--24" aria-hidden="true"><use href="#i-cloud-upload" /></svg><span>Drop to save</span></div>`;
	document.body.append(veil);

	// dragenter and dragleave come for every element passed over: count them.
	let depth = 0;
	const hide = () => {
		depth = 0;
		veil.hidden = true;
	};
	const mine = (e) => hasFiles(e) && lockWall.hidden && !(e.target instanceof Element && e.target.closest(OWN_DROP));

	document.addEventListener("dragenter", (e) => {
		if (!hasFiles(e) || !lockWall.hidden) return;
		depth++;
		veil.hidden = false;
	});
	document.addEventListener("dragleave", (e) => {
		if (!hasFiles(e)) return;
		depth = Math.max(0, depth - 1);
		if (!depth) veil.hidden = true;
	});
	document.addEventListener("dragover", (e) => {
		if (!hasFiles(e)) return;
		// Over a text box or a note being written, the drop is theirs.
		veil.classList.toggle("drop-veil--away", !mine(e));
		if (!mine(e)) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = "copy";
	});
	document.addEventListener("drop", async (e) => {
		// Taken by what it was dropped into (a picture into a note): done. Not
		// taken (a PDF into a note): saved as a card, rather than the browser
		// leaving the app to open it.
		const own = !mine(e) && (e.defaultPrevented || !hasFiles(e) || !lockWall.hidden);
		hide();
		if (own) return;
		e.preventDefault();
		const files = Array.from(e.dataTransfer.files || []);
		if (!files.length) return;
		if (files.length > 1) toast(`Saving ${files.length} files…`);
		const saved = await saveDroppedFiles(files);
		if (files.length > 1) toast(saved ? `Saved ${saved} file${saved === 1 ? "" : "s"}` : "Could not save those files");
		else if (!saved) toast("Could not save that file");
	});
	window.addEventListener("dragend", hide);
}
