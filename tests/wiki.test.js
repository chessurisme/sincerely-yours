// The wiki (docs/wiki/) and the map to it (agent.md). An AI reads agent.md in
// full on every task, so it stays short, and a page that names a file that is
// gone sends the next change to the wrong place.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const pages = readdirSync(new URL("docs/wiki/", root)).filter((f) => f.endsWith(".md"));
const map = read("agent.md");
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" })
	.trim().split("\n");

// Names a page may use for something that isn't a file here.
const ELSEWHERE = new Set(["backup.json", "index.json", "README.txt", "sincerely-yours-space.json",
	"sy-api-keys.json", "sy-api-seen.json"]);
const MAX_MAP_WORDS = 3500;

/** The file names in a page's code marks: `views/door.js`, `door.js: syncDoor`. */
function filesNamed(text) {
	const names = [];
	for (const [, code] of text.matchAll(/`([^`]+)`/g)) {
		const m = /^((?:[\w.-]+\/)*[\w-][\w.-]*\.(?:m?js|css|md|html|json|txt))(?=$|:|\s)/.exec(code.trim());
		if (m && !ELSEWHERE.has(m[1])) names.push(m[1]);
	}
	return names;
}

test("every wiki page is in agent.md's table, and every page there exists", () => {
	const listed = [...map.matchAll(/\]\(docs\/wiki\/([\w-]+\.md)\)/g)].map((m) => m[1]);
	assert.deepEqual([...listed].sort(), [...pages].sort());
});

test("every file the wiki and agent.md name is still in the repo", () => {
	const gone = [];
	for (const page of ["agent.md", ...pages.map((p) => `docs/wiki/${p}`)]) {
		for (const name of filesNamed(read(page))) {
			if (!files.some((f) => f === name || f.endsWith(`/${name}`))) gone.push(`${page}: ${name}`);
		}
	}
	assert.deepEqual(gone, [], "Fix the page, or its file's name, in the same commit");
});

test("agent.md stays short: details go in docs/wiki/", () => {
	const words = map.split(/\s+/).length;
	assert.ok(words <= MAX_MAP_WORDS, `agent.md is ${words} words, past ${MAX_MAP_WORDS}: move details to the wiki`);
});
