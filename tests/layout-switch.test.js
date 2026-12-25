// The computer's layout starts at the same place in the CSS and the JS
// (src/views/media-queries.js: computer), and the phone's covers all the rest.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const COMPUTER = /export const computer = window\.matchMedia\("([^"]+)"\)/.exec(readFileSync("src/views/media-queries.js", "utf8"))[1];
const PHONE = "(max-width: 699.98px), (max-width: 1023.98px) and (hover: none), (max-width: 1023.98px) and (pointer: coarse)";

test("every switch between the two layouts is the same one", () => {
	let seen = 0;
	for (const file of readdirSync("src/styles", { recursive: true }).filter((f) => f.endsWith(".css"))) {
		for (const [, head] of readFileSync(`src/styles/${file}`, "utf8").matchAll(/@media ([^{]+?)\s*\{/g)) {
			if (!/102[34]/.test(head)) continue;
			const plain = head.replaceAll(/\((?:display-mode|prefers-reduced-motion): [a-z-]+\) and /g, "");
			assert.ok(plain === COMPUTER || plain === PHONE, `${file}: ${head}`);
			seen++;
		}
	}
	assert.ok(seen > 5);
	for (const file of readdirSync("src", { recursive: true }).filter((f) => f.endsWith(".js") && !f.endsWith("media-queries.js"))) {
		assert.doesNotMatch(readFileSync(`src/${file}`, "utf8"), /matchMedia\([^)]*102[34]/, `${file}: use computer from views/media-queries.js`);
	}
});
