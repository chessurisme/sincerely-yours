import { fetchWithDeadline } from "../src/services/request.js";
// The AI behind the server functions (api/summarize.js, api/feelings.js).
// They all ask through askJson(), so swapping Gemini for another AI is a
// change here alone: write one more provider with the same `ask`, add it to
// PROVIDERS, and set AI_PROVIDER to its name in Vercel.
//
// A provider gets { system, text, pictures: [{ mimeType, data (base64) }],
// schema (plain JSON Schema), temperature, maxTokens } and answers
// { ok: true, json } or { ok: false, status, retryAfter? }:
//   status 429 when the AI is busy or over its limit, 502 for anything else.
// The keys stay on the server; nothing is stored or logged.

const TIMEOUT_MS = 25000;
const PER_MINUTE = 12; // calls, for every function together; under Gemini's free tier
const AT_ONCE = 3;

// ---- Gemini (Google) ---------------------------------------------------------------

const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta/models";
// The newest Flash-Lite first (GEMINI_MODEL overrides it). The next is tried
// when one is gone, busy or down, or its answer was cut off and can't be read.
const GEMINI_MODELS = () => [process.env.GEMINI_MODEL, "gemini-flash-lite-latest", "gemini-flash-latest"].filter(Boolean);

/** Plain JSON Schema in Gemini's own words (its types are in capitals). */
export function geminiSchema(s) {
	if (!s || typeof s !== "object") return s;
	const out = { type: String(s.type || "string").toUpperCase() };
	if (s.properties) {
		out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, geminiSchema(v)]));
		out.propertyOrdering = Object.keys(s.properties);
	}
	if (s.required) out.required = s.required;
	if (s.items) out.items = geminiSchema(s.items);
	return out;
}

async function geminiCall(model, key, body) {
 return fetchWithDeadline(`${GEMINI_API}/${model}:generateContent`, {
  method: "POST", headers: { "x-goog-api-key": key, "Content-Type": "application/json" }, body: JSON.stringify(body),
 }, TIMEOUT_MS);
}

const gemini = {
	name: "Google's Gemini",
	key: () => (process.env.GEMINI_API_KEY || "").trim(),
	async ask({ system, text, pictures = [], schema, temperature = 0.3, maxTokens = 1024 }) {
		const body = {
			systemInstruction: { parts: [{ text: system }] },
			contents: [{ role: "user", parts: [{ text }, ...pictures.map((p) => ({ inlineData: { mimeType: p.mimeType, data: p.data } }))] }],
			generationConfig: { responseMimeType: "application/json", responseSchema: geminiSchema(schema), temperature, maxOutputTokens: maxTokens },
		};
		let busy = null;
		for (const model of GEMINI_MODELS()) {
			const g = await geminiCall(model, gemini.key(), body);
			if (g.status === 429) busy = busy || { ok: false, status: 429, retryAfter: Number(g.headers.get("retry-after")) || 3600 };
			if (g.status === 404 || g.status === 429 || g.status >= 500) continue;
			// A refused question (a bad key, a picture it can't take) is refused by every model.
			if (!g.ok) break;
			const out = await g.json().catch(() => ({}));
			const reply = (((out.candidates || [])[0] || {}).content || {}).parts || [];
			try {
				return { ok: true, json: JSON.parse(reply.map((p) => p.text || "").join("")) };
			} catch (_) {
				/* cut off or not JSON: the next model may do better */
			}
		}
		return busy || { ok: false, status: 502 };
	},
};

// ---- Choosing one ------------------------------------------------------------------

const PROVIDERS = { gemini };

function provider() {
	return PROVIDERS[(process.env.AI_PROVIDER || "gemini").trim().toLowerCase()] || null;
}

/** Whether an AI is set up (its key is there). */
export function aiReady() {
	const p = provider();
	return !!(p && p.key());
}

/** The AI's name, as the app shows it ("Sent to Google's Gemini"). */
export function aiName() {
	const p = provider();
	return p ? p.name : "";
}

const calls = []; // timestamps of the last minute's calls, per instance
let running = 0;

/** Whether one more call fits right now (per minute, and at once). */
export function aiHasRoom() {
	const now = Date.now();
	while (calls.length && calls[0] < now - 60000) calls.shift();
	return running < AT_ONCE && calls.length < PER_MINUTE;
}

/** Asks the AI for JSON. Never throws: { ok: true, json } or { ok: false, status, retryAfter? }. */
export async function askJson(question) {
	const p = provider();
	if (!p || !p.key()) return { ok: false, status: 503 };
	running++;
	calls.push(Date.now());
	try {
		return await p.ask(question);
	} catch (_) {
		return { ok: false, status: 502, unreachable: true };
	} finally {
		running--;
	}
}
