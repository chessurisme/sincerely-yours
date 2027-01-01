// Fails the build if the service worker lists a file that isn't in dist/. One
// missing precache entry makes the whole install fail, silently, and the app
// loses offline with nothing to show for it.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dist = process.argv[2] || "dist";
const sw = readFileSync(join(dist, "sw.js"), "utf8");
const urls = [...sw.matchAll(/"url":\s*"([^"]+)"/g)].map((m) => m[1]);

if (!urls.length) {
	console.error("check-precache: no precache entries found in sw.js");
	process.exit(1);
}
const missing = urls.filter((u) => !existsSync(join(dist, u)));
if (missing.length) {
	console.error(`check-precache: the service worker would fail to install, these aren't in ${dist}/:`);
	missing.forEach((u) => console.error(`  ${u}`));
	process.exit(1);
}
// The on-device AIs (Same Space's, Whisper) must never be precached: every update would download it again.
const ai = urls.filter((u) => /^space\/|(?:ai|whisper)-worker-|\.onnx$|\.wasm$/.test(u));
if (ai.length) {
	console.error("check-precache: an on-device AI is in the precache, every user would download it on every update:");
	ai.forEach((u) => console.error(`  ${u}`));
	process.exit(1);
}
console.log(`check-precache: all ${urls.length} entries are in ${dist}/`);
