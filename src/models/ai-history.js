// What this device sent to an AI off the device, and what came back: the "Sent to AI"
// history in Settings > AI, the newest AI_HISTORY_MAX calls. Same Space runs here and
// sends nothing, so it isn't kept. An entry's fields: docs/wiki/data-formats.md.
import { noted, report } from "./problems.js";
import { db } from "./db.js";

export const AI_HISTORY_MAX = 100;
const KEY = "aiHistory";

/** The history, newest first. */
export async function aiHistory() {
	const list = await db.getSetting(KEY).catch(() => null);
	return Array.isArray(list) ? list : [];
}

// What a call that got through but gave no answer means. "offline" is reported where the call is made.
const AI_SAID = {
	busy: { why: "The AI is busy or has reached its limit for now.", next: "Nothing to do. New cards are tried again later." },
	nokey: { why: "The AI is not set up on the server.", next: "The app's owner has to add its key in Vercel." },
	failed: { why: "The AI's server sent back an error or an empty answer.", next: "Press Send to AI on the card later." },
};

let chain = Promise.resolve();

/** Adds one call to the history (one at a time, so none is lost). `status` and `reason`: what the server said, for the problem report only. */
export function logAiCall({ status = 0, reason = "", ...entry }) {
	if (AI_SAID[entry.result]) report(`The AI did not finish a job (${entry.what})`, status ? Object.assign(new Error("The AI server said no"), { status, reason }) : null, { level: "warn", part: "AI", ...AI_SAID[entry.result] });
	chain = chain
		.then(async () => {
			const list = await aiHistory();
			await db.setSetting(KEY, [{ at: new Date().toISOString(), ...entry }, ...list].slice(0, AI_HISTORY_MAX));
		})
		.catch(noted("The AI history could not be saved", { part: "AI" }));
	return chain;
}

export async function clearAiHistory() {
	await chain;
	await db.setSetting(KEY, []);
}

/** What came back, kept to the parts the app uses. */
export function answerOf(data) {
	if (!data || typeof data !== "object") return null;
	const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
	const s = (v) => (typeof v === "string" ? v : "");
	return { title: s(data.title), summary: s(data.summary), plot: s(data.plot), hook: s(data.hook), tags: list(data.tags), vibe: list(data.vibe), emotions: list(data.emotions), author: s(data.author), captions: list(data.captions) };
}
