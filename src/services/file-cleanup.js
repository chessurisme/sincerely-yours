// Clearing stored files nothing points at any more.
import * as attFiles from "./attachments.js";
import { composer } from "../models/composer-session.js";
import { db } from "../models/db.js";
import { state } from "../models/state.js";

/** Drop stored files that no note, draft, share, or home background points at any more. */
export async function gcFiles() {
	const active = [...state.draft.files, ...composer.files].map((file) => file.id);
	for (const id of await db.collectFiles(active)) attFiles.forget(id);
}
