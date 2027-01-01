// What Same Space's map shows: its stars, the threads between them and its
// words, for one card's constellation or for the whole space.
import { SPACE_MATCH_MIN, SPACE_SHOWN } from "../../config/constants.js";
import { feelingsOf, layoutStars, spaceLinks } from "../../models/constellation.js";
import { cardType } from "../../models/note.js";
import { TYPE_LABEL } from "../../models/card-types.js";
import { shortName } from "../../models/on-this-day.js";
import { cachedIds, noteByShort, rowFor } from "../../models/space-cache.js";
import { sitsOnCard } from "../../models/child-cards.js";
import { state } from "../../models/state.js";
import { resort } from "../../models/space-score.js";
import { isPictureCard } from "../../models/space.js";
import { isPrivate } from "../../models/private-cards.js";
import { cardEmotions } from "../../models/feelings.js";
import { pairScores, relatedEntries } from "../../services/space/index.js";
import { LEANS, spaceView } from "../thread/space.js";
import { searchType } from "../thread/search.js";

const NEAR_LINE = 0.55; // two neighbours this close get a line between them
/** Stars are drawn at this share of their old size, as small as the recorded graph's. */
export const SMALL = 0.6;

// A note sitting on a card stays on its card: the map leaves it out (models/child-cards.js).
// A private one stays out too, unless the map is its own.
const onMap = (sid, secret = false) => {
	const n = noteByShort(sid);
	return n && !sitsOnCard(state.notes, n) && (secret || !isPrivate(n)) ? n : null;
};

/** Each star's threads (`connected`), its weight and size from how many it has, and its feelings. */
function withThreads(data, whole) {
	const { nodes, links } = data;
	const connected = nodes.map(() => []);
	for (const l of links) {
		connected[l.a].push(l);
		connected[l.b].push(l);
	}
	for (const [i, n] of nodes.entries()) {
		if (!whole) {
			const degree = connected[i].length;
			n.mass = 1 + Math.min(degree, 8) * 0.12;
			if (n !== nodes[0]) n.size += Math.min(degree, 6) * 0.1;
		}
		n.size *= SMALL;
		n.feelings = feelingsOf(cardEmotions(n.note));
		n.feeling = n.feelings[0] || "";
	}
	return { ...data, connected };
}

