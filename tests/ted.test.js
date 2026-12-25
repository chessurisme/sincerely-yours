// TED talks: which links are one, the card TED's answer makes, and how the
// rest of the app takes it. No network: fetch answers with a saved reply.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { TYPE_LABEL, typeIcon, typeNamed } from "../src/models/card-types.js";
import { cardType, doneWords, isArticle, isVideo } from "../src/models/note.js";
import { normalizeArticle } from "../src/models/note-schema.js";
import { fetchVideo, mediaLinkOf, tedTitle } from "../src/services/link-cards/files.js";
import { cardLink } from "../src/services/link-cards/links.js";

const REPLY = {
	type: "video",
	title: 'Shane Griffin: "Chromatic"',
	description: "As light passes through defective glass, beams split into color spectra.",
	author_name: "Shane Griffin",
	thumbnail_url: "https://pi.tedcdn.com/r/talkstar-photos.s3.amazonaws.com/uploads/x/Chromatic_2018-embed.jpg?w=560",
};
const realFetch = globalThis.fetch;
afterEach(() => (globalThis.fetch = realFetch));
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("a talk's link is known in every shape TED gives it", () => {
	const id = "shane_griffin_chromatic";
	for (const url of [`https://www.ted.com/talks/${id}`, `https://ted.com/talks/${id}/transcript?subtitle=en`, `https://embed.ted.com/talks/${id}`, `http://m.ted.com/talks/${id}?utm_source=x`]) {
		assert.deepEqual({ ...mediaLinkOf(url), url: "" }, { kind: "video", provider: "TED", id, lang: "", url: "" }, url);
	}
	assert.equal(mediaLinkOf(`https://www.ted.com/talks/${id}?language=es`).lang, "es");
	assert.equal(mediaLinkOf(`https://embed.ted.com/talks/lang/pt-br/${id}`).lang, "pt-br");
	assert.equal(mediaLinkOf("https://go.ted.com/6WkX").id, "");
	// As the editor saves a typed link.
	assert.equal(cardLink(`https\\://www\\.ted.com/talks/shane\\_griffin\\_chromatic`).provider, "TED");
	for (const url of ["https://www.ted.com/talks", "https://www.ted.com/playlists/171/the_most_popular", "https://ed.ted.com/lessons/a", "https://notted.com/talks/a"]) assert.equal(mediaLinkOf(url), null, url);
});

test("a talk's title loses the speaker's name and quote marks", () => {
	assert.equal(tedTitle('Shane Griffin: "Chromatic"', "Shane Griffin"), "Chromatic");
	assert.equal(tedTitle("Tim Urban: Inside the mind of a master procrastinator", "Tim Urban"), "Inside the mind of a master procrastinator");
	assert.equal(tedTitle('"Yes" and "No"', ""), '"Yes" and "No"');
});

test("TED's answer makes a TED card that plays and survives a backup", async () => {
	let asked = "";
	// TED's oEmbed has no length: the talk's page does.
	const page = { url: "https://www.ted.com/talks/shane_griffin_chromatic", html: '<script type="application/ld+json">{"duration":"PT3M40S"}</script>', contentType: "text/html" };
	globalThis.fetch = async (url) => (url === "/api/article" ? json(page) : ((asked = String(url)), json(REPLY)));
	const card = await fetchVideo(mediaLinkOf("https://www.ted.com/talks/shane_griffin_chromatic/transcript"));
	assert.equal(new URL(asked).searchParams.get("url"), "https://www.ted.com/talks/shane_griffin_chromatic");
	const now = "2026-12-23T00:00:00.000Z";
	const article = normalizeArticle({ ...card, body: undefined }, now);
	const n = { id: "1", body: card.body, article };
	assert.equal(cardType(n), "ted");
	assert.equal(article.kind, "video");
	assert.equal(article.title, "Chromatic");
	assert.equal(article.description, "Shane Griffin");
	assert.equal(article.media.duration, 220);
	assert.equal(article.media.embed, "https://embed.ted.com/talks/shane_griffin_chromatic");
	assert.equal(isVideo(n), true);
	assert.equal(isArticle(n), false);
	assert.equal(doneWords(n).done, "Watched");
	assert.deepEqual(normalizeArticle(article, now), article);
});

test("a short link is followed to its talk; one that leads elsewhere is no talk", async () => {
	let landed = "https://www.ted.com/talks/shane_griffin_chromatic?utm_source=share";
	globalThis.fetch = async (url) => (url === "/api/article" ? json({ url: landed, html: "", contentType: "text/html" }) : json(REPLY));
	assert.equal((await fetchVideo(mediaLinkOf("https://go.ted.com/6WkX"))).url, "https://www.ted.com/talks/shane_griffin_chromatic");
	landed = "https://www.ted.com/attend";
	await assert.rejects(fetchVideo(mediaLinkOf("https://go.ted.com/6WkX")), (e) => e.permanent === true);
});

test("TED has a name, a tv icon and search words of its own", () => {
	assert.equal(TYPE_LABEL.ted, "TED");
	assert.equal(typeIcon("ted"), typeIcon("tv"));
	assert.equal(typeNamed("ted-talk"), "ted");
});
