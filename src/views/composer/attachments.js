// The files attached to the note being written.
//
// Picked (or shared) files are stored in IndexedDB straight away, so a draft
// keeps them across closing the editor and reloads; the note only points at
// them by id. Files nothing points at any more are cleared by gcFiles().
import * as att from "../../models/attachments.js";
import { composer } from "../../models/composer-session.js";
import { refreshSave } from "./composer.js";
import { editorAtts } from "./elements.js";

export function renderComposerFiles() {
	editorAtts.hidden = !composer.files.length;
	editorAtts.replaceChildren(
		...composer.files.map((meta) => {
			const item = document.createElement("div");
			item.className = "atts__item";
			const remove = document.createElement("button");
			remove.type = "button";
			remove.className = "atts__remove";
			remove.dataset.remove = meta.id;
			remove.setAttribute("aria-label", `Remove ${meta.name}`);
			remove.innerHTML = `<svg class="icon icon--16"><use href="#i-x" /></svg>`;
			item.append(att.attachmentEl(meta), remove);
			return item;
		}),
	);
	refreshSave();
}
