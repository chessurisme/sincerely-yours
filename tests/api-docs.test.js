// docs/api.md is what people and their AI agents are told. These facts went out of
// date there before, so each is checked against the code that decides it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { OLD_TOOLS_END } from "../api/mcp.js";
import { BOARD_SIZE, MAX_FILES_PER_CARD } from "../src/models/api-ops.js";
import { CARD_TYPES, NOTE_TYPES } from "../src/models/card-types.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const docs = read("../docs/api.md");
const [guide, llm] = docs.split("\n# LLM Instructions\n");

test("the API docs name every MCP tool that is listed, in the guide and the LLM block", () => {
	const listed = read("../api/mcp.js").split("\nconst TOOLS = [")[1].split("\n];")[0];
	const names = [...listed.matchAll(/^\t\tname: "(\w+)"|^\toldTool\("(\w+)"\)/gm)].map((m) => m[1] || m[2]);
	assert.ok(names.length > 5, "the tools were found in api/mcp.js");
	const table = guide.split("\n## Tools\n")[1].split("\n### ")[0];
	assert.deepEqual([...table.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]).sort(), [...names].sort());
	for (const name of names) assert.ok(llm.includes(`\`${name}\``), `the LLM block names ${name}`);
	assert.ok(llm.includes(OLD_TOOLS_END), "the LLM block says when the old names stop");
});

test("the API docs list every card type", () => {
	const list = guide.split("The full list is ")[1].split("\n")[0];
	for (const type of [...CARD_TYPES, ...NOTE_TYPES]) assert.ok(list.includes(`\`${type}\``), type);
});

test("the API docs give the real limits, in the guide and the LLM block", () => {
	for (const part of [guide, llm]) {
		assert.match(part, new RegExp(`[Uu]p to ${BOARD_SIZE} (pinned )?cards`));
		assert.match(part, new RegExp(`up to ${MAX_FILES_PER_CARD} files`, "i"));
		assert.doesNotMatch(part, /Shelf(?! show as)/, "the Shelf is gone from the app");
	}
});

test("every link inside the API docs goes to a heading", () => {
	const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
	const ids = new Set([...docs.matchAll(/^#{1,3} (.+)$/gm)].map((m) => slug(m[1])));
	for (const [, id] of docs.matchAll(/\]\(#([\w-]+)\)/g)) if (!/^(new-)?file-|^picture-/.test(id)) assert.ok(ids.has(id), `#${id}`);
});
