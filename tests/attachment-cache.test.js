import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/models/db.js";
import { urlFor, forget, trimAttachmentCache, attachmentCacheStats } from "../src/services/attachments.js";

test("concurrent file URL requests are coalesced and inactive resources are bounded", async () => {
	await db.wipe(); await db.putFile({ id: "shared", blob: new Blob(["data"]) });
	const urls = await Promise.all(Array.from({ length: 12 }, () => urlFor("shared")));
	assert.equal(new Set(urls).size, 1);
	const active = urls[0];
	for (let i = 0; i < 110; i++) { await db.putFile({ id: `cache-${i}`, blob: new Blob(["x"]) }); await urlFor(`cache-${i}`); }
	trimAttachmentCache(new Set([active]));
	assert.ok(attachmentCacheStats().urls <= 100); assert.equal(await urlFor("shared"), active);
	forget("shared");
});
