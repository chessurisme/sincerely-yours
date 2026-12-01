// ADA: every picture, button and form field in the pages' markup has a name a
// screen reader can say. Pictures need alt (alt="" for one that only
// decorates); buttons need words, aria-label, aria-labelledby or title;
// fields need a <label>, aria-label or aria-labelledby. What scripts draw is
// checked in the browser by axe (tests/e2e/app.spec.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const PAGES = ["index.html", "privacy.html", "api-docs.html"];
const attr = (tag, name) => {
	const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"));
	return m ? (m[2] ?? m[3]) : null;
};
const has = (tag, name) => new RegExp(`\\s${name}(\\s|=|>|/)`, "i").test(tag);
const text = (html) => html.replace(/<svg[\s\S]*?<\/svg\s*>/gi, "").replace(/<[^>]+>/g, "").replace(/&[a-z#0-9]+;/gi, "x").trim();
const where = (html, i) => `line ${html.slice(0, i).split("\n").length}`;

async function pages() {
	return Promise.all(PAGES.map(async (file) => [file, (await readFile(file, "utf8")).replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, " "))]));
}

test("ADA: every picture has alt text (empty only when it decorates)", async () => {
	const missing = [];
	for (const [file, html] of await pages())
		for (const m of html.matchAll(/<img\b[^>]*>/gi)) if (attr(m[0], "alt") === null) missing.push(`${file} ${where(html, m.index)}: ${m[0].slice(0, 80)}`);
	assert.deepEqual(missing, []);
});

test("ADA: every button has a name", async () => {
	const missing = [];
	for (const [file, html] of await pages())
		for (const m of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
			const open = `<button${m[1]}>`;
			if (attr(open, "aria-hidden") === "true") continue;
			const named = text(m[2]) || attr(open, "aria-label") || attr(open, "aria-labelledby") || attr(open, "title");
			if (!named) missing.push(`${file} ${where(html, m.index)}: ${open.slice(0, 90)}`);
		}
	assert.deepEqual(missing, []);
});

test("ADA: every form field has a label", async () => {
	const missing = [];
	for (const [file, html] of await pages()) {
		const labelled = new Set([...html.matchAll(/<label\b[^>]*\sfor\s*=\s*"([^"]+)"/gi)].map((m) => m[1]));
		// Fields inside a <label>…</label> are labelled by it.
		const wrapped = [...html.matchAll(/<label\b[^>]*>[\s\S]*?<\/label>/gi)].map((m) => [m.index, m.index + m[0].length]);
		for (const m of html.matchAll(/<(input|select|textarea)\b[^>]*>/gi)) {
			const tag = m[0];
			const type = (attr(tag, "type") || "").toLowerCase();
			if (type === "hidden" || attr(tag, "aria-hidden") === "true" || has(tag, "hidden")) continue;
			const id = attr(tag, "id");
			const ok = (id && labelled.has(id)) || attr(tag, "aria-label") || attr(tag, "aria-labelledby") || attr(tag, "title") || wrapped.some(([a, b]) => m.index > a && m.index < b);
			if (!ok) missing.push(`${file} ${where(html, m.index)}: ${tag.slice(0, 90)}`);
		}
	}
	assert.deepEqual(missing, []);
});
