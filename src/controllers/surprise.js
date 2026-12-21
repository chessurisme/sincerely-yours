// Surprise Me: a series of surprises, one at a time, with a way back.
//
// Most are a card of yours and a line on why it was picked. Between them
// come other things (models/door.js): something about how your cards feel,
// something noticed in what you've saved, or a question to sit with. "Next"
// brings a new one; the arrow goes back through the ones already seen, and
// the left and right keys do the same. Opening a card from here and coming
// back returns to the series where it was left.
//
// Everything is worked out on this device. Only for a link card (what it
// shows came from a public page) is the server's AI asked to say the reason
// in one warmer line (api/surprise.js), and that call shows in "Sent to AI".
// A card you wrote yourself, and everything about your feelings, never
// leaves the device.
//
// The wait is part of it: the star turns for a moment before a new surprise
// lands, long enough to wonder what's coming, never so long it drags. Going
// back to one already seen has no wait.
import { childrenOf } from "../models/child-cards.js";
import { shownCards, withoutPrivate } from "../models/private-cards.js";
import { whyOf } from "../models/save-why.js";
import { moodOf, MOODS } from "../config/emotions.js";
import { QUESTIONS } from "../config/questions.js";
import { logAiCall } from "../models/ai-history.js";
import { SURPRISE_MIN_CARDS } from "../models/door.js";
import { factSurprise, feelingSurprise, nextSurpriseKind, pickSurprise, reflectionSurprise } from "../models/surprise.js";
import { cardEmotions } from "../models/feelings.js";
import { state } from "../models/state.js";
import { tileEl } from "../views/cards/card.js";
import { toast } from "../views/components/sheet.js";
import { editorTitle } from "../views/composer/elements.js";
import { $ } from "../views/dom.js";
import { dayKey } from "../utils/dates.js";
import { reduceMotion } from "../utils/motion.js";
import { go, parseHash } from "./router.js";
import { searchHistory, showSearch } from "./search.js";

const box = $("#surprise");
const cardBox = $("#surprise-card");
const whyEl = $("#surprise-why");
const countEl = $("#surprise-count");
const skeleton = $("#surprise-skeleton");
const backBtn = $("#surprise-back");
const openBtn = $("#surprise-open");
const nextBtn = $("#surprise-again");

const WAIT_MS = 1100; // the least the star turns
const AI_WAIT_MS = 3500; // the most the AI's line is waited for

// The mood meter's colors, for a feeling's card (config/emotions.js: MOODS).
const MOOD_TINT = { yellow: "#e0a800", green: "#4f9d69", blue: "#3f78c8", red: "#d0553f" };

// Today's series: every surprise shown today, in order, and which one is on show.
// Each is { kind, kicker?, title?, text, note?, by?, action? }.
let series = [];
let at = -1;
let seriesDay = "";
// The cards and questions shown this visit, so each new one is new.
const seenCards = new Set();
const asked = new Set();
let run = 0;
// Left open to read a card: coming home again shows the series where it was.
let resume = false;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Eight new surprises a day, no more: a few are a treat, and an endless "Next"
// is only a feed. Today's are kept on this device, so once the eight are out
// they can still be opened and looked through again until tomorrow.
const DAILY = 8;
const TODAY_KEY = "sy-surprise-today";

const full = () => series.length >= DAILY;

// The day each card was last shown here, so the ones that come round after a
// week, a month and a year (models/surprise.js: dueCards) come once each time.
// Kept on this device only; up to three of a day's eight are such cards, and
// the rest stay chance.
const SHOWN_KEY = "sy-surprise-shown";
const ROUNDS_A_DAY = 3;

function readShown() {
	try {
		const kept = JSON.parse(localStorage.getItem(SHOWN_KEY) || "{}");
		return kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
	} catch (_) {
		return {};
	}
}

function keepShown(id) {
	try {
		// Cards that are gone are let go of here, so it never outgrows the library.
		const alive = new Set(state.notes.map((n) => n.id));
		const kept = Object.fromEntries(Object.entries(readShown()).filter(([k]) => alive.has(k)));
		kept[id] = dayKey(new Date());
		localStorage.setItem(SHOWN_KEY, JSON.stringify(kept));
	} catch (_) {
		/* fine: the card may then come round again sooner */
	}
}

