// The captions the server asks the AI for (api/summarize.js). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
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

test("each picture gets a caption, a long one in pieces only one", async () => {
	process.env.GEMINI_API_KEY = "test";
	const P = "data:image/jpeg;base64,AAAA";
	const answer = { title: "Two", summary: "Two pictures.", plot: "", tags: [], vibe: [], emotions: [], words: "", captions: ["\"A toucan  stares ahead.\"", "A chat about lunch fills a phone."] };
	const asked = fakeGemini(answer);
	const r = res();
	await summarize(req({ type: "image", pictures: [P, P, P], pieces: [1, 2] }), r);
	assert.deepEqual(r.body.captions, ["A toucan stares ahead.", "A chat about lunch fills a phone."]);
	assert.match(asked[0].body.contents[0].parts[0].text, /caption 1 is for image 1; caption 2 is for images 2 to 3/);
	assert.match(asked[0].body.systemInstruction.parts[0].text, /photojournalist/);
	// Another number of captions could sit under the wrong pictures: none is kept.
	fakeGemini({ ...answer, captions: ["Only one."] });
	const off = res();
	await summarize(req({ type: "image", pictures: [P, P, P], pieces: [1, 2] }), off);
	assert.deepEqual(off.body.captions, ["", ""]);
	// Pieces that don't add up are not asked about, and an older app sends none.
	const plain = fakeGemini(answer);
	const old = res();
	await summarize(req({ type: "image", pictures: [P], pieces: [2] }), old);
	assert.equal(old.body.captions, undefined);
	assert.doesNotMatch(plain[0].body.systemInstruction.parts[0].text, /photojournalist/);
});

test("a picture opened with no caption is asked for that alone", async () => {
	process.env.GEMINI_API_KEY = "test";
	const asked = fakeGemini({ captions: ["A toucan stares ahead."] });
	const r = res();
	await summarize(req({ type: "caption", pictures: ["data:image/jpeg;base64,AAAA"], pieces: [1] }), r);
	assert.deepEqual(r.body, { captions: ["A toucan stares ahead."], provider: "Google's Gemini" });
	assert.deepEqual(Object.keys(asked[0].body.generationConfig.responseSchema.properties), ["captions"]);
	const none = res();
	await summarize(req({ type: "caption", pictures: [] }), none);
	assert.equal(none.code, 400);
});
