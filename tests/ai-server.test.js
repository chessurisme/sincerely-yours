import assert from "node:assert/strict";
import { test } from "node:test";
import { geminiSchema } from "../api/_ai.js";
import feelings, { readAnswer, readCards } from "../api/feelings.js";
import summarize from "../api/summarize.js";

const ORIGIN = "http://localhost:8080";
let ip = 0;
const req = (body) => ({ method: "POST", headers: { origin: ORIGIN, "x-forwarded-for": `10.0.0.${++ip}` }, body });
function res() {
	const r = { code: 0, body: null, headers: {} };
	r.setHeader = (k, v) => (r.headers[k] = v);
	r.status = (c) => ((r.code = c), r);
	r.json = (b) => ((r.body = b), r);
	return r;
}
/** Google's reply, as Gemini would send it. */
function fakeGemini(answer, status = 200) {
	const asked = [];
	globalThis.fetch = async (url, opts) => {
		asked.push({ url, body: JSON.parse(opts.body) });
		return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }), { status, headers: { "Content-Type": "application/json" } });
	};
	return asked;
}

test("a plain JSON Schema becomes Gemini's", () => {
	const g = geminiSchema({ type: "object", properties: { tags: { type: "array", items: { type: "string" } } }, required: ["tags"] });
	assert.deepEqual(g, { type: "OBJECT", properties: { tags: { type: "ARRAY", items: { type: "STRING" } } }, propertyOrdering: ["tags"], required: ["tags"] });
});

test("summarize still asks Gemini and cleans its answer", async () => {
	process.env.GEMINI_API_KEY = "test";
	const asked = fakeGemini({ title: "Linen Throw", summary: "A soft throw.", plot: "", tags: ["#Linen", "Home Decor"], vibe: ["Cozy!"], emotions: ["Relaxed", "not-a-feeling", "comfortable"], metadata: ["Material: linen", "  ", "Price:   40 EUR"] });
	const r = res();
	await summarize(req({ type: "product", title: "LINEN THROW COD", text: "Soft linen." }), r);
	assert.equal(r.code, 200);
	assert.deepEqual(r.body, { title: "Linen Throw", summary: "A soft throw.", plot: "", tags: ["linen", "home decor"], vibe: ["cozy"], emotions: ["relaxed", "comfortable"], metadata: ["Material: linen", "Price: 40 EUR"], words: "", provider: "Google's Gemini" });
	assert.match(asked[0].url, /generativelanguage\.googleapis\.com/);
	assert.equal(asked[0].body.generationConfig.responseSchema.type, "OBJECT");
});

test("summarize reads the words written in pictures, and only when there are pictures", async () => {
	process.env.GEMINI_API_KEY = "test";
	const poem = "I waited on the edge\r\nUnwilling to go inside my mind\n\n\n\nFor once I entered";
	const answer = { title: "A Handwritten Poem", summary: "A poem in purple ink.", plot: "", tags: ["poem"], vibe: ["wistful"], emotions: ["wistful"], words: poem };
	const asked = fakeGemini(answer);
	const r = res();
	await summarize(req({ type: "image", pictures: ["data:image/jpeg;base64,AAAA"] }), r);
	assert.equal(r.code, 200);
	assert.equal(r.body.words, "I waited on the edge\nUnwilling to go inside my mind\n\nFor once I entered");
	// A picture's words need room.
	assert.equal(asked[0].body.generationConfig.maxOutputTokens, 4096);
	fakeGemini(answer);
	const noPictures = res();
	await summarize(req({ type: "link", title: "A page", text: "Words." }), noPictures);
	assert.equal(noPictures.body.words, "");
});

test("summarize rests when Gemini is over its limit", async () => {
	fakeGemini({}, 429);
	const r = res();
	await summarize(req({ type: "link", title: "A page", text: "Words." }), r);
	assert.equal(r.code, 429);
});

test("feelings stay off until FEELINGS_ENABLED is 1", async () => {
	delete process.env.FEELINGS_ENABLED;
	const r = res();
	await feelings(req({ cards: [{ id: "1", text: "Missed the old house today." }] }), r);
	assert.equal(r.code, 503);
	assert.equal(r.body.error, "not_enabled");
});

test("feelings, once on, answer for the cards asked about only", async () => {
	process.env.FEELINGS_ENABLED = "1";
	fakeGemini({ cards: [{ id: "1", emotions: ["Nostalgic", "homesick", "nope"] }, { id: "9", emotions: ["happy"] }] });
	const r = res();
	await feelings(req({ cards: [{ id: "1", text: "Missed the old house today." }, { id: "2", text: "Milk, eggs" }] }), r);
	assert.equal(r.code, 200);
	assert.deepEqual(r.body.cards, [{ id: "1", emotions: ["nostalgic", "homesick"] }]);
	delete process.env.FEELINGS_ENABLED;
});

test("cards are checked before they go", () => {
	assert.deepEqual(readCards([{ id: "1", text: " hi " }, { id: "1", text: "again" }, { id: "", text: "x" }, { id: "2", text: "" }, "junk"]), [{ id: "1", text: "hi" }]);
	assert.equal(readCards(Array.from({ length: 30 }, (_, i) => ({ id: `${i}`, text: "x" }))).length, 20);
	assert.deepEqual(readAnswer({ cards: [{ id: "1", emotions: "calm" }] }, [{ id: "1" }]), []);
});
