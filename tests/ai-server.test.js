import assert from "node:assert/strict";
import { test } from "node:test";
import { askJson, geminiSchema } from "../api/_ai.js";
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
	assert.deepEqual(r.body, { title: "Linen Throw", summary: "A soft throw.", plot: "", hook: "", tags: ["linen", "home decor"], vibe: ["cozy"], emotions: ["relaxed", "comfortable"], metadata: ["Material: linen", "Price: 40 EUR"], words: "", provider: "Google's Gemini" });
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
	assert.equal(asked[0].body.generationConfig.maxOutputTokens, 8192);
	fakeGemini(answer);
	const noPictures = res();
	await summarize(req({ type: "link", title: "A page", text: "Words." }), noPictures);
	assert.equal(noPictures.body.words, "");
});

test("a recording's words go with their times, past the usual limit, and its points begin with a plain time", async () => {
	process.env.GEMINI_API_KEY = "test";
	const asked = fakeGemini({ title: "Pasta Night", summary: "This video cooks pasta.", points: { heading: "Key Moments", style: "bullets", items: ["[2:15] - Garlic goes in", "(0:05) Water boils", "1:02:03 – 1:03:00: Serve", "4:3 picture shape"] }, plot: "", tags: [], vibe: [], emotions: [], metadata: [], words: "" });
	const r = res();
	const text = `${"[0:00] word ".repeat(2000)}THE END`;
	await summarize(req({ type: "media", kind: "video", text }), r);
	assert.equal(r.code, 200);
	assert.match(r.body.summary, /- 2:15 Garlic goes in\n- 0:05 Water boils\n- 1:02:03 Serve\n- 4:3 picture shape$/);
	assert.match(JSON.stringify(asked[0].body), /THE END/);
	await summarize(req({ type: "note", text }), res());
	assert.doesNotMatch(JSON.stringify(asked[1].body), /THE END/);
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

// ── The line under an article's title, a book's fiction, and Surprise Me ────
import surpriseApi from "../api/surprise.js";

test("an article gets a line under its title; a 'This article…' one is dropped", async () => {
	process.env.GEMINI_API_KEY = "test";
	const base = { title: "On Slow Photography", summary: "An essay on taking fewer pictures.", plot: "", tags: ["photography"], vibe: ["calm"], emotions: [], metadata: [], words: "" };
	fakeGemini({ ...base, hook: "In the attention economy, your camera roll is currency.  Here's how to elevate the medium.", fiction: false });
	let r = res();
	await summarize(req({ type: "article", title: "On Slow Photography", text: "Long text" }), r);
	assert.equal(r.body.hook, "In the attention economy, your camera roll is currency. Here's how to elevate the medium.");
	assert.equal("fiction" in r.body, false);
	fakeGemini({ ...base, hook: "This article talks about photography." });
	r = res();
	await summarize(req({ type: "article", title: "On Slow Photography", text: "Long text" }), r);
	assert.equal(r.body.hook, "");
	// A product never gets one, whatever comes back.
	fakeGemini({ ...base, hook: "Buy it now." });
	r = res();
	await summarize(req({ type: "product", title: "A lamp", text: "A lamp" }), r);
	assert.equal(r.body.hook, "");
});

test("a book says whether it is fiction", async () => {
	process.env.GEMINI_API_KEY = "test";
	fakeGemini({ title: "Atomic Habits", summary: "A book on habits.", plot: "It covers the four laws of behavior change.", hook: "", fiction: false, tags: ["habits"], vibe: [], emotions: [], metadata: [], words: "" });
	const r = res();
	await summarize(req({ type: "book", title: "Atomic Habits", text: "About habits" }), r);
	assert.equal(r.body.fiction, false);
	assert.equal(r.body.plot, "It covers the four laws of behavior change.");
});

test("Surprise Me's line: one sentence back, and nothing without a reason", async () => {
	process.env.GEMINI_API_KEY = "test";
	const asked = fakeGemini({ why: "  Three months on, this essay on slow photography is still waiting for a quiet evening.  " });
	let r = res();
	await surpriseApi(req({ type: "article", title: "On Slow Photography", summary: "An essay.", tags: ["photography"], reason: "Saved 3 months ago, and still waiting for you." }), r);
	assert.equal(r.code, 200);
	assert.equal(r.body.why, "Three months on, this essay on slow photography is still waiting for a quiet evening.");
	assert.match(JSON.stringify(asked[0].body), /Reason it was picked/);
	r = res();
	await surpriseApi(req({ type: "article", title: "On Slow Photography" }), r);
	assert.equal(r.code, 400);
});

test("a model that is down, busy or cut off gives way to the next", async () => {
	process.env.GEMINI_API_KEY = "test";
	const good = JSON.stringify({ title: "A", summary: "Whole.", tags: ["a"] });
	const reply = (text, status = 200) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status });
	for (const first of [() => reply("{}", 503), () => reply("{}", 429), () => reply('{"title":"A","summary":"Cut of')]) {
		const asked = [];
		globalThis.fetch = async (url) => (asked.push(url), asked.length === 1 ? first() : reply(good));
		const got = await askJson({ system: "s", text: "t", schema: { type: "object" } });
		assert.equal(got.ok, true);
		assert.equal(got.json.summary, "Whole.");
		assert.equal(asked.length, 2);
	}
	// A refused question isn't asked again.
	let count = 0;
	globalThis.fetch = async () => (count++, reply("{}", 400));
	assert.deepEqual(await askJson({ system: "s", text: "t", schema: { type: "object" } }), { ok: false, status: 502 });
	assert.equal(count, 1);
});
