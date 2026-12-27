// What the person's open devices tell each other (controllers/live-sync.js sends and
// hears it through Ably). In the open, a message only ever holds card ids and the
// sending device's id: never a title, words, a link or a picture. A changed card goes
// only as text locked with the person's own key (services/live-seal.js).
//
//   coming: { from, ids }        cards saved on `from`, not yet on Drive
//   change: { from, k, sealed }  one changed card, delete or Index, locked with the key named `k`
//   ready:  { from, ids }        `from` has put its backup (or an API change) on Drive
//
// A change is a head start, never the record: Drive's copy still settles everything, so
// one that is lost, doubled or late does no harm, and one in doubt is left to Drive
// (what a change holds, and when it is taken: models/live-change.js).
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

/** The message for one sealed change. */
export const changeMessage = (from, k, sealed) => ({ name: "change", data: JSON.stringify({ from: String(from || "").slice(0, 100), k, sealed }) });

/** A message as Ably delivers it (over SSE: `{ name, data, encoding }`), or null when it isn't one of ours. */
export function readLiveMessage(raw) {
	let msg = raw;
	try {
		if (typeof msg === "string") msg = JSON.parse(msg);
		if (!msg || !(KINDS.has(msg.name) || msg.name === "change")) return null;
		let data = msg.data;
		if (typeof data === "string") data = JSON.parse(data);
		if (!data || typeof data !== "object") return null;
		if (msg.name === "change") return typeof data.k === "string" && typeof data.sealed === "string" && data.sealed ? { kind: "change", from: typeof data.from === "string" ? data.from : "", ids: [], k: data.k, sealed: data.sealed } : null;
		return { kind: msg.name, from: typeof data.from === "string" ? data.from : "", ids: cleanIds(data.ids) };
	} catch (_) {
		return null;
	}
}

/** Of the ids a ping names, the ones this device doesn't have yet (nor has thrown away). */
export function missingHere(ids, { notes = [], trash = [], deleted = {} } = {}) {
	if (!ids.length) return [];
	const here = new Set(notes.map((n) => n.id));
	for (const e of trash) if (e && e.note) here.add(e.note.id);
	return ids.filter((id) => !here.has(id) && !Object.hasOwn(deleted || {}, id));
}
