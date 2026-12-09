// What a sync has to send, worked out without Drive or the page.
//
// Changes are counted, so a sync knows whether one came in while it ran. Most
// sync within a moment. A few change all the time and matter little (where
// you are in a PDF): they never make a running sync go round again, and go up
// with the next sync or on their own after LAZY_MS.
//
// And before an upload that only the merge asked for, the backup as it would
// be written is compared with Drive's, in the terms the merge itself uses
// (ids and times). A merge that calls Drive behind over a difference in how a
// time or an id is written would otherwise send the whole backup on every sync.

/** Synced settings that wait for the next sync instead of starting one. */
export const LAZY_KEYS = new Set(["pdfPositions"]);
/** How long a lazy change waits when nothing else starts a sync. */
export const LAZY_MS = 5 * 60 * 1000;

/** Counts local changes. `urgent` ones make a running sync run once more. */
export function dirtyTracker() {
	let all = 0;
	let urgent = 0;
	// What the last full upload carried. Starts behind: a change waiting from
	// the last visit counts as urgent until something has gone up.
	let upUrgent = -1;
	return {
		mark({ lazy = false } = {}) {
			all++;
			if (!lazy) urgent++;
		},
		/** Taken just before the backup is built. */
		snapshot: () => ({ all, urgent }),
		/** After a sync built from `snap`: `clean` when nothing changed since, `again` when an urgent change did. */
		since: (snap) => ({ clean: snap.all === all, again: snap.urgent !== urgent }),
		/** The backup built from `snap` is on Drive. */
		uploaded(snap) {
			upUrgent = snap.urgent;
		},
		/** Whether an urgent change has not gone up yet. */
		urgentWaiting: () => upUrgent !== urgent,
	};
}

const VALID_ID = /^[\w-]{1,100}$/;
const timeOf = (t) => {
	const ms = typeof t === "string" ? Date.parse(t) : NaN;
	return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
};
const lines = (list) => list.sort().join("\n");

/** A tombstone Drive can hold: a valid id and a readable time (models/backup.js: parseBackup). */
export const keptTombstone = (id, at) => VALID_ID.test(id) && !!timeOf(at);

/** Two tombstone times for the same moment, however they are written. */
export const sameTime = (a, b) => a === b || (!!timeOf(a) && timeOf(a) === timeOf(b));

function parts(data) {
	return {
		cards: lines((data.notes || []).map((n) => `${n.id}@${n.updatedAt || ""}@${n.article ? 1 : 0}`)),
		deleted: lines(Object.entries(data.deleted || {}).filter(([id, at]) => keptTombstone(id, at)).map(([id, at]) => `${id}@${timeOf(at)}`)),
		trash: lines((data.trash || []).map((e) => `${e?.note?.id}@${timeOf(e?.trashedAt)}`)),
		boxes: lines((data.boxes || []).map((b) => `${b.id}@${b.updatedAt || ""}`)),
		indexes: lines((data.indexes || []).map((x) => `${x.id}@${x.updatedAt || ""}`)),
		settings: lines(Object.entries(data.settings || {}).map(([key, row]) => `${key}@${(row && row.at) || ""}`)),
	};
}

/**
 * Where the backup this device would write differs from Drive's copy (as
 * read by the pull): "cards", "deleted", "trash", "boxes" or "settings", or
 * null when Drive already holds the same.
 */
export function driveDiffers(local, remote) {
	if (!remote) return "cards";
	const a = parts(local);
	const b = parts(remote);
	return Object.keys(a).find((key) => a[key] !== b[key]) || null;
}

/**
 * The cards Drive's backup lists that this device has never had: not among its
 * cards, not in its Trash, not deleted here. Read from the volume list alone
 * (each volume names its card ids), so a device knows cards are on their way
 * before it downloads them, and shows a fetching card meanwhile.
 */
export function incomingIds({ volumes = [], notes = [], trash = [], deleted = {} }) {
	const known = new Set(notes.map((n) => n.id));
	for (const e of trash) if (e?.note?.id) known.add(e.note.id);
	const out = new Set();
	for (const v of volumes) for (const id of v?.ids || []) if (!known.has(id) && !deleted[id]) out.add(id);
	return [...out];
}
