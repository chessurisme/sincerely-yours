// Finding an attachment's details by its id.
import * as att from "./attachments.js";
import { composer } from "./composer-session.js";
import { state } from "./state.js";

/** Every attachment we know of (saved notes and the draft), by id. */
export function findAttachment(id) {
	return att.attachmentIndex([...state.notes, { attachments: state.draft.files }, { attachments: composer.files }]).get(id);
}
