// Same Space's side of the page: the two workers (the AI, and the math), the
// models' download, and placing cards. controllers/space-indexer.js decides
// which cards to place and when; this does it.
//
// Each worker starts on its first job and closes itself after a while with
// nothing to do (SPACE_IDLE_CLOSE_MS, so the AI isn't kept in memory; the small
// math worker stays for SPACE_MATH_CLOSE_MS).
import { noted, report } from "../../models/problems.js";
import { SPACE_IDLE_CLOSE_MS, SPACE_IMAGE_MB, SPACE_IMAGE_MODEL, SPACE_MATH_CLOSE_MS, SPACE_MODEL_CACHE, SPACE_TEXT_MB, SPACE_TEXT_MODEL, SPACE_VERSION } from "../../config/constants.js";
import * as attFiles from "../attachments.js";
import { db } from "../../models/db.js";
import { shortId } from "../../models/note-links.js";
import { isPictureCard, lookText, paletteColors, pictureHash, pictureSources, spaceHash, spaceText } from "../../models/space.js";
import { holdersOf, offerEntry, setLists, weakest } from "../../models/space-cache.js";
import { factsFor } from "./facts.js";

// ---- Workers ---------------------------------------------------------------------

function client(make, { onEvent, closeAfter = SPACE_IDLE_CLOSE_MS } = {}) {
	let w = null;
	let starts = 0;
	let seq = 0;
	let idle = 0;
	const pending = new Map();
	const stop = (why = "stopped") => {
		clearTimeout(idle);
		if (w) w.terminate();
		w = null;
		for (const p of pending.values()) p.reject(new Error(why));
		pending.clear();
	};
	const start = () => {
		w = make();
		starts++;
		w.onmessage = (e) => {
			const m = e.data || {};
			if (!m.id) return onEvent && onEvent(m);
			const p = pending.get(m.id);
			if (!p) return;
			pending.delete(m.id);
			if (m.ok) p.resolve(m.result);
			else p.reject(new Error(m.error));
			if (!pending.size) idle = setTimeout(() => stop("idle"), closeAfter);
		};
		w.onerror = (e) => {
			e.preventDefault?.();
			stop("The worker stopped");
		};
	};
	return {
		call(op, args = {}, transfer = []) {
			clearTimeout(idle);
			if (!w) start();
			const id = ++seq;
			return new Promise((resolve, reject) => {
				pending.set(id, { resolve, reject });
				w.postMessage({ id, op, ...args }, transfer);
			});
		},
		stop,
		running: () => !!w,
		/** How many times it has started: a new worker knows nothing the last one was told. */
		starts: () => starts,
	};
}

const ai = client(
	() => new Worker(new URL("./ai-worker.js", import.meta.url), { type: "module", name: "space-ai" }),
	{ onEvent: (m) => m.op === "progress" && onProgress(m) },
);
const math = client(() => new Worker(new URL("./math-worker.js", import.meta.url), { type: "module", name: "space-math" }), { closeAfter: SPACE_MATH_CLOSE_MS });

// ---- The models ------------------------------------------------------------------
//
// models: { text, picture } — whether each is on this device. While a download
// runs, `download` is { picture, files: Map(file -> { loaded, total }), startedAt }.
// Every change is told as a "sy-space-model" event.

export const models = { text: false, picture: false, checked: false, download: null, error: "" };

function tell() {
	window.dispatchEvent(new Event("sy-space-model"));
}

/** Whether each model is in Cache Storage, read without starting the AI. */
export async function checkModels() {
	try {
		if (!("caches" in self) || !(await caches.has(SPACE_MODEL_CACHE))) {
			Object.assign(models, { text: false, picture: false });
		} else {
			const keys = await (await caches.open(SPACE_MODEL_CACHE)).keys();
			const has = (m) => keys.some((r) => r.url.includes(`/${m}/`) && /\.onnx(?:$|\?)/.test(r.url));
			Object.assign(models, { text: has(SPACE_TEXT_MODEL), picture: has(SPACE_IMAGE_MODEL) });
		}
	} catch (e) {
		report("The Same Space files could not be checked", e, { level: "warn", part: "Same Space" });
		Object.assign(models, { text: false, picture: false });
	}
	models.checked = true;
	tell();
	return models;
}

function onProgress({ file, loaded, total }) {
	const d = models.download;
	if (!d) return;
	d.files.set(file, { loaded, total: Math.max(total, loaded) });
	tell();
}