/** After today's eight, a ninth slide says thanks and that they stay till tomorrow. */
function thanks() {
	const name = (state.name || "").trim().split(/\s+/)[0];
	return {
		kind: "thanks",
		kicker: "That's today's eight",
		title: name ? `Thanks, ${name}!` : "Thanks!",
		text: "Today's gifts stay here. Open Surprise Me again any time today to look back through them, and new ones come tomorrow.",
		action: { label: "See them again", again: true },
	};
}

/** The slide at `at`: one of today's, or the thanks just after the eighth. */
const shown = () => (at === series.length && full() ? thanks() : series[at]);

/** New colors and a new shape for the waiting card each time. */
function shuffleSkeleton() {
	const h = Math.floor(Math.random() * 360);
	skeleton.style.setProperty("--h1", String(h));
	skeleton.style.setProperty("--h2", String((h + 70 + Math.random() * 60) % 360));
	skeleton.style.setProperty("--h3", String((h + 190 + Math.random() * 60) % 360));
	skeleton.style.setProperty("--skel-ratio", ["4 / 5", "1 / 1", "3 / 4", "5 / 4"][Math.floor(Math.random() * 4)]);
}

/** Today's series as kept, or [] on a new day. A card keeps only its id. */
function loadToday() {
	try {
		const kept = JSON.parse(localStorage.getItem(TODAY_KEY) || "null");
		return kept && kept.day === dayKey(new Date()) && Array.isArray(kept.series) ? kept.series.slice(0, DAILY) : [];
	} catch (_) {
		return [];
	}
}

function keepToday() {
	try {
		const kept = series.map((s) => (s.note ? { ...s, note: { id: s.note.id } } : s));
		localStorage.setItem(TODAY_KEY, JSON.stringify({ day: seriesDay, series: kept }));
	} catch (_) {
		/* fine: today's series then lasts for this visit */
	}
}

/** Picks up today's series (kept, or this visit's), or starts afresh on a new day. */
function catchUp() {
	const today = dayKey(new Date());
	if (seriesDay === today && series.length) return;
	const kept = loadToday();
	if (seriesDay !== today || kept.length) {
		series = kept;
		at = series.length - 1;
		seenCards.clear();
		asked.clear();
		for (const s of series) {
			if (s.note) seenCards.add(s.note.id);
			if (s.kind === "reflection") asked.add(s.title);
		}
	}
	seriesDay = today;
}

/** The AI's line for a link card, or "" when it can't be asked in time. */
async function warmLine(note, reason) {
	const a = note.article;
	// Never a card locked from the AI (its metadata's AI button).
	if (!a || !a.summary || note.aiLocked || !navigator.onLine) return { why: "", provider: "" };
	const sent = { type: a.type || "", title: note.title || a.title || "", summary: a.summary, tags: (note.tags || []).slice(0, 8), reason };
	const stop = new AbortController();
	const timer = setTimeout(() => stop.abort(), AI_WAIT_MS);
	let res = null;
	let data = {};
	try {
		res = await fetch("/api/surprise", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sent), signal: stop.signal });
		data = await res.json().catch(() => ({}));
	} catch (_) {
		res = null;
	} finally {
		clearTimeout(timer);
	}
	const why = res && res.ok && typeof data.why === "string" ? data.why.trim() : "";
	const result = !res ? "offline" : res.ok && why ? "ok" : res.status === 429 || res.status === 503 ? "busy" : "failed";
	// A server with no AI set up (503) wasn't sent anything worth keeping.
	if (res && res.status !== 503) logAiCall({ what: "surprise", card: sent.title, provider: data.provider || "", sent: { type: sent.type, title: sent.title, details: `Why it was picked: ${reason}`, text: sent.summary }, got: why ? { title: "", summary: why, plot: "", tags: [], vibe: [], emotions: [] } : null, result });
	return { why, provider: why ? data.provider || "" : "" };
}

