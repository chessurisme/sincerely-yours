// Same Space's connections as the Drive file holds them (services/space/sync.js):
// { app, v, cards: { shortId: [at, all, images?] } }, each list packed into
// short strings (models/space-score.js). No DOM, so the tests can use it.
import { EXPORT_SIGNATURE, SPACE_VERSION } from "../config/constants.js";
import { packList, unpackList } from "./space-score.js";

export const SPACE_SIGNATURE = `${EXPORT_SIGNATURE}-space`;

/** The lists of `ids` (rows from `rowOf`), packed. */
export function packSpace(ids, rowOf) {
	const cards = {};
	for (const id of ids) {
		const r = rowOf(id);
		if (!r || !r.all || !r.all.length) continue;
		cards[id] = r.images && r.images.length ? [r.at, packList(r.all), packList(r.images)] : [r.at, packList(r.all)];
	}
	return { app: SPACE_SIGNATURE, v: SPACE_VERSION, cards };
}

/** Rows from the file, checked; [] for anything that isn't one. */
export function unpackSpace(data) {
	if (!data || data.app !== SPACE_SIGNATURE || typeof data.cards !== "object" || !data.cards) return [];
	const rows = [];
	for (const [id, v] of Object.entries(data.cards)) {
		if (!/^[a-z0-9]{1,16}$/.test(id) || !Array.isArray(v) || typeof v[0] !== "string") continue;
		const all = unpackList(v[1]);
		if (!all.length) continue;
		const images = unpackList(v[2]);
		rows.push({ id, at: v[0], v: data.v, all, ...(images.length ? { images } : {}) });
	}
	return rows;
}
