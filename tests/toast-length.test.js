// A toast is short. Anything longer is a sheet with a button (docs/wiki/styles.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { TOAST_MAX, asSheet } from "../src/utils/long-message.js";

const src = new URL("../src/", import.meta.url);
const scripts = readdirSync(src, { recursive: true }).map(String).filter((name) => name.endsWith(".js"));

test("the app's own toasts are short enough to read", () => {
	const long = [];
	for (const name of scripts) {
		readFileSync(new URL(name.replaceAll("\\", "/"), src), "utf8").split("\n").forEach((line, i) => {
			const at = line.search(/\btoast\(/);
			if (at === -1) return;
			for (const [, a, b] of line.slice(at).matchAll(/"([^"]*)"|`([^`]*)`/g)) {
				const words = (a ?? b).replace(/\$\{[^}]*\}/g, "00");
				if (words.length > TOAST_MAX) long.push(`${name}:${i + 1} ${words}`);
			}
		});
	}
	assert.deepEqual(long, [], "use tell() from views/components/sheet.js, or fewer words");
});

test("a long message's first sentence is its title", () => {
	assert.deepEqual(asSheet("It stopped partway. The rest is still here."), { title: "It stopped partway", text: "The rest is still here." });
	assert.deepEqual(asSheet("one long line with no end"), { title: "Just so you know", text: "one long line with no end" });
});
