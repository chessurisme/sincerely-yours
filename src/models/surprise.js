// Surprise Me: the card it picks, with why, and the surprises that aren't
// cards (something about feelings, something noticed, a question). No DOM,
// so it can be tested on its own. Loaded with controllers/surprise.js, the
// first time Surprise Me is pressed.
import { dayKey } from "../utils/dates.js";

// ── Surprise Me ────────────────────────────────────────────────────────────

const DAY = 24 * 60 * 60 * 1000;

/** "3 days ago", "5 weeks ago", "2 years ago". */
export function agoLabel(iso, now = new Date()) {
	const days = Math.max(0, Math.floor((now - new Date(iso)) / DAY));
	if (days < 1) return "today";
	if (days < 2) return "yesterday";
	if (days < 14) return `${days} days ago`;
	if (days < 60) return `${Math.round(days / 7)} weeks ago`;
	if (days < 365) return `${Math.round(days / 30.4)} months ago`;
	const years = Math.floor(days / 365);
	return years === 1 ? "a year ago" : `${years} years ago`;
}

const titleOf = (n) => (n.title || (n.article && n.article.title) || "").trim();

// Seeing something again after a while, then after a longer while, is what
// makes it stay. So a saved card comes round a week, a month and a year on.
const ROUNDS = [
	{ days: 7, ago: "a week ago" },
	{ days: 30, ago: "a month ago" },
	{ days: 365, ago: "a year ago" },
];

/**
 * The cards due to come round: past one of the ROUNDS since they were saved,
 * and not shown since. The one that reached its round most lately is first,
 * so a big library's old cards don't stand in front of this week's.
 * @param {object[]} notes
 * @param {{ now?: Date, shownAt?: Record<string, string> }} [o] `shownAt`: when Surprise Me last showed each card (its day, "2026-12-21").
 * @returns {{ note: object, ago: string }[]}
 */
export function dueCards(notes, { now = new Date(), shownAt = {} } = {}) {
	const due = [];
	for (const note of notes) {
		const age = (now - new Date(note.createdAt)) / DAY;
		const round = ROUNDS.findLast((r) => age >= r.days);
		if (!round) continue;
		const came = new Date(new Date(note.createdAt).getTime() + round.days * DAY);
		if (shownAt[note.id] && shownAt[note.id] >= dayKey(came)) continue;
		// Long past its round it is no longer "a week ago": say how long it has been.
		due.push({ note, late: age - round.days, ago: age - round.days < round.days / 7 ? round.ago : agoLabel(note.createdAt, now) });
	}
	return due.sort((a, b) => a.late - b.late).map(({ note, ago }) => ({ note, ago }));
}

/**
 * A card to show, and why: { note, kind, why }, or null with no cards.
 * The ways to pick are tried in a shuffled order (the likelier ones more
 * often first); the first that finds a card not shown this visit wins.
 * @param {object[]} notes
 * With `round`, a card due to come round (dueCards) goes before all of them.
 * @param {{ now?: Date, seen?: Set<string>, rand?: () => number, emotionsOf?: (n: object) => string[], round?: boolean, shownAt?: Record<string, string>, whyOf?: (n: object) => string }} [o]
 *   `whyOf`: the person's own reason for saving a card (models/save-why.js), or "".
 */
