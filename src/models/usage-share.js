// How much each of the person's devices used this month (Gemini summaries,
// Marker PDF pages, Firecrawl credits), carried in the backup so the Usage
// page can add them up across devices. state.usageByDevice:
//   { [deviceId]: { month: "2026-11", summaries, markerPages, firecrawlCredits, at } }
import { db, uid } from "./db.js";
import { state } from "./state.js";

const month = () => new Date().toISOString().slice(0, 7);

/** This device's id, made the first time. */
export async function deviceId() {
	let id = await db.getSetting("deviceId", "");
	if (!id) {
		id = uid();
		await db.setSetting("deviceId", id);
	}
	return id;
}

/** Only well-formed entries of this month, from a backup or storage. */
export function normalizeUsage(map) {
	const out = {};
	if (!map || typeof map !== "object") return out;
	const num = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
	for (const [id, u] of Object.entries(map).slice(0, 20)) {
		if (!u || typeof u !== "object" || u.month !== month() || typeof u.at !== "string") continue;
		out[id] = { month: u.month, summaries: num(u.summaries), markerPages: num(u.markerPages), firecrawlCredits: num(u.firecrawlCredits), at: u.at };
	}
	return out;
}

/** Another device's figures: the newer entry per device wins. */
export function mergeUsage(incoming) {
	const next = { ...normalizeUsage(state.usageByDevice) };
	for (const [id, u] of Object.entries(normalizeUsage(incoming))) if (!next[id] || u.at > next[id].at) next[id] = u;
	state.usageByDevice = next;
	return db.setSetting("usageByDevice", next);
}

/** Records this device's figures for this month. */
export async function recordOwnUsage({ summaries, markerPages, firecrawlCredits }) {
	const id = await deviceId();
	const cur = state.usageByDevice[id];
	if (cur && cur.summaries === summaries && cur.markerPages === markerPages && cur.firecrawlCredits === firecrawlCredits) return;
	state.usageByDevice = { ...normalizeUsage(state.usageByDevice), [id]: { month: month(), summaries, markerPages, firecrawlCredits, at: new Date().toISOString() } };
	await db.setSetting("usageByDevice", state.usageByDevice);
}

/** All devices together this month, and how many devices that is. */
export function usageAcrossDevices() {
	const all = Object.values(normalizeUsage(state.usageByDevice));
	return {
		devices: all.length,
		summaries: all.reduce((s, u) => s + u.summaries, 0),
		markerPages: all.reduce((s, u) => s + u.markerPages, 0),
		firecrawlCredits: all.reduce((s, u) => s + u.firecrawlCredits, 0),
	};
}
