// /api/firecrawl's GET (the credits left) answers only the app's own pages.
import assert from "node:assert/strict";
import { test } from "node:test";
import handler from "../api/firecrawl.js";

const answer = () => ({ headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });

test("firecrawl: a page whose address only starts like the app's is refused", async () => {
	for (const referer of ["https://sincerely-yours-murex.vercel.app.evil.example/", "https://sincerely-yours-murex.vercel.appx/", "http://localhost:80801/"]) {
		const res = answer();
		await handler({ method: "GET", headers: { referer } }, res);
		assert.equal(res.code, 403, referer);
	}
});

test("firecrawl: the app's own page gets past the address check", async () => {
	const res = answer();
	await handler({ method: "GET", headers: { referer: "https://sincerely-yours-murex.vercel.app/#/cards" } }, res);
	assert.notEqual(res.code, 403);
});
