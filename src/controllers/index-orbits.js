// The Orbits view of an Index's page and of the list of Indexes: which cards and
// sections go in it, and what a tap or a drag does. Drawn by views/orbit/orbits.js.
import { rootIndexes, treeEntries } from "../models/index-rules.js";
import { entryFacts, placeIndex } from "../models/indexes.js";
import { MOST, skyPlaces } from "../models/orbit-map.js";
import { isPrivate } from "../models/private-cards.js";
import { report } from "../models/problems.js";
import { state } from "../models/state.js";
import { toast } from "../views/components/sheet.js";
import { orbitsEl } from "../views/orbit/orbits.js";
import { countWords, indexById, noteById } from "./index-parts.js";
import { go } from "./route.js";
import { markDirty } from "./sync.js";

// Where each map was left, so opening a card and coming back finds the same sky.
const cameras = new Map();

/** What circles an Index: its own cards (private ones are left out, as on Cards) and the Indexes inside it. */
function insidesOf(index, ctx) {
	const entries = treeEntries(index, ctx.notes, ctx.indexes, ctx.facts);
	const cards = entries.filter((e) => e.kind === "note").map((e) => ctx.notes.get(e.id)).filter((n) => !isPrivate(n));
	const moons = entries.filter((e) => e.kind === "index").map((e) => ctx.indexes.get(e.id)).map((x) => ({ index: x, words: countWords(x) }));
	return { index, words: countWords(index), cards: cards.slice(0, MOST), moons, all: cards.length };
}
const context = () => ({ notes: noteById(), indexes: indexById(), facts: entryFacts() });

const on = {
	card: (id) => go(`note/${id}`),
	index: (id) => go(`index/${id}`),
	place: async (id, spot) => {
		try {
			await placeIndex(id, spot);
			markDirty();
		} catch (e) {
			report("Where an Index was put could not be saved", e, { part: "Index" });
			toast("Could not keep that place. Please try again.");
		}
	},
};

/** One Index: its shape in the middle, its cards around it and its sections farther out. */
export function orbitOf(index) {
	const galaxy = { ...insidesOf(index, context()), x: 0, y: 0 };
	return orbitsEl([galaxy], {
		label: `Cards around ${index.name}`,
		alone: true,
		left: cameras.get(index.id),
		keep: (view) => cameras.set(index.id, view),
		more: galaxy.all > MOST ? `The first ${MOST} of ${galaxy.all} cards. List has them all.` : "",
		on,
	});
}

/** Every Index that isn't inside another, floating where the person put it. */
export function skyOfIndexes() {
	const ctx = context();
	const top = rootIndexes(state.indexes);
	const places = skyPlaces(top);
	return orbitsEl(top.map((x) => ({ ...insidesOf(x, ctx), ...places.get(x.id) })), {
		label: "Your Indexes",
		left: cameras.get(""),
		keep: (view) => cameras.set("", view),
		on,
	});
}
