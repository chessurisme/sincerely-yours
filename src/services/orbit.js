// Asks Orbit: sends a question with the cards picked for the chat, its notes and
// its last messages, and keeps when its messages run out. The server's part:
// api/_chat.js. Loaded with the chat.
import { orbitName } from "../models/orbit-on.js";
import { offersFrom } from "../models/orbit-offers.js";
import { logAiCall } from "../models/ai-history.js";
import { db, uid } from "../models/db.js";
import { chatCards, MAX_CARDS, sentTurns } from "../models/orbit-chats.js";
import { cardForOrbit, mayAsk, picturesForOrbit } from "../models/orbit-words.js";
import { report } from "../models/problems.js";
import { state } from "../models/state.js";
import { picturesMayGo } from "./ai-gate.js";
import { blobOf } from "./fill-card.js";
import { getAccessToken } from "./google/auth.js";
import { smallPictures } from "./link-cards/summarize.js";

const REST_KEY = "orbitRest"; // until when, on this device
const GIVE_UP = 90000; // ms: with no answer by then, the message goes back in the box
const SHORT_WAIT = 120; // seconds: a busy minute is said, not slept through

// Until the next two hours start or, once everyone's are used up, Google's next day.
const LONGEST_REST = 25 * 60 * 60 * 1000;

/** When Orbit wakes up, in ms; 0 when it is awake. */
export async function restsUntil() {
	// A bare number is a rest from when the count was 30 a day: it no longer holds.
	const until = Number((await db.getSetting(REST_KEY, null).catch(() => null))?.until) || 0;
	return until > Date.now() && until - Date.now() <= LONGEST_REST ? until : 0;
}

/** Rests for `seconds`, as the server said. */
async function rest(seconds) {
	const until = Date.now() + Math.min(LONGEST_REST, seconds * 1000);
	await db.setSetting(REST_KEY, { until }).catch((e) => report("When Orbit is back could not be saved", e, { level: "warn", part: "AI" }));
	return until;
}

/**
 * Asks. `chat` is the chat so far (null for a new one), `cards` the IDs picked for this
 * message; `signal` stops it. Resolves { status: "ok", answer, offers, replies, notes } or { status: "needs_sign_in" |
 * "needs_age" | "offline" | "busy" | "resting" (with `until`) | "not_here" | "nokey" | "failed" }.
 */
export async function askOrbit({ question, cards, chat, signal }) {
	let token;
	try {
		token = await getAccessToken();
	} catch (e) {
		if (e?.message === "needs_sign_in") return { status: "needs_sign_in" };
		report("Orbit could not check who is signed in", e, { level: "warn", part: "AI" });
		return { status: navigator.onLine ? "failed" : "offline" };
	}
	// The person's own words and pictures: past the age check first (COPPA).
	if (!(await picturesMayGo())) return { status: "needs_age" };

	// As the cards are now: one made private or blocked from the AI since it was picked stays home.
	const notes = [...new Set([...chatCards(chat), ...cards])].map((id) => state.notes.find((n) => n.id === id)).filter(mayAsk).slice(0, MAX_CARDS);
	const blobs = (await Promise.all(picturesForOrbit(notes).map(blobOf))).filter(Boolean);
	const pictures = await smallPictures(blobs);
	if (signal.aborted) return { status: "stopped" };
	const body = {
		type: "chat",
		question,
		name: orbitName(),
		today: new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" }),
		cards: notes.map(cardForOrbit),
		pictures,
		notes: chat?.notes || [],
		turns: sentTurns(chat),
	};
	const log = (result, res, data) =>
		logAiCall({
			what: "chat",
			card: question.slice(0, 80) || "A card",
			provider: data?.provider || "",
			// The cards by name only: their words are in the cards, and a hundred copies would fill the backup.
			sent: { type: "chat", text: question, details: body.cards.map((c) => c.title || c.kind).join("\n") },
			got: data?.answer ? { answer: data.answer } : null,
			result,
			status: res?.status,
			reason: data?.error,
		});

	let res;
	try {
		res = await fetch("/api/summarize", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body), signal: AbortSignal.any([AbortSignal.timeout(GIVE_UP), signal]) });
	} catch (e) {
		if (signal.aborted) {
			log("off");
			return { status: "stopped" };
		}
		report("Orbit could not be reached", e, { level: "warn", part: "AI" });
		const late = e?.name === "TimeoutError";
		log(late ? "failed" : "offline");
		return { status: late ? "failed" : "offline" };
	}
	const data = await res.json().catch(() => ({}));
	if (signal.aborted) return { status: "stopped" };
	if (res.ok && typeof data.answer === "string" && data.answer) {
		log("ok", res, data);
		return { status: "ok", answer: data.answer, offers: offersFrom(data.actions, notes.map((n) => n.id), uid), replies: data.replies, notes: data.notes };
	}
	if (res.status === 401) return { status: "needs_sign_in" };
	if (res.status === 451) return { status: "not_here" };
	log(res.status === 429 ? "busy" : data.error === "not_configured" ? "nokey" : "failed", res, data);
	if (res.status === 429 && (data.error === "used_up" || data.retryAfter > SHORT_WAIT)) return { status: "resting", until: await rest(data.retryAfter) };
	if (res.status === 429) return { status: "busy" };
	return { status: data.error === "not_configured" ? "nokey" : "failed" };
}