/** MB the download will be, about (before the real sizes are known). */
export function expectedMB(picture) {
	return SPACE_TEXT_MB + 14 + (picture ? SPACE_IMAGE_MB : 0); // 14: the AI engine
}

/** { loaded, total } bytes of the download running now. */
export function downloadProgress() {
	const d = models.download;
	if (!d) return null;
	let loaded = 0;
	let total = 0;
	for (const f of d.files.values()) {
		loaded += f.loaded;
		total += f.total;
	}
	// Files not started yet aren't known: until they are, the guess stands.
	total = Math.max(total, expectedMB(d.picture) * 1e6 * (d.files.size ? 0.98 : 1));
	return { loaded, total: Math.max(total, loaded), startedAt: d.startedAt };
}

/**
 * Downloads the text model, then (with `picture`) the picture model. The
 * text model works on its own: if only the picture model fails, Same Space
 * still runs. Resolves true when everything asked for is here.
 */
export async function downloadModels({ picture = false } = {}) {
	if (models.download) return false;
	models.download = { picture: picture && !models.picture, files: new Map(), startedAt: Date.now() };
	models.error = "";
	tell();
	try {
		if (!models.text) {
			await ai.call("download", { picture: false });
			models.text = true;
			await db.setSetting("spaceModelAt", new Date().toISOString());
			tell();
		}
		if (picture && !models.picture) {
			await ai.call("download", { picture: true });
			models.picture = true;
		}
		return true;
	} catch (e) {
		// Cancel stops the worker on purpose: not an error. Files that finished are kept.
		if (!/stopped|idle/.test(e.message)) {
			report("The Same Space download stopped", e, { level: "warn", part: "Same Space" });
			models.error = !navigator.onLine ? "Waiting for a connection…" : models.text ? "The picture model didn't download. Same Space works without it; try again for pictures." : "The download stopped. Try again.";
		}
		return false;
	} finally {
		models.download = null;
		tell();
	}
}

export function cancelDownload() {
	if (!models.download) return;
	ai.stop("stopped");
}

/** Deletes the models and the AI engine from this device. */
export async function deleteModels() {
	ai.stop("stopped");
	math.stop("stopped");
	try {
		await caches.delete(SPACE_MODEL_CACHE);
		await caches.delete("sy-space-code");
	} catch (_) {
		/* nothing kept */
	}
	Object.assign(models, { text: false, picture: false, error: "" });
	tell();
}

/** How much the models take on this device, in bytes (from Cache Storage); Whisper's with its own cache's name. */
export async function modelBytes(name = SPACE_MODEL_CACHE) {
	try {
		if (!(await caches.has(name))) return 0;
		const cache = await caches.open(name);
		let sum = 0;
		for (const req of await cache.keys()) {
			const res = await cache.match(req);
			const len = Number(res && res.headers.get("content-length"));
			sum += len || (res ? (await res.clone().blob()).size : 0);
		}
		return sum;
	} catch (_) {
		return 0;
	}
}

/** Mobile data, as far as the browser says: true, false, or null when it can't tell. */
export function onMobileData() {
	const c = navigator.connection;
	if (!c || !c.type) return null;
	return c.type === "cellular";
}

// ---- Placing cards ------------------------------------------------------------------
//
// A card's row in "space-vectors":
//   { id, h, ph, v, t, l, pic, lk, c }
//   h / ph: fingerprints of its text and its first picture; v: SPACE_VERSION;
//   t: what it's about (text model); l: how it looks (picture model: from its
//   picture, `pic`, or else from a few of its words); lk: whether the picture
//   model was there for it; c: its colors (Lab).

/** What a card's row would say about its input, to tell whether it must be placed again. */
export function inputOf(n) {
	return { h: spaceHash(spaceText(n)), ph: pictureHash(n) };
}

async function pictureBlob(src) {
	if (src.startsWith("file:")) return attFiles.blobFor(src.slice(5));
	if (src.startsWith("data:")) return (await fetch(src)).blob();
	return src; // a link: the worker fetches it
}

