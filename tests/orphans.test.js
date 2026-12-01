import { test } from "node:test";
import assert from "node:assert/strict";
import { orphanPlan } from "../src/models/orphans.js";
test("a previously current old file gets a full orphan grace period", () => {
	const file = { id: "old", createdTime: "2020-01-01" };
	const first = orphanPlan([file], new Set(), {}, 100000000);
	assert.deepEqual(first.remove, []);
	assert.deepEqual(orphanPlan([file], new Set(), first.noticed, 100000000 + 86400001).remove, [file]);
	assert.deepEqual(orphanPlan([file], new Set(["old"]), first.noticed).noticed, {});
});