export function pickSurprise(notes, { now = new Date(), seen = new Set(), rand = Math.random, emotionsOf = () => [], round = false, shownAt = {}, whyOf = () => "" } = {}) {
	const pool = notes.filter((n) => !seen.has(n.id));
	const from = pool.length ? pool : notes;
	if (!from.length) return null;
	if (round) {
		const [next] = dueCards(pool, { now, shownAt });
		if (next) {
			const mine = whyOf(next.note);
			return { note: next.note, kind: "round", why: `You ${next.note.article ? "saved" : "wrote"} this ${next.ago}. ${mine ? `Your reason: “${mine.length > 160 ? `${mine.slice(0, 159)}…` : mine}”` : "Does it still matter to you?"}`, own: !!mine };
		}
	}
	const any = (list) => list[Math.floor(rand() * list.length)];
	const age = (n) => (now - new Date(n.createdAt)) / DAY;
	const today = dayKey(now);
	const recent = notes.filter((n) => age(n) <= 14);

	const ways = {
		// Written or saved on today's date, in another year.
		day() {
			const list = from.filter((n) => typeof n.dayKey === "string" && n.dayKey.slice(5) === today.slice(5) && n.dayKey.slice(0, 4) < today.slice(0, 4));
			if (!list.length) return null;
			const note = any(list);
			const years = Number(today.slice(0, 4)) - Number(note.dayKey.slice(0, 4));
			return { note, kind: "day", why: `On this day, ${years === 1 ? "a year" : `${years} years`} ago. ${note.article ? "You saved this." : "You wrote this."}` };
		},
		// A link saved long ago and never marked done.
		waiting() {
			const list = from.filter((n) => n.article && !n.doneAt && age(n) > 60);
			if (!list.length) return null;
			const note = any(list);
			return { note, kind: "waiting", why: `Saved ${agoLabel(note.createdAt, now)}, and still waiting for you.` };
		},
		// Something of the person's own from a while back.
		written() {
			const list = from.filter((n) => !n.article && age(n) > 30);
			if (!list.length) return null;
			const note = any(list);
			return { note, kind: "written", why: `You wrote this ${agoLabel(note.createdAt, now)}. It may read differently now.` };
		},
		// An older card that shares a tag with something from the last two weeks.
		tag() {
			const tags = new Map();
			for (const n of recent) for (const t of n.tags || []) tags.set(t, n);
			const list = from.filter((n) => age(n) > 14 && (n.tags || []).some((t) => tags.has(t)));
			if (!list.length) return null;
			const note = any(list);
			const tag = note.tags.find((t) => tags.has(t));
			const near = titleOf(tags.get(tag));
			return { note, kind: "tag", tag, why: near ? `It shares #${tag} with “${near.slice(0, 48)}”, which you saved lately.` : `It shares #${tag} with what you saved lately.` };
		},
		// An older card that feels like the last two weeks.
		mood() {
			const count = new Map();
			for (const n of recent) for (const e of emotionsOf(n)) count.set(e, (count.get(e) || 0) + 1);
			const top = [...count.keys()].sort((a, b) => count.get(b) - count.get(a))[0];
			if (!top) return null;
			const list = from.filter((n) => age(n) > 14 && emotionsOf(n).includes(top));
			if (!list.length) return null;
			return { note: any(list), kind: "mood", mood: top, why: `Your last two weeks have felt ${top}. So does this.` };
		},
		// Anything at all.
		any() {
			const note = any(from);
			const when = new Date(note.createdAt).toLocaleDateString(undefined, { month: "long", year: "numeric" });
			return { note, kind: "any", why: `From ${when}. No reason but chance.` };
		},
	};
	// Likelier ways appear more than once in the hat.
	const hat = ["day", "day", "waiting", "waiting", "written", "written", "tag", "tag", "mood", "any"];
	const order = [];
	while (hat.length) {
		const k = hat.splice(Math.floor(rand() * hat.length), 1)[0];
		if (!order.includes(k)) order.push(k);
	}
	for (const k of order) {
		const got = ways[k]();
		if (got) return got;
	}
	return ways.any();
}

// ── Surprise Me, beyond cards ──────────────────────────────────────────────
//
// A surprise isn't always a card. It can be something about how the cards
// feel (a fact, or a little about one feeling), something noticed in what's
// saved, or a question to sit with. Each is { kind, kicker, title, text,
// action? }: `action` is { label, search } (show those cards) or
// { label, write } (open the Notepad with that question).
//
// Everything said here is counted from the cards, or read from the mood
// meter's own list of feelings: nothing is made up, and nothing leaves the device.

const WEEKDAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const most = (count) => [...count.keys()].sort((a, b) => count.get(b) - count.get(a))[0];
const dashes = (s) => s.replace(/\s+/g, "-");
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Tries each way in a shuffled order; the first with something to say wins. */
function firstOf(ways, rand) {
	const order = ways.slice();
	while (order.length) {
		const got = order.splice(Math.floor(rand() * order.length), 1)[0]();
		if (got) return got;
	}
	return null;
}

/**
 * Something about feelings: how the last month felt, how pleasant the cards
 * are as a whole, or a little about one feeling that's among them.
 * @param {object[]} notes
 * @param {{ now?: Date, rand?: () => number, emotionsOf?: (n: object) => string[], colorOf?: (e: string) => string, colors?: Record<string, { label: string, words: string[] }> }} [o]
 *   `colorOf`: a feeling's color on the mood meter; `colors`: the meter itself (config/emotions.js: moodOf, MOODS).
 */
export function feelingSurprise(notes, { now = new Date(), rand = Math.random, emotionsOf = () => [], colorOf = () => "", colors = {} } = {}) {
	const felt = notes.map((n) => ({ n, e: emotionsOf(n) })).filter((x) => x.e.length);
	if (felt.length < 3) return null;
	const says = (color) => (colors[color] ? colors[color].label.toLowerCase() : "");
	return firstOf(
		[
			// The feeling the last thirty days had most.
			() => {
				const count = new Map();
				const recent = felt.filter((x) => (now - new Date(x.n.createdAt)) / DAY <= 30);
				for (const x of recent) for (const e of x.e) count.set(e, (count.get(e) || 0) + 1);
				const e = most(count);
				if (!e || count.get(e) < 2) return null;
				const color = colorOf(e);
				return { kind: "feeling", kicker: "How it has felt", title: `Lately: ${e}`, text: `${count.get(e)} of the ${recent.length} cards you saved in the last thirty days feel ${e}${says(color) ? `. On the mood meter that is ${says(color)}` : ""}.`, action: { label: "See those cards", search: `mood:${dashes(e)}` } };
			},
			// How much of everything is pleasant.
			() => {
				const pleasant = felt.filter((x) => ["yellow", "green"].includes(colorOf(x.e[0]))).length;
				if (!pleasant || pleasant === felt.length) return null;
				const share = Math.round((pleasant / felt.length) * 100);
				return { kind: "feeling", kicker: "The whole shelf", title: `${share}% pleasant`, text: `Of the ${felt.length} cards with a feeling, ${pleasant} lean pleasant and ${felt.length - pleasant} don't. Both kinds are worth keeping.`, action: share >= 50 ? { label: "See the other side", search: "mood:unpleasant" } : { label: "See the pleasant ones", search: "mood:pleasant" } };
			},
			// A little about one feeling among the cards.
			() => {
				const count = new Map();
				for (const x of felt) for (const e of x.e) count.set(e, (count.get(e) || 0) + 1);
				const all = [...count.keys()];
				const e = all[Math.floor(rand() * all.length)];
				const color = colorOf(e);
				if (!colors[color]) return null;
				const near = colors[color].words.map((w) => w.toLowerCase()).filter((w) => w !== e);
				const three = [];
				while (near.length && three.length < 3) three.push(near.splice(Math.floor(rand() * near.length), 1)[0]);
				const n = count.get(e);
				return { kind: "feeling", kicker: "A feeling, up close", title: capital(e), text: `Every feeling has two parts: how much energy it carries, and how pleasant it is. ${capital(e)} is ${says(color)}, so it sits in the ${color} corner of the mood meter${three.length ? `, near ${three.join(", ")}` : ""}. ${n === 1 ? "One of your cards feels" : `${n} of your cards feel`} this way.`, action: { label: n === 1 ? "See that card" : "See those cards", search: `mood:${dashes(e)}` } };
			},
		],
		rand,
	);
}

