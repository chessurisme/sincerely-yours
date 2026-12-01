// Makes src/config/lucide-tags.txt: a line for each Lucide icon, its name and
// then only the words it is tagged with (what the icon finders search besides
// the name). Lucide's own tags.json also has icons we don't ship, and tags that
// repeat the name, so those are dropped; plain text packs smaller than JSON. Run it after updating `lucide`
// (step 5 of docs/lucide-updates.md):
//
//   npm pack lucide-static@<the same version as lucide> && tar -xzf lucide-static-*.tgz package/tags.json
//   node scripts/make-icon-tags.mjs package/tags.json
import { readFileSync, writeFileSync } from "node:fs";
import { icons } from "lucide";

const source = process.argv[2];
if (!source) {
	console.error("Usage: node scripts/make-icon-tags.mjs path/to/lucide-static/tags.json");
	process.exit(1);
}

// The same kebab-case names the app uses (src/views/icons/lucide-set.js).
const kebab = (name) =>
	name
		.replace(/([a-z0-9])([A-Z])/g, "$1-$2")
		.replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
		.replace(/(?<=[a-zA-Z])(?<!\dx)(?=\d)/g, "-")
		.toLowerCase();

const shipped = new Set(Object.keys(icons).map(kebab));
const tags = JSON.parse(readFileSync(source, "utf8"));
const lines = [];
for (const name of Object.keys(tags).sort()) {
	if (!shipped.has(name)) continue;
	const own = new Set(name.split("-"));
	const words = new Set();
	for (const tag of tags[name]) {
		for (const w of String(tag).toLowerCase().split(/[^a-z0-9]+/)) {
			if (w.length > 1 && !own.has(w) && !name.includes(w)) words.add(w);
		}
	}
	if (words.size) lines.push(`${name} ${[...words].join(" ")}`);
}
writeFileSync(new URL("../src/config/lucide-tags.txt", import.meta.url), lines.join("\n") + "\n");
console.log(`${lines.length} of ${shipped.size} icons have tags.`);
