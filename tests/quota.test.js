import { test } from "node:test";
import assert from "node:assert/strict";
import { allowCall, checkQuota, poolLimit, poolSlot, POOL_SHARE, slotOf } from "../api/_per-caller.js";

test("development quota is enforced", async () => {
	const req = { headers: { "x-forwarded-for": "192.0.2.15" } };
	assert.equal(await allowCall("unit", req, 1), true);
	assert.equal(await allowCall("unit", req, 1), false);
});

test("production refuses shared-key calls without durable quotas", async () => {
	const previous = process.env.VERCEL_ENV; process.env.VERCEL_ENV = "production";
	const result = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
	try {
		assert.equal(await checkQuota("unit", { headers: {} }, result, 1), false);
		assert.equal(result.code, 503); assert.equal(result.body.error, "quota_unavailable");
	} finally { if (previous === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = previous; }
});

test("independent limiter instances use one atomic Redis quota", async () => {
	const real = globalThis.fetch;
	process.env.UPSTASH_REDIS_REST_URL = "https://quota.example.test"; process.env.UPSTASH_REDIS_REST_TOKEN = "synthetic";
	const used = new Map(), bodies = [];
	globalThis.fetch = async (_url, init) => {
		const command = JSON.parse(init.body); bodies.push(command);
		const key = command[3], count = used.get(key) || 0;
		const allowed = count < Number(command[5]); if (allowed) used.set(key, count + 1);
		return new Response(JSON.stringify({ result: allowed ? 1 : 0 }));
	};
	try {
		const other = await import("../api/_per-caller.js?instance=other");
		const req = { headers: { "x-forwarded-for": "192.0.2.45" } };
		assert.equal(await allowCall("distributed", req, 1), true); assert.equal(await other.allowCall("distributed", req, 1), false);
		assert.ok(bodies.every((b) => b[0] === "EVAL" && !JSON.stringify(b).includes("192.0.2.45")));
	} finally { globalThis.fetch = real; delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN; }
});

test("Upstash added from Vercel's Storage tab is read under its KV_REST_API_* names", async () => {
	const real = globalThis.fetch;
	process.env.KV_REST_API_URL = "https://kv.example.test"; process.env.KV_REST_API_TOKEN = "synthetic"; process.env.KV_REST_API_READ_ONLY_TOKEN = "read-only";
	const seen = [];
	globalThis.fetch = async (url, init) => { seen.push([url, init.headers.Authorization]); return new Response(JSON.stringify({ result: 1 })); };
	try {
		const req = { headers: { "x-forwarded-for": "192.0.2.77" } };
		assert.equal(await allowCall("kv-names", req, 5), true);
		assert.deepEqual(seen, [["https://kv.example.test", "Bearer synthetic"]]);
	} finally { globalThis.fetch = real; delete process.env.KV_REST_API_URL; delete process.env.KV_REST_API_TOKEN; delete process.env.KV_REST_API_READ_ONLY_TOKEN; }
});

test("each feature has its own shared daily pool, so one used up leaves the others working", async () => {
	const real = globalThis.fetch;
	process.env.UPSTASH_REDIS_REST_URL = "https://quota.example.test"; process.env.UPSTASH_REDIS_REST_TOKEN = "synthetic"; process.env.SHARED_API_DAILY_LIMIT = "10";
	const used = new Map();
	// Acts out the script: refused when the caller's or the pool's count is full.
	globalThis.fetch = async (_url, init) => {
		const [, , , mine, pool, perDay, poolMax] = JSON.parse(init.body);
		const ok = (used.get(mine) || 0) < Number(perDay) && (used.get(pool) || 0) < Number(poolMax);
		if (ok) { used.set(mine, (used.get(mine) || 0) + 1); used.set(pool, (used.get(pool) || 0) + 1); }
		return new Response(JSON.stringify({ result: ok ? 1 : 0 }));
	};
	try {
		// Many callers (many addresses) use up the summaries' pool...
		for (let i = 1; i <= 3; i++) await allowCall("summarize", { headers: { "x-forwarded-for": `198.51.100.${i}` } }, 150);
		assert.equal(await allowCall("summarize", { headers: { "x-forwarded-for": "203.0.113.9" } }, 150), false);
		// ...and the moods and Surprise Me still answer.
		assert.equal(await allowCall("feelings", { headers: { "x-forwarded-for": "203.0.113.9" } }, 150), true);
		assert.equal(await allowCall("surprise", { headers: { "x-forwarded-for": "203.0.113.9" } }, 150), true);
	} finally { globalThis.fetch = real; delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN; delete process.env.SHARED_API_DAILY_LIMIT; }
});

test("the shared daily ceiling is the total, split between the features", () => {
	// One pool for each, but together no more than the ceiling: 1000 a day unless set.
	const total = 1000;
	const sum = Object.keys(POOL_SHARE).reduce((n, name) => n + poolLimit(name, total), 0);
	assert.ok(sum <= total, `the pools add up to ${sum}`);
	assert.equal(poolLimit("summarize", total), 350);
	assert.equal(poolLimit("marker", total), 50);
	assert.equal(poolLimit("something-new", total), 50, "a feature not listed gets a small share");
	assert.equal(poolLimit("chat", total), 350, "Orbit's, apart from the rest");
	assert.equal(poolLimit("marker", 3), 1, "never none at all");
	for (const name of ["feelings", "firecrawl", "marker", "share", "summarize", "surprise", "transcript"]) assert.ok(name in POOL_SHARE, name);
});

test("Orbit's count starts again on every even hour, the others' at midnight UTC", () => {
	const at = Date.UTC(2027, 0, 1, 7, 50);
	assert.deepEqual(slotOf("chat", at), { id: "2027-01-01T06", end: Date.UTC(2027, 0, 1, 8) });
	assert.equal(slotOf("chat", Date.UTC(2027, 0, 1, 8)).id, "2027-01-01T08");
	assert.deepEqual(slotOf("summarize", at), { id: "2027-01-01", end: Date.UTC(2027, 0, 2) });
});

test("everyone's Orbit messages count in Google's day, from midnight Pacific time", () => {
	// 4 PM in the Philippines in winter, 3 PM in summer time.
	assert.deepEqual(poolSlot("chat", Date.UTC(2027, 0, 1, 7, 50)), { id: "2026-12-31", end: Date.UTC(2027, 0, 1, 8) });
	assert.deepEqual(poolSlot("chat", Date.UTC(2027, 6, 1, 7)), { id: "2027-07-01", end: Date.UTC(2027, 6, 2, 7) });
	assert.deepEqual(poolSlot("summarize", Date.UTC(2027, 0, 1, 7, 50)), slotOf("summarize", Date.UTC(2027, 0, 1, 7, 50)));
});

test("Orbit says when to come back: the next two hours for one person, Google's next day for everyone", async (t) => {
	const real = globalThis.fetch;
	process.env.UPSTASH_REDIS_REST_URL = "https://quota.example.test"; process.env.UPSTASH_REDIS_REST_TOKEN = "synthetic";
	t.mock.method(Date, "now", () => Date.UTC(2027, 0, 1, 9));
	let result = 0;
	globalThis.fetch = async () => new Response(JSON.stringify({ result }));
	const ask = async () => { const r = { setHeader() {}, status() { return this; }, json(b) { this.body = b; } }; assert.equal(await checkQuota("chat", { headers: {} }, r, 100, "me"), false); return r.body; };
	try {
		assert.deepEqual(await ask(), { error: "used_up", retryAfter: 3600 });
		result = -1;
		assert.deepEqual(await ask(), { error: "used_up", retryAfter: 23 * 3600 });
	} finally { globalThis.fetch = real; delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN; }
});
