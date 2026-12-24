// Keep the established MVC dependency direction explicit as files move.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

async function files(root) {
	const entries = await readdir(root, { withFileTypes: true });
	return (await Promise.all(entries.map((entry) => entry.isDirectory() ? files(path.join(root, entry.name)) : entry.name.endsWith(".js") ? [path.join(root, entry.name)] : []))).flat();
}

test("models stay independent of presentation and I/O services; views do not import controllers", async () => {
	for (const layer of ["models", "views", "services", "controllers"]) for (const file of await files(`src/${layer}`)) {
		const source = await readFile(file, "utf8");
		const imports = [...source.matchAll(/(?:from\s*|import\s*\()(["'])([^"']+)\1/g)].map((match) => match[2]);
		for (const name of imports) {
			const target = path.normalize(path.join(path.dirname(file), name));
			assert.ok(!target.startsWith("src/controllers") || layer === "controllers", `${file} imports ${name}`);
			if (layer === "models") assert.ok(!/^src\/(views|services)\//.test(target), `${file} imports ${name}`);
			if (layer === "services") assert.ok(!target.startsWith("src/views/"), `${file} imports ${name}`);
		}
		const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
		if (layer === "models") assert.doesNotMatch(code, /\b(?:document|window)\s*\./, file);
		if (layer === "views") assert.doesNotMatch(code, /\b(?:fetch|indexedDB\.open|db\.(?:setSetting|putNote|putFile))\s*\(/, file);
		if (layer === "controllers") assert.doesNotMatch(code, /\bdb\.putNotes?\s*\(/, `${file}: use a durable note command with its edit base`);
	}
});

// A missing name on `import * as x` is only undefined, found when it is called:
// inside a try, pictures were quietly left out of share links that way.
test("everything used from an `import * as` of our own files is there", async () => {
	for (const file of [...await files("src"), ...await files("api")]) {
		const source = await readFile(file, "utf8");
		const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
		for (const [, name, , from] of source.matchAll(/import \* as (\w+) from (["'])(\.[^"']+)\2/g)) {
			const target = await readFile(path.join(path.dirname(file), from), "utf8").catch(() => "");
			if (!target || /export \*/.test(target)) continue;
			const there = new Set([...target.matchAll(/export (?:async )?(?:function\*?|const|let|class) (\w+)/g)].map((m) => m[1]));
			for (const [, list] of target.matchAll(/export \{([^}]*)\}/g)) for (const part of list.split(",")) there.add(part.trim().split(/\s+as\s+/).pop());
			for (const [, used] of code.matchAll(new RegExp(`(?<![\\w.$/-])${name}\\.(\\w+)`, "g"))) assert.ok(there.has(used), `${file}: ${name}.${used} is not in ${from}`);
		}
	}
});

// Files that need each other can't be read, moved or loaded one at a time. What two of
// them share goes in a file of its own, or the lower one is handed what it needs.
test("no import loops", async () => {
	const all = await files("src");
	const uses = new Map(await Promise.all(all.map(async (file) => {
		const source = (await readFile(file, "utf8")).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
		const names = [...source.matchAll(/^\s*(?:import|export)\s+(?:[^"';]*?\sfrom\s+)?["'](\.[^"'?]+)/gm)].map((m) => m[1]);
		return [file, names.map((name) => path.normalize(path.join(path.dirname(file), name)))];
	})));
	const done = new Set();
	const visit = (file, way) => {
		if (way.includes(file)) assert.fail(`Import loop: ${[...way.slice(way.indexOf(file)), file].join(" → ")}`);
		if (done.has(file)) return;
		for (const next of uses.get(file) || []) visit(next, [...way, file]);
		done.add(file);
	};
	for (const file of all) visit(file, []);
});
