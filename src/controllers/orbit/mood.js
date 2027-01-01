// How Orbit feels and looks right now, for the floating face and the chat alike:
// wait, think, answer (happy, for a moment) or rest (the day's messages are used up).
import { db } from "../../models/db.js";
import { cleanOrbit, orbitFace } from "../../models/orbit.js";
import { noted } from "../../models/problems.js";
import { restsUntil } from "../../services/orbit.js";

const HAPPY_MS = 6000;

export const orbit = { mood: "wait", until: 0, look: cleanOrbit(null) };
const heard = new Set();
let timer = 0;

/** `fn` runs each time the mood or the look changes. */
export function onOrbit(fn) {
	heard.add(fn);
}

/** What the drawing needs for now. */
export const faceNow = () => ({ ...orbitFace(orbit.look), mood: orbit.mood });

export function setMood(mood, until = 0) {
	clearTimeout(timer);
	orbit.mood = mood;
	orbit.until = until;
	// Happy for a moment; asleep until the new day (a timer can't wait longer than 24 days, and never has to).
	if (mood === "answer") timer = setTimeout(() => setMood("wait"), HAPPY_MS);
	if (mood === "rest") timer = setTimeout(() => setMood("wait"), Math.max(1000, until - Date.now()));
	for (const fn of heard) fn();
}

/** Reads the look and the rest again: at start, after Settings > Orbit, and when a sync brought a new look. */
export async function readOrbit() {
	orbit.look = cleanOrbit(await db.getSetting("orbit", null).catch(noted("How Orbit looks could not be read", { part: "Settings" }, null)));
	const until = await restsUntil();
	if (until) setMood("rest", until);
	else setMood(orbit.mood === "rest" ? "wait" : orbit.mood);
}
