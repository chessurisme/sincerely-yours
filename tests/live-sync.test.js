import assert from "node:assert/strict";
import test from "node:test";
import { changeMessage, liveMessage, MAX_IDS, missingHere, readLiveMessage } from "../src/models/live-sync.js";

test("live ping: holds the device and card ids, never a card's words", () => {
	const msg = liveMessage("coming", "dev-1", ["a1", "b2"]);
	assert.equal(msg.name, "coming");
	assert.deepEqual(JSON.parse(msg.data), { from: "dev-1", ids: ["a1", "b2"] });
	// A whole note handed in by mistake goes nowhere: only id-shaped strings are kept.
	const leaky = liveMessage("coming", "dev-1", [{ id: "x", title: "Diary", body: "secret" }, "Dear diary, today…", "ok-id"]);
	assert.deepEqual(JSON.parse(leaky.data).ids, ["ok-id"]);
	assert.doesNotMatch(leaky.data, /secret|Diary|diary/);
	assert.throws(() => liveMessage("other", "dev-1"));
});

test("live ping: at most a few ids, no repeats", () => {
	const ids = Array.from({ length: 40 }, (_, i) => `n${i}`);
	assert.equal(JSON.parse(liveMessage("ready", "d", [...ids, "n0"]).data).ids.length, MAX_IDS);
});

test("live ping: read back as Ably sends it, and nothing else", () => {
	const sent = liveMessage("ready", "dev-2", ["c3"]);
	assert.deepEqual(readLiveMessage(JSON.stringify({ id: "m1", ...sent })), { kind: "ready", from: "dev-2", ids: ["c3"] });
	assert.deepEqual(readLiveMessage({ name: "coming", data: { from: "d", ids: ["z"] } }), { kind: "coming", from: "d", ids: ["z"] });
	assert.equal(readLiveMessage("not json"), null);
	assert.equal(readLiveMessage({ name: "hello", data: "{}" }), null);
	assert.equal(readLiveMessage({ name: "ready", data: "nope" }), null);
});

test("live change: read back with its key's name, and one with nothing in it is not one", () => {
	const msg = changeMessage("dev-1", "key1", "c2VhbGVk");
	assert.deepEqual(readLiveMessage(JSON.stringify(msg)), { kind: "change", from: "dev-1", ids: [], k: "key1", sealed: "c2VhbGVk" });
	assert.equal(readLiveMessage({ name: "change", data: JSON.stringify({ from: "d", k: "key1" }) }), null);
});

test("live ping: a device fetches only cards it lacks and never brings back a deleted one", () => {
	const here = { notes: [{ id: "a" }], trash: [{ note: { id: "t" } }], deleted: { gone: "2026-12-01T00:00:00Z" } };
	assert.deepEqual(missingHere(["a", "t", "gone", "new"], here), ["new"]);
	assert.deepEqual(missingHere([], here), []);
});

test("live channel: private to the person, unguessable, one channel per pass", async () => {
	process.env.ABLY_API_KEY = "app.key:secret";
	process.env.KV_REST_API_TOKEN = "kv";
	const { liveChannel, liveReady, ownerOf, tokenParams } = await import("../api/_live.js");
	assert.equal(liveReady(), true);
	const owner = ownerOf("1234567890");
	const channel = liveChannel(owner);
	assert.match(channel, /^sy-live:[\w-]{32}$/);
	assert.doesNotMatch(channel, /1234567890/);
	assert.equal(liveChannel(owner), channel);
	assert.notEqual(liveChannel(ownerOf("other")), channel);
	const params = tokenParams(channel, 1000);
	assert.equal(params.keyName, "app.key");
	assert.deepEqual(JSON.parse(params.capability), { [channel]: ["publish", "subscribe"] });
	assert.ok(!JSON.stringify(params).includes("secret"));
	process.env.ABLY_API_KEY = "";
	assert.equal(liveReady(), false);
	delete process.env.ABLY_API_KEY;
	delete process.env.KV_REST_API_TOKEN;
});
