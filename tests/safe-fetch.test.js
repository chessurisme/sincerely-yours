// The server fetches pages people name (api/article.js, api/firecrawl.js), so it
// must never be pointed at the network it runs in. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { privateAddress, safeUrl } from "../api/_safe-fetch.js";

test("safe fetch: every way of writing an inside address is turned away", () => {
	const inside = [
		"127.0.0.1",
		"10.1.2.3",
		"169.254.169.254", // the cloud's metadata address
		"::1",
		"::ffff:127.0.0.1",
		"::ffff:7f00:1",
		"::ffff:169.254.169.254",
		"::ffff:0:a9fe:a9fe", // IPv4-translated (SIIT): 169.254.169.254 again
		"64:ff9b::a9fe:a9fe",
		"2002:7f00:1::",
		"::127.0.0.1",
		"fd00::1",
		"fe80::1",
		"not an address",
	];
	for (const ip of inside) assert.equal(privateAddress(ip), true, ip);
	for (const ip of ["8.8.8.8", "2606:4700:4700::1111"]) assert.equal(privateAddress(ip), false, ip);
});

test("safe fetch: odd spellings of the machine itself, other schemes and passwords are refused", async () => {
	for (const url of ["http://0x7f000001/", "http://2130706433/", "http://127.1/", "http://0177.0.0.1/", "http://[::ffff:127.0.0.1]/", "http://localhost./", "http://LOCALHOST/", "http://foo.localhost/", "http://printer.local/", "http://db.internal/", "gopher://example.com/", "file:///etc/passwd", "http://u:p@example.com/"]) {
		assert.equal(await safeUrl(url), null, url);
	}
});
