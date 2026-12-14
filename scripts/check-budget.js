// Performance budget: fails the build when what every visit downloads before
// the app can start (the scripts and styles index.html asks for) grows past
// its limit. Sizes are gzip, as the browser receives them.
//
// The limits leave a little room over today's sizes. When one is hit, look at
// `npm run analyze` (dist/stats.html) first: a big library may belong in a
// chunk of its own that loads when it's needed (see views/editor/lazy-editor.js).
// Raise a limit only on purpose.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const KB = 1024;
const BUDGET = {
	script: 340 * KB, // the app's code that runs before the first card shows
	style: 72 * KB, // the app's styles (raised from 70 for the liquid glass look, base/glass.css)
};

const dist = process.argv[2] || "dist";
const html = readFileSync(join(dist, "index.html"), "utf8");
// Only the app's own files (the Google sign-in script is someone else's, and async).
const first = [...html.matchAll(/<(script|link)\b[^>]*?(?:src|href)="(\/build\/[^"]+\.(js|css))"[^>]*>/g)].map((m) => ({
	file: m[2],
	kind: m[3] === "js" ? "script" : "style",
}));

const totals = { script: 0, style: 0 };
const rows = [];
for (const { file, kind } of first) {
	const size = gzipSync(readFileSync(join(dist, file)), { level: 9 }).length;
	totals[kind] += size;
	rows.push(`  ${(size / KB).toFixed(1).padStart(7)} KB  ${file}`);
}

const kb = (n) => `${(n / KB).toFixed(1)} KB`;
const over = Object.keys(BUDGET).filter((k) => totals[k] > BUDGET[k]);
console.log(`check-budget: first load (gzip)\n${rows.join("\n")}`);
for (const k of Object.keys(BUDGET)) console.log(`  ${k}: ${kb(totals[k])} of ${kb(BUDGET[k])}`);
if (!totals.script) {
	console.error("check-budget: found no app script in index.html");
	process.exit(1);
}
if (over.length) {
	console.error(`check-budget: over budget: ${over.map((k) => `${k} ${kb(totals[k])} > ${kb(BUDGET[k])}`).join(", ")}`);
	console.error("check-budget: run `npm run analyze` and open dist/stats.html to see what grew.");
	process.exit(1);
}