/** The constellation's stars and threads, or null when the card has no list. */
export async function constellationOf({ id, images }) {
	const middle = noteByShort(id);
	const row = rowFor(id);
	if (!middle || !row) return null;
	const mix = LEANS[spaceView.lean] || LEANS.mix;
	const lean = spaceView.lean;
	const type = searchType();
	let list = resort((images ? row.images : row.all) || [], mix);
	try { const full = await relatedEntries(id, { mix, picturesOnly: images, types: type ? [type] : null }); if (Array.isArray(full)) list = full; } catch (_) { /* the saved list still works */ }
	list = list.filter((e) => e.s >= SPACE_MATCH_MIN && e.to !== id && onMap(e.to, isPrivate(middle)) && (!images || isPictureCard(noteByShort(e.to))) && (!type || cardType(noteByShort(e.to)) === type)).slice(0, SPACE_SHOWN);
	const ids = list.map((e) => e.to);
	let pairs = null;
	try {
		const got = await pairScores(ids, mix);
		// The worker leaves out cards it has no numbers for: fit its table to ours.
		const at = new Map(got.ids.map((x, i) => [x, i]));
		pairs = ids.map((a) => ids.map((b) => (at.has(a) && at.has(b) ? got.scores[at.get(a)][at.get(b)] : 0)));
	} catch (_) {
		pairs = null; // the map still shows, from the distances to the middle alone
	}
	if (lean !== spaceView.lean || type !== searchType()) return null;
	const start = layoutStars(list.map((e) => e.s / 100), pairs);
	const nodes = [middle, ...list.map((e) => noteByShort(e.to))].map((note, i) => ({
		note,
		sid: i ? list[i - 1].to : id,
		e: i ? list[i - 1] : null,
		x: start[i].x,
		y: start[i].y,
		vx: 0,
		vy: 0,
		mass: 1,
		size: i ? 1.8 + (list[i - 1].s / 100) * 1.3 : 4,
		shown: true,
		order: i,
		g: null,
	}));
	// Each thread keeps the length it was laid out with: the map rests as it was drawn.
	const links = [];
	const addLink = (a, b, strength, near) => links.push({ a, b, rest: Math.hypot(nodes[b].x - nodes[a].x, nodes[b].y - nodes[a].y), strength, near });
	list.forEach((e, i) => addLink(0, i + 1, 0.4 + (e.s / 100) * 0.6, false));
	if (pairs) {
		const seen = new Set();
		for (let i = 0; i < ids.length; i++) {
			const near = pairs[i].map((score, j) => ({ score, j })).filter((p) => p.j !== i && p.score >= NEAR_LINE).sort((a, b) => b.score - a.score).slice(0, 3);
			for (const { score, j } of near) {
				const key = [i, j].sort((a, b) => a - b).join(":");
				if (seen.has(key)) continue;
				seen.add(key);
				addLink(i + 1, j + 1, 0.3 + score - NEAR_LINE, true);
			}
		}
	}
	for (const l of links) {
		const e = nodes[l.b].e;
		l.opacity = Math.min(0.85, l.near ? 0.25 + (l.strength - 0.3) * 1.6 : 0.18 + (e ? e.s / 100 : 0) * 0.45);
	}
	const lensWord = lean === "look" ? "of their look and feel" : lean === "color" ? "colors" : lean === "meaning" ? "ideas" : lean === "feeling" ? "of their atmosphere" : "connections";
	return withThreads({
		middle,
		mix,
		nodes,
		links,
		eyebrow: "YOUR CONNECTED CARDS",
		title: shortName(middle),
		label: `Constellation of ${shortName(middle)}`,
		mapLabel: `${shortName(middle)} and ${list.length} cards near it`,
		summary: list.length ? `${list.length} related cards · Closer stars share more ${lensWord}` : `No related ${type ? `${(TYPE_LABEL[type] || type).toLowerCase()} cards` : images ? "photos" : "cards"} yet. Try another type or lens in Same Space.`,
	}, false);
}

/** Every placed card, oldest first, each joined to its two closest. */
export function wholeSpace() {
	const rows = cachedIds().map(rowFor).filter((r) => r && onMap(r.id));
	const times = new Map(rows.map((r) => [r.id, Date.parse(noteByShort(r.id).createdAt) || 0]));
	rows.sort((a, b) => times.get(a.id) - times.get(b.id));
	const index = new Map(rows.map((r, i) => [r.id, i]));
	const links = spaceLinks(rows, index, SPACE_MATCH_MIN);
	for (const l of links) l.opacity = 0.12 + Math.min(1, l.s / 100) * 0.3;
	const degree = new Array(rows.length).fill(0);
	for (const l of links) { degree[l.a]++; degree[l.b]++; }
	const nodes = rows.map((r, i) => ({ note: noteByShort(r.id), sid: r.id, e: null, x: 0, y: 0, vx: 0, vy: 0, mass: 1 + Math.min(degree[i], 8) * 0.12, size: 1.6 + Math.min(degree[i], 6) * 0.2, shown: false, order: i, g: null }));
	return withThreads({
		middle: null,
		mix: LEANS.mix,
		nodes,
		links,
		eyebrow: "YOUR WHOLE SPACE",
		title: "All your cards",
		label: "Your whole space",
		mapLabel: `All ${nodes.length} placed cards`,
		summary: nodes.length ? `${nodes.length} cards · ${links.length} connections · oldest first` : "No cards are placed in Same Space yet.",
	}, true);
}
