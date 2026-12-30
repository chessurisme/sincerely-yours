// Same Orbit (#/orbit): a small round of cards that are in no Index yet. Each goes
// to a shape it belongs with, waits, or goes to the Trash; Save makes the shapes
// Indexes. The rules are in models/orbit-round.js. Loaded when first opened.
import { shapeOf } from "../config/orbit-shapes.js";
import { findIndex, saveRound, undoRound } from "../models/indexes.js";
import { shortId } from "../models/note-links.js";
import { cleanRound, freeShapes, likelyIndexes, nameGroup, nextCard, pickRound, place, progress, putOff, rogues, startRound } from "../models/orbit-round.js";
import { report } from "../models/problems.js";
import { loadCache, rowFor } from "../models/space-cache.js";
import { state } from "../models/state.js";
import { haptic } from "../utils/haptics.js";
import { renderPins } from "../views/pins.js";
import { toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { drawCard, drawEnd, drawWords, flyCard, setStage, wireDrag } from "../views/orbit/same-orbit.js";
import { deleteNote } from "./note-actions.js";
import { go, parseHash } from "./route.js";
import { markDirty } from "./sync.js";

// On this device only: the round being sorted (ids, no words from a card but the
// names typed), and the cards that wait, with when each was put off.
const ROUND_KEY = "sy-orbit-round";
const LATER_KEY = "sy-orbit-later";
const read = (key) => {
	try {
		return JSON.parse(localStorage.getItem(key) || "null");
	} catch (_) {
		return null; // storage blocked, or not ours: a fresh start
	}
};
const keep = (key, value) => {
	try {
		if (value) localStorage.setItem(key, JSON.stringify(value));
		else localStorage.removeItem(key);
	} catch (_) {
		/* storage blocked: the round lasts until the app closes */
	}
};

const stage = setStage($("#orbit-body"));
let round = null; // models/orbit-round.js, plus `offered`: the Indexes shown from its start
let past = []; // the rounds before each step, for Undo
let picking = false; // choosing a shape nobody wears yet
let busy = false; // a card is on its way
let result = null; // what the last Save did, while its words show

const openIds = () => new Set(rogues(state.notes, state.indexes).map((n) => n.id));
const noteOf = (id) => state.notes.find((n) => n.id === id);

/** Same Space's rows go by short IDs; the round by whole ones. */
function rowReader() {
	const whole = new Map(state.notes.map((n) => [shortId(n), n.id]));
	const rows = new Map();
	return (id) => {
		if (!rows.has(id)) {
			const note = noteOf(id);
			const all = (note && rowFor(shortId(note))?.all) || [];
			rows.set(id, { all: all.filter((e) => whole.has(e.to)).map((e) => ({ to: whole.get(e.to), s: e.s || 0 })) });
		}
		return rows.get(id);
	};
}

async function newRound() {
	await loadCache();
	const open = rogues(state.notes, state.indexes);
	const later = read(LATER_KEY) || {};
	const rowOf = rowReader();
	const cards = pickRound(open, rowOf, { later });
	round = cards.length ? { ...startRound(cards), offered: likelyIndexes(cards, state.indexes, rowOf).map((x) => x.id) } : null;
	past = [];
	picking = false;
	keep(ROUND_KEY, round);
}

/** The page is in front: the round goes on where it was, or a new one starts. */
export async function openSameOrbit() {
	try {
		if (!round) round = read(ROUND_KEY);
		tidy();
		if (!round && !result) await newRound();
		if (parseHash().path === "orbit") draw();
	} catch (e) {
		report("Same Orbit could not open", e, { part: "Same Orbit" });
		drawWords(stage.body, { title: "This did not open.", text: "Your cards are safe. Please try again.", shape: "ring", buttons: [["next", "Try again"]] });
	}
}

/** Lets go of cards deleted, or put in an Index, somewhere else since. */
function tidy() {
	if (!round) return;
	const clean = cleanRound(round, openIds(), new Set(state.indexes.map((x) => x.id)));
	round = clean?.cards.length ? { ...clean, offered: (round.offered || []).filter(findIndex) } : null;
	keep(ROUND_KEY, round);
}

/** Moves the round on, keeping the one before for Undo. */
function step(next, words) {
	past.push(round);
	round = next;
	picking = false;
	keep(ROUND_KEY, round);
	draw();
	const { done, all } = progress(round);
	stage.say(`${words} ${done} of ${all}.`);
}

/** Everything the card can go to: this round's shapes and the likely Indexes, or the shapes still free. */
function targets(first) {
	if (picking || first) return freeShapes(round, taken()).slice(0, 6).map((s) => ({ key: `fresh:${s.id}`, shape: s.id, name: "", notes: [], fresh: true }));
	const groups = new Map(round.groups.filter((g) => g.index).map((g) => [g.index, g]));
	const notesOf = (g) => (g?.cards || []).map(noteOf).filter(Boolean);
	return [
		...round.groups.filter((g) => !g.index).map((g) => ({ key: g.key, shape: g.shape, name: g.name, notes: notesOf(g) })),
		...round.offered.map(findIndex).filter(Boolean).map((x) => ({ key: `index:${x.id}`, shape: shapeOf(x).id, name: x.name, notes: notesOf(groups.get(x.id)) })),
	];
}
/** Shapes the offered Indexes wear, so a new one looks different. */
const taken = () => round.offered.map(findIndex).filter(Boolean).map((x) => shapeOf(x).id);

function draw() {
	busy = false;
	if (result) return drawResult();
	if (!round) return drawHome();
	const id = nextCard(round);
	if (!id) {
		return drawEnd(stage.body, { groups: round.groups.map((g) => ({ ...g, notes: g.cards.map(noteOf).filter(Boolean) })), later: round.later.length });
	}
	const first = !round.groups.length && !round.offered.length;
	const card = drawCard(stage.body, {
		card: noteOf(id),
		targets: targets(first),
		picking,
		first,
		...progress(round),
		waiting: round.later.length,
		canUndo: past.length > 0,
		canPick: true,
	});
	const field = stage.body.querySelector(".so__field");
	const wasDrag = wireDrag(card, field, (el) => putOn(el));
	card.addEventListener("click", (e) => {
		// A finger lifted after a drag is not a tap on the card.
		if (wasDrag()) e.stopPropagation();
	});
}

function drawHome() {
	const any = state.notes.length > 0;
	drawWords(stage.body, {
		title: any ? "Every card has a home." : "No cards yet.",
		text: any ? "New cards you save will wait for you here." : "Save a few cards, then come back to put them in orbit.",
		shape: "pebble",
		buttons: any ? [["indexes", "See your Indexes"]] : [["cards", "Go to Cards"]],
	});
}

function drawResult() {
	const { cards, left } = result;
	drawWords(stage.body, {
		title: `${cards} ${cards === 1 ? "card" : "cards"} found a home.`,
		text: left ? `${left} more ${left === 1 ? "is" : "are"} still looking for one. No rush.` : "Every card has a home now.",
		shape: result.shape,
		buttons: [...(left ? [["next", "Another round"]] : []), ["indexes", "See them in orbit"]],
	});
}

/** The card goes to the shape `el`. */
function putOn(el) {
	const id = round && nextCard(round);
	if (!id || busy) return;
	const key = el.dataset.target;
	const fresh = key.startsWith("fresh:") && key.slice(6);
	const index = key.startsWith("index:") && findIndex(key.slice(6));
	const own = round.groups.find((g) => g.key === key);
	if (!fresh && !index && !own) return;
	busy = true;
	haptic("tap");
	const next = place(round, id, own ? { key } : index ? { index, shape: shapeOf(index).id } : { shape: fresh });
	const from = round;
	flyCard(stage.body.querySelector(".so-card"), el, () => {
		// A sync may have changed the round while the card flew.
		if (round !== from) return draw();
		step(next, `Put with ${own?.name || index?.name || `the ${own?.shape || fresh}`}.`);
	});
}

function wait() {
	const id = nextCard(round);
	if (!id || busy) return;
	keep(LATER_KEY, { ...(read(LATER_KEY) || {}), [id]: new Date().toISOString() });
	busy = true;
	const from = round;
	flyCard(stage.body.querySelector(".so-card"), null, () => (round === from ? step(putOff(round, id), "It will wait.") : draw()));
}

async function save() {
	if (busy) return;
	busy = true;
	const was = round;
	try {
		const saved = await saveRound(round.groups);
		const later = read(LATER_KEY) || {};
		// Only cards that are still looking for a home keep waiting.
		const open = openIds();
		keep(LATER_KEY, Object.fromEntries(Object.entries(later).filter(([id]) => open.has(id))));
		result = { cards: saved.cards, left: open.size, shape: round.groups[0].shape };
		round = null;
		past = [];
		keep(ROUND_KEY, null);
		changedIndexes();
		haptic("success");
		draw();
		toast("Saved to your Indexes", undefined, {
			label: "Undo",
			onClick: async () => {
				await undoRound(saved);
				round = was;
				result = null;
				keep(ROUND_KEY, round);
				changedIndexes();
				if (parseHash().path === "orbit") draw();
			},
		});
	} catch (e) {
		busy = false;
		report("A round of Same Orbit could not be saved", e, { part: "Same Orbit" });
		toast("Could not save. Your round is still here.");
	}
}
function changedIndexes() {
	markDirty({ now: true });
	renderPins();
}

const actions = {
	open: () => go(`note/${nextCard(round)}`),
	pick() {
		picking = !picking;
		draw();
		stage.body.querySelector(".so-shape")?.focus({ preventScroll: true });
	},
	later: wait,
	// The Trash keeps it, with Undo in the toast: a card with notes on it asks first.
	delete() {
		const note = noteOf(nextCard(round));
		if (note && !busy) deleteNote(note, { onDeleted: afterDelete });
	},
	undo() {
		round = past.pop() || round;
		picking = false;
		// A card put off and taken back isn't waiting anymore.
		const id = nextCard(round);
		const { [id]: _back, ...later } = read(LATER_KEY) || {};
		keep(LATER_KEY, later);
		tidy();
		draw();
		stage.say("Undone.");
	},
	restart() {
		const was = { round, past };
		round = { ...startRound(round.cards), offered: round.offered };
		past = [];
		keep(ROUND_KEY, round);
		draw();
		toast("Started over", undefined, {
			label: "Undo",
			onClick: () => {
				({ round, past } = was);
				keep(ROUND_KEY, round);
				if (parseHash().path === "orbit") draw();
			},
		});
	},
	save,
	async next() {
		result = null;
		await newRound();
		draw();
	},
	indexes() {
		result = null;
		// The way to look at them all: the sky (controllers/indexes.js).
		keep("sy-index-view", "orbits");
		go("index");
	},
	cards: () => go("cards"),
};

function afterDelete() {
	tidy();
	if (!round) return newRound().then(draw);
	picking = false;
	if (parseHash().path === "orbit") draw();
}

stage.body.addEventListener("click", (e) => {
	const shape = e.target.closest(".so-shape");
	if (shape) return putOn(shape);
	const act = e.target.closest("[data-act]")?.dataset.act;
	if (act && (!busy || act === "open")) actions[act]?.();
});
stage.body.addEventListener("input", (e) => {
	const { group } = e.target.dataset;
	if (!group || !round) return;
	round = nameGroup(round, group, e.target.value.trim());
	keep(ROUND_KEY, round);
});
// Another device's Indexes came in: some cards may have a home already.
window.addEventListener("sy-indexes-changed", () => {
	if (parseHash().path !== "orbit" || busy || !round || stage.body.contains(document.activeElement?.closest("input"))) return;
	tidy();
	draw();
});
