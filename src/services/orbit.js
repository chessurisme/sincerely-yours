// Asks Orbit: sends a question with the cards picked for the chat, its notes and
// its last messages, and keeps when its messages run out. The server's part:
// api/_chat.js. Loaded with the chat.
import { orbitName } from "../models/orbit-on.js";
import { offersFrom } from "../models/orbit-offers.js";
import { logAiCall } from "../models/ai-history.js";
import { db, uid } from "../models/db.js";
import { chatCards, MAX_CARDS, sentTurns } from "../models/orbit-chats.js";
import { cardForOrbit, MAX_PICTURES, mayAsk, picturesForOrbit } from "../models/orbit-words.js";
import { noted, report } from "../models/problems.js";
import { state } from "../models/state.js";
import { picturesMayGo } from "./ai-gate.js";
import { blobOf } from "./fill-card.js";
import { getAccessToken } from "./google/auth.js";
import { downloadFile } from "./link-cards/files.js";
import { smallPictures } from "./link-cards/summarize.js";

const REST_KEY = "orbitRest"; // until when, on this device
const GIVE_UP = 90000; // ms: with no answer by then, the message goes back in the box
const PICTURE_WAIT = 12000; // ms for one picture of an article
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

const fetched = new Map(); // the last pictures read from sites, so the next question doesn't wait for them again

/** A picture's file, or null. Most sites don't let a page read their pictures, so an article's may come by way of the app's server. */
async function pictureFile(src, signal) {
	if (!src.startsWith("https:")) return blobOf(src);
	if (fetched.has(src)) return fetched.get(src);
	const late = new Promise((done) => AbortSignal.any([AbortSignal.timeout(PICTURE_WAIT), signal]).addEventListener("abort", () => done(null), { once: true }));
	const blob = await Promise.race([downloadFile(src), late]).catch(noted("A picture of a card could not be read for Orbit", { part: "AI" }, null));
	if (!blob) return null;
	fetched.set(src, blob);
	if (fetched.size > MAX_PICTURES * 2) fetched.delete(fetched.keys().next().value);
	return blob;
}

/** The cards' pictures, ready to send: { pictures, of: the card (from 1) each is from, sent: Map(source → its number, "2" or "3 to 5") }. */
async function picturesOf(notes, signal) {
	const wanted = picturesForOrbit(notes);
	const got = [];
	// One that can't be had leaves its place to the next.
	while (wanted.length && got.length < MAX_PICTURES && !signal.aborted) {
		const some = wanted.splice(0, MAX_PICTURES - got.length);
		const files = await Promise.all(some.map((p) => pictureFile(p.src, signal)));
		files.forEach((file, i) => file && got.push({ ...some[i], file }));
	}
	const { pictures, pieces } = await smallPictures(got.map((p) => p.file));
	const of = [];
	const sent = new Map();
	got.forEach((p, i) => {
		if (!pieces[i]) return;
		sent.set(p.src, pieces[i] > 1 ? `${of.length + 1} to ${of.length + pieces[i]}` : String(of.length + 1));
		for (let k = 0; k < pieces[i]; k++) of.push(p.card + 1);
	});
	return { pictures, of, sent };
}

/**
 * Asks. `chat` is the chat so far (null for a new one), `cards` the IDs picked for this
 * message, `about` the answer it replies to; `signal` stops it. Resolves { status: "ok", answer, offers, replies, notes } or { status: "needs_sign_in" |
 * "needs_age" | "offline" | "busy" | "resting" (with `until`) | "not_here" | "nokey" | "failed" }.
 */
export async function askOrbit({ question, about = "", cards, chat, signal }) {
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
	const { pictures, of, sent } = await picturesOf(notes, signal);
	if (signal.aborted) return { status: "stopped" };
	const body = {
		type: "chat",
		question,
		about,
		name: orbitName(),
		today: new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" }),
		cards: notes.map((n) => cardForOrbit(n, sent)),
		pictures,
		pictureCards: of,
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
