// Feelings for every card (FLAGGED: FEELINGS_FOR_ALL), found by the server's
// AI (api/feelings.js) a batch at a time, and kept on this device
// (models/feelings.js) under the "feelings" setting.
//   - Only cards without feelings, or whose words changed since.
//   - Cards go as numbers ("1", "2" …), never their IDs.
//   - Each batch is put in the "Sent to AI" history.
//   - When the AI is busy or over its limit, it stops; the next run goes on.
import { report } from "../models/problems.js";
import { FEELINGS_FOR_ALL } from "../config/constants.js";
import { answerOf, logAiCall } from "../models/ai-history.js";
import { db } from "../models/db.js";
import { cardEmotions, feelingsData, feelingsHash, loadFeelingsData, setFeelings } from "../models/feelings.js";
import { shortName } from "../models/on-this-day.js";
import { feelingText, spaceHash } from "../models/space.js";

export const FEELINGS_BATCH = 20; // cards in one call (api/feelings.js MAX_CARDS)
const KEY = "feelings";

const tell = () => window.dispatchEvent(new Event("sy-feelings"));

/** Reads the kept feelings (at start, flag on or off: feelings found stay usable). */
export async function loadFeelings() {
	loadFeelingsData(await db.getSetting(KEY).catch(() => null));
	tell();
}

/** The cards still to ask about: no feelings yet, or new words since, and not locked. [{ note, text, hash }] */
export function cardsToFeel(notes) {
	const out = [];
	for (const n of notes) {
		if (n.aiLocked) continue; // locked: never sent
		if (Array.isArray(n.feelings)) continue; // set by hand: the person's, not asked for
		if (n.article && Array.isArray(n.article.emotions) && n.article.emotions.length) continue;
		const text = feelingText(n);
		if (!text) continue;
		const hash = spaceHash(text);
		if (feelingsHash(n.id) === hash) continue;
		out.push({ note: n, text, hash });
	}
	return out;
}

/**
 * Sends one batch ([{ note, text, hash }]) to the AI, logs it in "Sent to
 * AI", and keeps the feelings it found. Resolves "ok", "busy", "off" (the
 * server's FEELINGS_ENABLED isn't "1"), "nokey" (no AI key on the server),
 * "failed" or "offline".
 */
async function sendBatch(batch) {
	const cards = batch.map((c, k) => ({ id: String(k + 1), text: c.text }));
	let res;
	let data = {};
	try {
		res = await fetch("/api/feelings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cards }) });
		data = await res.json().catch(() => ({}));
	} catch (e) {
		report("The feelings of a card could not be looked up", e, { level: "warn", part: "AI" });
		res = null;
	}
	const answers = new Map((res && res.ok && Array.isArray(data.cards) ? data.cards : []).map((c) => [c.id, c.emotions]));
	// A 503 says why: the switch is off, no AI key is set, or the AI itself is down.
	const result = !res ? "offline" : res.ok ? "ok" : res.status === 429 ? "busy" : res.status === 503 ? (data.error === "not_enabled" ? "off" : data.error === "not_configured" ? "nokey" : "busy") : "failed";
	await logAiCall({
		what: "feelings",
		card: `${batch.length} card${batch.length === 1 ? "" : "s"}`,
		provider: data.provider || "",
		sent: { cards: batch.map((c) => ({ title: shortName(c.note), text: c.text })) },
		got: result === "ok" ? { ...answerOf({}), cards: batch.map((c, k) => ({ title: shortName(c.note), emotions: answers.get(String(k + 1)) || [] })) } : null,
		result,
		status: res?.status,
		reason: data.error,
	});
	if (result !== "ok") return result;
	batch.forEach((c, k) => setFeelings(c.note.id, answers.get(String(k + 1)), c.hash));
	await db.setSetting(KEY, feelingsData());
	tell();
	return "ok";
}

let running = false;
export const findingFeelings = () => running;

/**
 * Asks for the feelings of every card in `notes` that needs them, newest
 * first. `onProgress(done, total)` after each batch. Resolves
 * { status: "done" | "busy" | "off" | "failed" | "offline", done, total }.
 */
export async function findAllFeelings(notes, { onProgress } = {}) {
	const todo = cardsToFeel(notes);
	const total = todo.length;
	if (!FEELINGS_FOR_ALL) return { status: "off", done: 0, total };
	if (running) return { status: "busy", done: 0, total };
	running = true;
	let done = 0;
	try {
		for (let i = 0; i < todo.length; i += FEELINGS_BATCH) {
			const batch = todo.slice(i, i + FEELINGS_BATCH);
			const status = await sendBatch(batch);
			if (status !== "ok") return { status, done, total };
			done += batch.length;
			if (onProgress) onProgress(done, total);
		}
		return { status: "done", done, total };
	} finally {
		running = false;
	}
}

/**
 * Sends one card's words to the AI for its feelings (its "Send to AI"
 * button, services/fill-card.js; not held back by FEELINGS_FOR_ALL, which is
 * for all of them at once). Resolves "ok", "sent" (nothing to do), "busy",
 * "off", "nokey", "failed" or "offline".
 */
export async function sendCard(n) {
	const todo = cardsToFeel([n]);
	if (!todo.length) return "sent";
	return sendBatch(todo);
}

/** Keeps feelings the AI found for a card some other way (a note's summary, services/fill-card.js), for its words as they are now. */
export async function keepFeelings(n, emotions) {
	const text = feelingText(n);
	if (!text || !emotions || !emotions.length) return;
	setFeelings(n.id, emotions, spaceHash(text));
	await db.setSetting(KEY, feelingsData());
	tell();
}

export { cardEmotions };
