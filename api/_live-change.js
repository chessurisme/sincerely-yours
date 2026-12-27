// What an API change made, locked for the person's own open devices (src/services/live-seal.js),
// so it shows there before they have synced. Only a change to one card or one Index: anything
// wider, or with a new file, waits for the sync that takes the op in.
import { changeMessage } from "../src/models/live-sync.js";
import { readKey, sealChange } from "../src/services/live-seal.js";

/**
 * The one thing `next` (applyOps) changed in `before`, as models/live-change.js reads it, or
 * null. `file`: the op's file on Drive, so a device that took the change doesn't take the op too.
 */
export function changeFrom(before, next, file) {
	if (!file || next.boxesChanged) return null;
	const things = [];
	const was = new Map(before.notes.map((n) => [n.id, n]));
	for (const id of next.changed) {
		const note = next.notes.find((n) => n.id === id);
		const old = was.get(id);
		const had = new Set(((old && old.attachments) || []).map((a) => a.id));
		if (!note || (note.attachments || []).some((a) => !had.has(a.id))) return null;
		things.push({ note, over: old ? [old.updatedAt] : [] });
	}
	const marks = Object.keys(next.deleted).filter((id) => next.deleted[id] !== before.deleted[id]);
	for (const id of marks) {
		const old = was.get(id);
		const entry = next.trash.find((e) => e.note.id === id);
		things.push({ id, at: next.deleted[id], over: old ? [old.updatedAt] : [], ...(old && entry ? { entry } : {}) });
	}
	if (next.indexesChanged) {
		const at = new Map(before.indexes.map((x) => [x.id, x.updatedAt]));
		for (const index of next.indexes) if (at.get(index.id) !== index.updatedAt) things.push({ index });
	}
	return things.length === 1 ? { ...things[0], file } : null;
}

/** The message to publish, or null: no key yet (or one locked with a password), more than one thing, too big. */
export async function sealedMessage(mind, before, next, file) {
	const change = changeFrom(before, next, file);
	const key = change && (await mind.liveKey());
	if (!key || typeof key.id !== "string" || typeof key.key !== "string") return null;
	const sealed = await sealChange(await readKey(key.key), change);
	return sealed ? changeMessage("api", key.id, sealed) : null;
}
