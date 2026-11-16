import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fetchWithDeadline } from "../src/services/request.js";

test("request deadlines cover a stalled response body, not just headers", async () => {
	const server = createServer((_request, response) => { response.writeHead(200); response.write("headers arrived, body never ends"); });
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	try {
		const response = await fetchWithDeadline(`http://127.0.0.1:${server.address().port}`, {}, 150);
		await assert.rejects(response.text(), (error) => ["AbortError", "TimeoutError"].includes(error.name));
	} finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
});
