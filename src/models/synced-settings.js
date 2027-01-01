// Settings that travel with the backup to Google Drive; the newer change wins. What
// belongs to this device alone (its sign-in, its id, caches, a draft being typed)
// never leaves it. No IndexedDB here: models/db.js tells this module of each write.
// See docs/wiki/sync-and-backup.md.
import { CHATS_KEY, mergeChats } from "./orbit-chats.js";

export const SYNCED_KEYS = new Set([
	// Content you made
	"calloutPresets",
	"canvasComponents",
	"canvasScratch",
	"reminders",
	"feelings",
	"aiHistory",
	"pdfPositions",
	"indexDismissed",
	"avatar",
	CHATS_KEY,
	// How the app looks and what it shows
	"theme",
	"textSize",
	"columns",
	"phoneColumns",
	"showDates",
	"wrap",
	"shelfSort",
	"canvasSnap",
	"boardHidden",
	"pinsHidden",
	"readerNotesHidden",
	"transcriptHidden",
	"transcriptParagraphs",
	"transcriptTimes",
	"footnotesHidden",
	// Home: whether the cards sit under the doorway, and saved background file metadata
	"homeScroll",
	"homeBackground",
	"homeBackgrounds",
	// Orbit's look (models/orbit.js)
	"orbit",
	// When its weekly look back was last shown, so one device is enough (models/orbit-week.js)
	"orbitWeek",
]);

// Settings where the newer copy would lose something: two devices' copies are put together instead.
const MERGED = { [CHATS_KEY]: mergeChats };

/** The settings row that holds when each synced setting last changed here. */
export const STAMPS_KEY = "settingsStamps";

// A setting bigger than this stays on this device (a huge unsaved Canvas
// board full of pictures would make every sync slow). About 1.5 MB as JSON.
const MAX_CHARS = 1.5 * 1024 * 1024;

const values = new Map();
let stamps = {};

const sizeOk = (value) => {
	try {
		return JSON.stringify(value ?? null).length <= MAX_CHARS;
	} catch (_) {
		return false;
	}
};

export const isSyncedKey = (key) => SYNCED_KEYS.has(key);

/** At start: the synced settings as stored (a Map of key -> value, from db.allSettings()). */
export function loadSyncedSettings(settings) {
	values.clear();
	for (const key of SYNCED_KEYS) if (settings.has(key)) values.set(key, settings.get(key));
	const saved = settings.get(STAMPS_KEY);
	stamps = saved && typeof saved === "object" ? { ...saved } : {};
}

/**
 * A synced setting was saved (models/db.js, which also stores the stamp):
 * its value and when it changed, now or, for one from Drive, Drive's time.
 */
export function noteSyncedSetting(key, value, at) {
	values.set(key, value);
	stamps = { ...stamps, [key]: at };
}

/** For the backup: { key: { value, at } }, every synced setting this device has. */
export function syncedSettingsPayload() {
	const out = {};
	for (const [key, value] of values) {
		if (value === undefined || !sizeOk(value)) continue;
		out[key] = { value, at: stamps[key] || "" };
	}
	return out;
}

/** Drive's settings as read from a backup: only known keys, each { value, at }. */
export function normalizeSyncedSettings(raw) {
	const out = {};
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
	for (const [key, row] of Object.entries(raw)) {
		if (!SYNCED_KEYS.has(key) || !row || typeof row !== "object" || !("value" in row) || !sizeOk(row.value) || (row.at && !Number.isFinite(Date.parse(row.at)))) continue;
		out[key] = { value: row.value, at: typeof row.at === "string" ? row.at : "" };
	}
	return out;
}

/**
 * Compares Drive's settings with this device's. Returns { take, stale }:
 * `take` is [key, value, at] for each setting Drive changed later; `stale`
 * is whether Drive lacks or has an older copy of one this device has.
 */
export function compareSyncedSettings(remote) {
	const take = [];
	let stale = false;
	for (const key of SYNCED_KEYS) {
		const r = remote[key];
		const here = values.has(key) && values.get(key) !== undefined;
		const mine = stamps[key] || "";
		if (r && here && MERGED[key]) {
			const both = MERGED[key](values.get(key), r.value);
			const text = JSON.stringify(both);
			if (text !== JSON.stringify(values.get(key))) take.push([key, both, r.at > mine ? r.at : mine]);
			if (text !== JSON.stringify(r.value) && sizeOk(both)) stale = true;
			continue;
		}
		// Too big to send (a Canvas board full of pictures): it stays on this
		// device, and Drive's copy replaces it only when it truly changed later.
		// Treating it as missing let an older board on Drive wipe the newer one here.
		if (here && !sizeOk(values.get(key))) {
			if (r && r.at > mine) take.push([key, r.value, r.at]);
			continue;
		}
		const have = here;
		// The same time on both (two copies from before settings synced): Drive's wins, so devices agree.
		const tie = r && have && r.at === mine && JSON.stringify(r.value) !== JSON.stringify(values.get(key));
		if (r && (!have || r.at > mine || tie)) take.push([key, r.value, r.at]);
		else if (have && (!r || mine > r.at)) stale = true;
	}
	return { take, stale };
}
