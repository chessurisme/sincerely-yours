// Feelings for every card (FLAGGED: FEELINGS_FOR_ALL), found by the server's
// AI (api/feelings.js) a batch at a time, and kept on this device
// (models/feelings.js) under the "feelings" setting.
//   - Only cards without feelings, or whose words changed since.
//   - Cards go as numbers ("1", "2" …), never their IDs.
//   - Each batch is put in the "Sent to AI" history.
//   - When the AI is busy or over its limit, it stops; the next run goes on.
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

/** The cards still to ask about: no feelings yet, or new words since. [{ note, text, hash }] */
export function cardsToFeel(notes) {
	const out = [];
	for (const n of notes) {
		if (n.article && Array.isArray(n.article.emotions) && n.article.emotions.length) continue;
		const text = feelingText(n);
		if (!text) continue;
		const hash = spaceHash(text);
		if (feelingsHash(n.id) === hash) continue;
		out.push({ note: n, text, hash });
	}
	return out;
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
			const cards = batch.map((c, k) => ({ id: String(k + 1), text: c.text }));
			let res;
			let data = {};
			try {
				res = await fetch("/api/feelings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cards }) });
				data = await res.json().catch(() => ({}));
			} catch (_) {
				res = null;
			}
			const answers = new Map((res && res.ok && Array.isArray(data.cards) ? data.cards : []).map((c) => [c.id, c.emotions]));
			await logAiCall({
				what: "feelings",
				card: `${batch.length} card${batch.length === 1 ? "" : "s"}`,
				provider: data.provider || "",
				sent: { cards: batch.map((c) => ({ title: shortName(c.note), text: c.text })) },
				got: res && res.ok ? { ...answerOf({}), cards: batch.map((c, k) => ({ title: shortName(c.note), emotions: answers.get(String(k + 1)) || [] })) } : null,
				result: !res ? "offline" : res.ok ? "ok" : res.status === 429 ? "busy" : res.status === 503 ? "off" : "failed",
			});
			if (!res) return { status: "offline", done, total };
			if (res.status === 429) return { status: "busy", done, total };
			if (res.status === 503) return { status: "off", done, total };
			if (!res.ok) return { status: "failed", done, total };
			batch.forEach((c, k) => setFeelings(c.note.id, answers.get(String(k + 1)), c.hash));
			await db.setSetting(KEY, feelingsData());
			done += batch.length;
			tell();
			if (onProgress) onProgress(done, total);
		}
		return { status: "done", done, total };
	} finally {
		running = false;
	}
}

export { cardEmotions };