/** A new surprise for the end of the series (null with nothing saved). */
async function make() {
	const kind = nextSurpriseKind(series.map((s) => s.kind));
	const other =
		kind === "feeling"
			? feelingSurprise(shownCards(state.notes), { emotionsOf: cardEmotions, colorOf: moodOf, colors: MOODS })
			: kind === "fact"
				? factSurprise(shownCards(state.notes))
				: kind === "reflection"
					? reflectionSurprise(QUESTIONS, { asked })
					: null;
	if (other) {
		if (other.kind === "reflection") asked.add(other.title);
		return other;
	}
	// A card (also when there was nothing else to say).
	// Private cards are never a surprise (models/private-cards.js).
	const picked = pickSurprise(shownCards(state.notes), {
		seen: seenCards,
		emotionsOf: cardEmotions,
		round: series.filter((s) => s.round).length < ROUNDS_A_DAY,
		shownAt: readShown(),
		whyOf: (n) => whyOf(childrenOf(withoutPrivate(state.notes), n.id)),
	});
	if (!picked) return reflectionSurprise(QUESTIONS, { asked });
	seenCards.add(picked.note.id);
	keepShown(picked.note.id);
	if (seenCards.size >= state.notes.length) seenCards.clear(); // every card shown once: start over
	// The person's own reason is said as they wrote it, and never goes to the AI.
	const line = picked.own ? { why: "", provider: "" } : await warmLine(picked.note, picked.why);
	return { kind: "card", ...(picked.kind === "round" ? { round: true } : {}), note: picked.note, text: line.why || picked.why, by: line.why ? line.provider || "the AI" : "", action: { label: "Open", open: picked.note.id } };
}

/** A feeling, a fact or a question, as a card of its own. */
function noteCard(s) {
	const el = document.createElement("div");
	el.className = `surprise__note surprise__note--${s.kind}`;
	// A feeling's card takes its color from the mood meter.
	const feeling = s.kind === "feeling" && s.action && /^mood:/.test(s.action.search || "") ? s.action.search.slice(5).replace(/-/g, " ") : "";
	const tint = feeling && MOOD_TINT[moodOf(feeling)];
	if (tint) el.style.setProperty("--feel", tint);
	if (s.kind === "thanks") el.insertAdjacentHTML("beforeend", '<svg class="icon icon--24 surprise__note-gift" aria-hidden="true"><use href="#i-gift" /></svg>');
	const kicker = Object.assign(document.createElement("p"), { className: "surprise__note-kicker", textContent: s.kicker || "" });
	const title = Object.assign(document.createElement("h2"), { className: "surprise__note-title", textContent: s.title || "" });
	el.append(kicker, title);
	return el;
}

/** Shows the surprise at `at`, with a fade when revisiting one. */
function draw(how) {
	const s = shown();
	if (!s) return;
	// A card deleted since it was shown: say so in its place.
	const note = s.kind === "card" ? state.notes.find((n) => n.id === s.note.id) : null;
	if (s.kind === "card" && note) {
		const tile = tileEl(note);
		tile.dataset.shown = "1";
		cardBox.replaceChildren(tile);
	} else if (s.kind === "card") cardBox.replaceChildren(noteCard({ kind: "fact", kicker: "Gone", title: "This card was deleted" }));
	else cardBox.replaceChildren(noteCard(s));
	cardBox.classList.toggle("surprise__card--tap", s.kind === "card" && !!note);
	whyEl.textContent = s.text;
	if (s.by) whyEl.append(Object.assign(document.createElement("span"), { className: "surprise__why-by", textContent: `Written by ${s.by}` }));
	// "3 of 8": where this one is among today's eight (none on the thanks).
	countEl.textContent = s.kind === "thanks" ? "" : `${at + 1} of ${DAILY}`;
	// The thanks is the end: nothing new comes after it till tomorrow.
	nextBtn.hidden = s.kind === "thanks";
	backBtn.hidden = at === 0;
	// A card that fits is shown whole; a long one fades out at its foot.
	requestAnimationFrame(() => cardBox.classList.toggle("surprise__card--whole", cardBox.scrollHeight <= cardBox.clientHeight + 1));
	const action = s.kind === "card" && !note ? null : s.action;
	openBtn.hidden = !action;
	if (action) openBtn.textContent = action.label;
	// Restart the arrival for this one.
	box.classList.remove("surprise--found", "surprise--back", "surprise--forth");
	void box.offsetWidth;
	box.classList.add("surprise--found");
	if (how !== "new") box.classList.add(how === "back" ? "surprise--back" : "surprise--forth");
	(action ? openBtn : nextBtn).focus({ preventScroll: true });
}

