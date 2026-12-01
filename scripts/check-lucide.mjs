// Keeps Lucide updates from breaking saved notes or the app's own icons.
// The steps are in docs/lucide-updates.md. In short:
//
//   node scripts/check-lucide.mjs --save /tmp/lucide-before.json   (before updating)
//   npm install lucide@latest @lucide/lab@latest
//   node scripts/check-lucide.mjs --update /tmp/lucide-before.json (after)
//   node scripts/check-lucide.mjs                                  (check; npm test runs it too)
//
// Notes keep icons by name (callouts, canvas icons). src/config/lucide-names.txt
// is every name the app has ever offered; a name an update drops keeps its old
// drawing in src/config/lucide-retired.json, so it still draws. The app also
// has hand-copied drawings (index.html's #i-… sprite, src/views/icons/lucide.js):
// the check lists those that differ from the installed Lucide, and --fix-copies
// copies the new drawings in.
import { readFileSync, writeFileSync } from "node:fs";
import { installedIcons } from "./lucide-names.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const write = (path, text) => writeFileSync(new URL(path, root), text);
const NAMES = "src/config/lucide-names.txt";
const RETIRED = "src/config/lucide-retired.json";

const clean = (node) => node.map(([tag, attrs]) => [tag, Object.fromEntries(Object.entries(attrs).filter(([k]) => k !== "key").sort(([a], [b]) => a.localeCompare(b)))]);
const same = (a, b) => JSON.stringify(clean(a)) === JSON.stringify(clean(b));

/** The elements of an SVG's inside as [tag, attrs] pairs. */
function readSVG(inner) {
	return [...inner.matchAll(/<([a-z]+)\b([^>]*?)\/?>/g)].map(([, tag, raw]) => [tag, Object.fromEntries([...raw.matchAll(/([a-zA-Z][\w-]*)="([^"]*)"/g)].map(([, k, v]) => [k, v]))]);
}
const writeSVG = (node, indent = "") => clean(node).map(([tag, attrs]) => `${indent}<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(" ")} />`);

/** The hand-copied drawings: { where, name, node, at: [start, end] of the inside in its file }. */
function copies() {
	const out = [];
	const html = read("index.html");
	for (const m of html.matchAll(/<symbol id="i-([a-z0-9-]+)" viewBox="0 0 24 24">([\s\S]*?)<\/symbol>/g)) {
		const start = m.index + m[0].indexOf(">") + 1;
		out.push({ file: "index.html", name: m[1], node: readSVG(m[2]), at: [start, start + m[2].length], inner: m[2] });
	}
	const js = read("src/views/icons/lucide.js");
	for (const m of js.matchAll(/export const (\w+)Icon = svg\(\s*'([^']*)'\s*,?\s*\)/g)) {
		const name = m[1].replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/(?<=[a-z])(?=\d)/g, "-").toLowerCase();
		const start = m.index + m[0].indexOf("'") + 1;
		out.push({ file: "src/views/icons/lucide.js", name, node: readSVG(m[2]), at: [start, start + m[2].length], inner: m[2] });
	}
	return out;
}

const args = process.argv.slice(2);
const { names, nodes } = await installedIcons();

if (args[0] === "--save") {
	// Before an update: every drawing as it is now, to keep any that go away.
	write(args[1], JSON.stringify(Object.fromEntries([...nodes].map(([n, node]) => [n, clean(node)]))));
	console.log(`Saved ${nodes.size} drawings to ${args[1]}. Now update lucide and @lucide/lab, then run --update ${args[1]}.`);
	process.exit(0);
}

const kept = new Set(read(NAMES).trim().split("\n"));
const retired = JSON.parse(read(RETIRED));

if (args[0] === "--update") {
	// After an update: names that went away keep their old drawings, and the
	// list of names grows by the new ones (it never shrinks).
	const before = JSON.parse(readFileSync(args[1], "utf8"));
	const gone = [...kept].filter((n) => !names.has(n) && !retired[n]);
	const lost = [];
	for (const n of gone) {
		if (before[n]) retired[n] = before[n];
		else lost.push(n);
	}
	write(RETIRED, JSON.stringify(Object.fromEntries(Object.entries(retired).sort(([a], [b]) => a.localeCompare(b))), null, "\t") + "\n");
	const added = [...names].filter((n) => !kept.has(n));
	write(NAMES, [...new Set([...kept, ...names])].sort().join("\n") + "\n");
	console.log(`${added.length} new icons. ${gone.length - lost.length} dropped names keep their old drawings${gone.length ? `: ${gone.join(", ")}` : ""}.`);
	if (lost.length) {
		console.error(`No old drawing for: ${lost.join(", ")}. Run --save before updating.`);
		process.exit(1);
	}
}

// The check: every name ever offered still draws.
const missing = [...read(NAMES).trim().split("\n")].filter((n) => !names.has(n) && !JSON.parse(read(RETIRED))[n]);
if (missing.length) {
	console.error(`These icon names no longer draw (notes may use them): ${missing.join(", ")}.\nSee docs/lucide-updates.md: run --update with the drawings saved before updating.`);
	process.exit(1);
}

// The hand-copied drawings against the installed Lucide.
const found = copies();
const differ = found.filter((c) => nodes.has(c.name) && !same(c.node, nodes.get(c.name)));
if (args.includes("--fix-copies") && differ.length) {
	for (const file of new Set(differ.map((c) => c.file))) {
		let text = read(file);
		// From the end, so earlier places stay where they were.
		for (const c of differ.filter((d) => d.file === file).sort((a, b) => b.at[0] - a.at[0])) {
			const indent = /\n(\t*)</.exec(c.inner)?.[1] ?? "\t\t\t\t";
			const inner = file.endsWith(".html") ? `\n${writeSVG(nodes.get(c.name), indent).join("\n")}\n${indent.slice(1)}` : writeSVG(nodes.get(c.name)).join("");
			text = text.slice(0, c.at[0]) + inner + text.slice(c.at[1]);
		}
		write(file, text);
	}
	console.log(`Copied the new drawing into ${differ.length} icons: ${differ.map((c) => c.name).join(", ")}.`);
} else if (differ.length) {
	console.log(`${differ.length} hand-copied icons differ from the installed Lucide (run with --fix-copies to update them): ${differ.map((c) => `${c.name} (${c.file})`).join(", ")}.`);
}
console.log(`Icons OK: ${names.size} in Lucide, ${Object.keys(JSON.parse(read(RETIRED))).length} kept from before, ${found.filter((c) => nodes.has(c.name)).length} hand-copied ones checked.`);
