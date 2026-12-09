// The small pings that tell the person's other open devices a card is on its
// way (controllers/live-sync.js sends and hears them through Ably). A ping only
// ever holds card ids and the sending device's id: never a title, words, a
// link or a picture. It says "look now"; the cards themselves still come from
// the person's own Google Drive.
//
//   coming: { from, ids }  cards saved on `from`, not yet on Drive
//   ready:  { from, ids }  `from` has put its backup (or an API change) on Drive
//
// Pure, no DOM: tested in tests/live-sync.test.js.

/** More than this many at once is a restore or an import, not cards being saved: only the count matters then. */
export const MAX_IDS = 12;
const ID_RE = /^[\w-]{1,100}$/;
const KINDS = new Set(["coming", "ready"]);

const cleanIds = (ids) => (Array.isArray(ids) ? [...new Set(ids.filter((id) => typeof id === "string" && ID_RE.test(id)))].slice(0, MAX_IDS) : []);

/** The message to publish: an Ably message body. */
export function liveMessage(kind, from, ids = []) {
	if (!KINDS.has(kind)) throw new Error(`Unknown ping: ${kind}`);
	return { name: kind, data: JSON.stringify({ from: String(from || "").slice(0, 100), ids: cleanIds(ids) }) };
}

/** A message as Ably delivers it (over SSE: `{ name, data, encoding }`), or null when it isn't one of ours. */
export function readLiveMessage(raw) {
	let msg = raw;
	try {
		if (typeof msg === "string") msg = JSON.parse(msg);
		if (!msg || !KINDS.has(msg.name)) return null;
		let data = msg.data;
		if (typeof data === "string") data = JSON.parse(data);
		if (!data || typeof data !== "object") return null;
		return { kind: msg.name, from: typeof data.from === "string" ? data.from : "", ids: cleanIds(data.ids) };
	} catch (_) {
		return null;
	}
}

/** The cards in `notes` that `known` hasn't seen: the ones this device just made. */
export function newIds(known, notes) {
	const out = [];
	for (const n of notes) if (n && n.id && !known.has(n.id)) out.push(n.id);
	return out;
}

/** Of the ids a ping names, the ones this device doesn't have yet (nor has thrown away). */
export function missingHere(ids, { notes = [], trash = [], deleted = {} } = {}) {
	if (!ids.length) return [];
	const here = new Set(notes.map((n) => n.id));
	for (const e of trash) if (e && e.note) here.add(e.note.id);
	return ids.filter((id) => !here.has(id) && !Object.hasOwn(deleted || {}, id));
}