/** Places up to a batch of cards: the AI reads them, and their rows are written. Returns the rows. */
export async function placeCards(notes) {
	if (!notes.length) return [];
	const texts = notes.map((n) => spaceText(n) || "(empty)");
	const meaning = await ai.call("texts", { texts });
	const rows = notes.map((n, i) => ({ id: shortId(n), ...inputOf(n), v: SPACE_VERSION, t: meaning[i], l: null, pic: false, lk: models.picture, c: paletteColors(n) }));
	// Every card's first picture: its colors always (no model needed), and how
	// it looks when the picture model is here.
	const items = [];
	for (const [i, n] of notes.entries()) {
		const src = pictureSources(n)[0];
		const blob = src && (await pictureBlob(src).catch(noted("A card's picture could not be read for Same Space", { part: "Same Space" }, null)));
		if (blob) items.push({ id: i, src: blob });
	}
	if (items.length) {
		const seen = await ai.call(models.picture ? "pictures" : "colors", { items });
		for (const { id, look, colors } of seen) {
			if (look) Object.assign(rows[id], { l: look, pic: true });
			if (colors && colors.length && !rows[id].c) rows[id].c = colors;
		}
	}
	if (models.picture) {
		// Cards without a picture, or whose picture wouldn't load: a few of their words instead.
		const wordsFor = rows.map((_, i) => i).filter((i) => !rows[i].l);
		if (wordsFor.length) {
			const looks = await ai.call("lookTexts", { texts: wordsFor.map((i) => lookText(notes[i]) || "a note") });
			wordsFor.forEach((i, k) => (rows[i].l = looks[k]));
		}
	}
	await db.putRows("space-vectors", rows);
	await math.call("vectors", { rows });
	return rows;
}

/** Every row's input, without the numbers: short ID -> { h, ph, v, lk }. */
export async function placedInputs() {
	const out = new Map();
	for (const r of await db.allRows("space-vectors").catch(noted("The Same Space numbers could not be read", { part: "Same Space" }, []))) out.set(r.id, { h: r.h, ph: r.ph, v: r.v, lk: !!r.lk });
	return out;
}

/** Starts the math worker afresh (its numbers were thrown away). */
export function resetMath() {
	math.stop("stopped");
}

export async function forgetCards(ids) {
	if (!ids.length) return;
	await db.deleteRows("space-vectors", ids);
	if (math.running()) await math.call("forget", { ids }).catch(() => {});
}

let told = { list: null, start: -1, done: null };
/**
 * Tells the math worker what it needs to know about every card besides its
 * numbers, unless this worker was told already. Asked before every question: a
 * worker that closed and started again had the numbers but no tags, links,
 * Indexes or days, and its answers left those connections out.
 */
export function sendFacts() {
	const list = factsFor();
	if (math.running() && told.list === list && told.start === math.starts()) return told.done;
	const done = math.call("facts", { list });
	told = { list, start: math.starts(), done };
	// Not told after all: the next question tries again.
	done.catch(() => { if (told.done === done) told = { list: null, start: -1, done: null }; });
	return done;
}

/** A question for the math worker, once it knows the cards. */
const ask = async (op, args) => {
	await sendFacts();
	return math.call(op, args);
};

/**
 * Works out the lists of `ids` and saves them. With `offers`, the cards also
 * go on other cards' lists where they're close enough (a card just placed).
 */
export async function refreshLists(ids, { offers = true } = {}) {
	const thresholds = {};
	if (offers) for (const f of factsFor()) thresholds[f.id] = [weakest(f.id), weakest(f.id, { images: true })];
	// The lists these cards are on already hear of a lower score too, not only a better one.
	const holders = offers ? Object.fromEntries(ids.map((id) => [id, holdersOf(id)])) : {};
	const { lists, offers: earned } = await ask("refresh", { ids, thresholds, holders, offers });
	for (const l of lists) setLists(l.id, { all: l.all, images: l.images }, { v: SPACE_VERSION });
	for (const o of earned) offerEntry(o.id, o.e, { images: o.images });
	return lists.length;
}

/** Closeness between each pair of cards (for the constellation map). */
export const pairScores = (ids, weights) => ask("pairs", { ids, weights });

/** A lens's nearest cards across the whole on-device index, without running the AI. */
export const relatedEntries = (from, { mix, picturesOnly = false, types = null } = {}) => ask("neighbors", { from, mix, picturesOnly, types });

/** The same with a few surprises: { near, surprises }, or null for a card with no numbers here. */
export const relatedAndSurprises = (from, { mix, picturesOnly = false, types = null } = {}) => ask("around", { from, mix, picturesOnly, types });

/** Cards that fit some words: the text model and the picture model both read them. */
export async function vibeSearch(words, { picturesOnly = false } = {}) {
	const [meaning] = await ai.call("texts", { texts: [words] });
	const look = models.picture ? (await ai.call("lookTexts", { texts: [words] }))[0] : null;
	return ask("vibe", { meaning, look, picturesOnly });
}

export { isPictureCard };