/**
 * Something noticed in what's saved: the day of the week most cards come
 * on, the tag used most, links still waiting, where links come from, the
 * very first card.
 * @param {object[]} notes
 * @param {{ now?: Date, rand?: () => number }} [o]
 */
export function factSurprise(notes, { now = new Date(), rand = Math.random } = {}) {
	if (notes.length < 5) return null;
	return firstOf(
		[
			() => {
				const count = new Map();
				for (const n of notes) {
					const d = new Date(n.createdAt).getDay();
					count.set(d, (count.get(d) || 0) + 1);
				}
				const d = most(count);
				if (count.get(d) < 3) return null;
				return { kind: "fact", kicker: "Noticed", title: `You save most on ${WEEKDAYS[d]}`, text: `${count.get(d)} of your ${notes.length} cards were saved on a ${WEEKDAYS[d].slice(0, -1)}, more than on any other day of the week.` };
			},
			() => {
				const count = new Map();
				for (const n of notes) for (const t of n.tags || []) count.set(t, (count.get(t) || 0) + 1);
				const t = most(count);
				if (!t || count.get(t) < 3) return null;
				return { kind: "fact", kicker: "Noticed", title: `#${t}, again and again`, text: `It is your most used tag: ${count.get(t)} cards carry it.`, action: { label: "See those cards", search: `#${dashes(t)}` } };
			},
			() => {
				const links = notes.filter((n) => n.article);
				const waiting = links.filter((n) => !n.doneAt);
				if (links.length < 4 || !waiting.length) return null;
				return { kind: "fact", kicker: "Noticed", title: `${waiting.length} still waiting`, text: `You've saved ${links.length} links and marked ${links.length - waiting.length} of them done. The other ${waiting.length} are there when you want them.`, action: { label: "See what's waiting", search: "is:unread" } };
			},
			() => {
				const count = new Map();
				for (const n of notes) if (n.article && n.article.source) count.set(n.article.source, (count.get(n.article.source) || 0) + 1);
				const s = most(count);
				if (!s || count.get(s) < 3) return null;
				return { kind: "fact", kicker: "Noticed", title: `You keep going back to ${s}`, text: `${count.get(s)} of your links come from there, more than from anywhere else.`, action: { label: "See those cards", search: `from:${s.toLowerCase().split(/\s+/)[0]}` } };
			},
			() => {
				const first = notes.reduce((a, b) => (a.createdAt < b.createdAt ? a : b));
				const when = new Date(first.createdAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
				return { kind: "fact", kicker: "Where it began", title: `Your first card: ${agoLabel(first.createdAt, now)}`, text: `It was saved on ${when}. There have been ${notes.length - 1} since.`, action: { label: "Open it", open: first.id } };
			},
		],
		rand,
	);
}

/** A question to sit with, from `questions`; "Write about it" opens the Notepad with it. */
export function reflectionSurprise(questions, { rand = Math.random, asked = new Set() } = {}) {
	const pool = questions.filter((q) => !asked.has(q));
	const from = pool.length ? pool : questions;
	if (!from.length) return null;
	const q = from[Math.floor(rand() * from.length)];
	return { kind: "reflection", kicker: "A question for you", title: q, text: "No right answer. A line or two is enough.", action: { label: "Write about it", write: q } };
}

/**
 * What kind of surprise comes next in a series: cards most of the time,
 * with a feeling, a question or a fact between them, and never two of those
 * running.
 * @param {string[]} before The kinds shown so far, oldest first.
 */
export function nextSurpriseKind(before, rand = Math.random) {
	const last = before[before.length - 1];
	// After anything that isn't a card, a card.
	if (last && last !== "card") return "card";
	// The first is a card more often than not; after a card, something else two times in three.
	if (rand() < (last ? 0.34 : 0.6)) return "card";
	// Not the kind that came just before that card.
	const others = ["feeling", "reflection", "fact"].filter((k) => k !== before[before.length - 2]);
	return others[Math.floor(rand() * others.length)];
}