/** A new surprise at the end of the series: the star turns, then it lands. */
async function more(btn) {
	const mine = ++run;
	box.classList.remove("surprise--found", "surprise--back", "surprise--forth", "is-closing");
	box.hidden = false;
	shuffleSkeleton();
	if (btn) btn.setAttribute("aria-busy", "true");
	// The wait and the making run together; it lands when both are done.
	const [next] = await Promise.all([make(), wait(reduceMotion.matches ? 0 : WAIT_MS)]);
	if (btn) btn.removeAttribute("aria-busy");
	if (mine !== run) return; // closed, or asked again, meanwhile
	if (!next) {
		close();
		toast("Save a card first, and there will be something to find");
		return;
	}
	series.push(next);
	at = series.length - 1;
	keepToday();
	draw("new");
}

/** Goes to the one before, or the one after (a new one past the end). */
function step(by) {
	if (box.hidden || !box.classList.contains("surprise--found")) return;
	if (by < 0) {
		if (at <= 0) return;
		at--;
		draw("back");
	} else if (at < series.length - 1 || (at === series.length - 1 && full())) {
		// The next one already seen, or the thanks after the eighth.
		at++;
		draw("forth");
	} else if (!full()) more(null);
}

/** Closes the overlay. The series is kept for this visit: Surprise Me opens it where it was. */
function close() {
	if (box.hidden) return;
	run++;
	box.classList.add("is-closing");
	setTimeout(
		() => {
			box.hidden = true;
			box.classList.remove("is-closing", "surprise--found", "surprise--back", "surprise--forth");
			cardBox.replaceChildren();
		},
		reduceMotion.matches ? 0 : 300,
	);
}

/** What the surprise on show offers: open its card, show some cards, or write about a question. */
function act() {
	const s = shown();
	const action = s && s.action;
	if (!action) return;
	if (action.again) {
		// From the thanks back to the first of today's.
		at = 0;
		draw("back");
	} else if (action.open) {
		// Coming back from the card returns here.
		resume = true;
		close();
		go(`note/${action.open}`);
	} else if (action.search) {
		close();
		showSearch(action.search);
		searchHistory(state.query);
	} else if (action.write) {
		close();
		document.getElementById("editor-open").click();
		// A draft with a title of its own keeps it: the question is only said.
		if (editorTitle.value.trim()) {
			toast(`Your draft is open. The question was: ${action.write}`, 6000);
			return;
		}
		editorTitle.value = action.write;
		editorTitle.dispatchEvent(new Event("input", { bubbles: true }));
	}
}

/**
 * Surprise Me. The first time this visit, a new surprise; after that, the
 * series opens where it was left, and "Next" brings more. `btn`: the button
 * pressed, which breathes while it waits.
 */
export function surprise(btn) {
	if (state.notes.length < SURPRISE_MIN_CARDS) {
		btn?.removeAttribute("aria-busy");
		return;
	}
	init();
	if (btn && !box.hidden && !box.classList.contains("is-closing")) {
		btn.removeAttribute("aria-busy");
		return;
	}
	catchUp();
	// A new one each press, until today's eight are out. After that the press
	// opens the thanks, with a way back through them.
	if (btn && series.length && !full()) return more(btn);
	if (btn && full()) at = series.length;
	if (series.length && at >= 0) {
		if (btn) btn.removeAttribute("aria-busy");
		box.classList.remove("is-closing");
		box.hidden = false;
		draw("forth");
		return;
	}
	more(btn);
}

// Wired the first time it's used: this file comes down then, not with the app.
let wired = false;
function init() {
	if (wired) return;
	wired = true;
	box.addEventListener("click", (e) => {
		if (e.target.closest("[data-surprise-close]")) close();
	});
	openBtn.addEventListener("click", act);
	backBtn.addEventListener("click", () => step(-1));
	nextBtn.addEventListener("click", () => step(1));
	// A tap on a card opens it too (in capture: before the card's own taps).
	cardBox.addEventListener(
		"click",
		(e) => {
			if (!cardBox.classList.contains("surprise__card--tap")) return;
			e.preventDefault();
			e.stopPropagation();
			act();
		},
		true,
	);
	document.addEventListener("keydown", (e) => {
		if (box.hidden) return;
		if (e.key === "Escape") close();
		else if (e.key === "ArrowLeft") step(-1);
		else if (e.key === "ArrowRight") step(1);
	});
	// Back from a card opened here: the series again, where it was.
	window.addEventListener("hashchange", () => {
		const { path } = parseHash();
		if (!resume || path.startsWith("note/")) return;
		resume = false;
		if (path === "home" && series.length) surprise(null);
	});
}
