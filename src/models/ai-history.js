// What this device sent to an AI off the device, and what came back: the
// "Sent to AI" history in Settings > AI. Only the server's AI (Gemini,
// api/_ai.js) is off the device; Same Space runs here and sends nothing, so it isn't kept.
// Kept on this device only (the settings store isn't in the backup), the
// newest AI_HISTORY_MAX calls.
//
// An entry: { at, what ("summary" | "title" | "feelings"), card (its title,
//   or how many cards), provider (the AI's name, from the server),
//   sent: { type, title, details, text, lang, pictures (small copies) }
//         or, for feelings, { cards: [{ title, text }] },
//   got: { title, summary, plot, tags, vibe, emotions, cards? } | null,
//   result ("ok" | "busy" | "failed" | "offline" | "off") }
import { db } from "./db.js";

export const AI_HISTORY_MAX = 100;
const KEY = "aiHistory";

/** The history, newest first. */
export async function aiHistory() {
	const list = await db.getSetting(KEY).catch(() => null);
	return Array.isArray(list) ? list : [];
}

let chain = Promise.resolve();

/** Adds one call to the history (one at a time, so none is lost). */
export function logAiCall(entry) {
	chain = chain
		.then(async () => {
			const list = await aiHistory();
			await db.setSetting(KEY, [{ at: new Date().toISOString(), ...entry }, ...list].slice(0, AI_HISTORY_MAX));
			if (typeof window !== "undefined") window.dispatchEvent(new Event("sy-ai-history"));
		})
		.catch(() => {});
	return chain;
}

export async function clearAiHistory() {
	await chain;
	await db.setSetting(KEY, []);
	if (typeof window !== "undefined") window.dispatchEvent(new Event("sy-ai-history"));
}

/** What came back, kept to the parts the app uses. */
export function answerOf(data) {
	if (!data || typeof data !== "object") return null;
	const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
	const s = (v) => (typeof v === "string" ? v : "");
	return { title: s(data.title), summary: s(data.summary), plot: s(data.plot), hook: s(data.hook), tags: list(data.tags), vibe: list(data.vibe), emotions: list(data.emotions) };
}
