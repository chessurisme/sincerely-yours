// Lucide updates (docs/lucide-updates.md): every icon name a note may use
// still draws, from the installed Lucide or the drawings kept from before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installedIcons } from "../scripts/lucide-names.mjs";

test("lucide: every icon name the app has offered still draws", async () => {
	const { names } = await installedIcons();
	const retired = JSON.parse(readFileSync("src/config/lucide-retired.json", "utf8"));
	const ever = readFileSync("src/config/lucide-names.txt", "utf8").trim().split("\n");
	const missing = ever.filter((n) => !names.has(n) && !retired[n]);
	assert.deepEqual(missing, [], "Run scripts/check-lucide.mjs --update with the drawings saved before updating (docs/lucide-updates.md)");
	for (const [name, node] of Object.entries(retired)) assert.ok(Array.isArray(node) && node.length, `${name} keeps a drawing`);
});
