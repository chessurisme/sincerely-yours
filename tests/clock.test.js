// A device whose clock runs far ahead (2099) once wrote delete markers that
// beat every later edit, on every device, for good. Deletes are now stamped
// by the server's time, and a marker later than that is pulled back to it.
// Run with `npm test`.
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { resetServerTime, setServerTime, trustedNow } from "../src/models/clock.js";
import { capMarks } from "../src/models/merge-guard.js";

const at = (iso) => Date.parse(iso);

test("clock: a device clock far from the server's follows the server", () => {
	resetServerTime();
	const device = at("2099-01-01T00:00:00.000Z");
	setServerTime(at("2026-12-01T10:00:00.000Z"), device, device);
	assert.equal(new Date(trustedNow(device + 5000)).toISOString(), "2026-12-01T10:00:05.000Z");
	resetServerTime();
});

test("clock: a few seconds apart (the Date header's whole seconds, the trip) is no correction", () => {
	resetServerTime();
	const device = at("2026-12-01T10:00:00.400Z");
	setServerTime(at("2026-12-01T10:00:00.000Z"), device - 300, device);
	assert.equal(trustedNow(device), device);
	assert.equal(trustedNow(123), 123, "no server time yet: the device's own");
});

test("capMarks: a delete marker past the limit is pulled back, and its Trash entry with it", () => {
	const limit = at("2026-12-01T10:01:00.000Z");
	const far = "2099-01-01T00:00:00.000Z";
	const fine = "2026-11-30T09:00:00.000Z";
	const note = (id) => ({ id, body: "", createdAt: fine, updatedAt: fine });
	const out = capMarks({ deleted: { a: far, b: fine }, trash: [{ trashedAt: far, note: note("a") }, { trashedAt: fine, note: note("b") }] }, limit);
	assert.deepEqual(out.deleted, { a: "2026-12-01T10:01:00.000Z", b: fine });
	assert.equal(out.trash[0].trashedAt, "2026-12-01T10:01:00.000Z", "the entry still matches its marker");
	assert.equal(out.trash[1].trashedAt, fine);
	const same = { deleted: { b: fine }, trash: [] };
	assert.equal(capMarks(same, limit).deleted, same.deleted, "nothing past the limit: the same objects back");
});
