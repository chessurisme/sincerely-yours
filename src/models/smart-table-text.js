// Smart tables read straight from a note's Markdown, with no editor: for the
// API and MCP (api/_api-core.js), where an AI reads a note and writes it back.
// It finds each table, says what its columns are, and keeps a smart table smart
// when the words come back without its `{: … smart=…}` line, or with columns
// added, taken away or moved. Pictures pasted in the text are long data: links;
// an AI gets `#picture-N` in their place and they are put back on the way in.
import { checkboxText, cleanColumn, decodeSmart, encodeSmart, guessType, isChecked, optionsFrom } from "./smart-table.js";
import { TABLE_OPTIONS_RE } from "../utils/table-layout.js";

const QUOTE_RE = /^(?:[ \t]*>[ \t]?)*/;
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/;
const RULE_CELL_RE = /^\s*:?-+:?\s*$/;

/** A row's cells: split on bars that aren't escaped, without the outer ones. */
function cellsOf(line) {
	let s = line.trim();
	if (s.startsWith("|")) s = s.slice(1);
	if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
	const out = [];
	let cur = "";
	for (let i = 0; i < s.length; i++) {
		if (s[i] === "\\" && i + 1 < s.length) {
			cur += s[i] + s[i + 1];
			i++;
		} else if (s[i] === "|") {
			out.push(cur);
			cur = "";
		} else cur += s[i];
	}
	out.push(cur);
	return out.map((c) => c.trim());
}

/** A cell's words as a person reads them: Markdown's escapes let go. */
export const cellWords = (cell) => String(cell || "").replace(/\\([!-/:-@[-`{-~])/g, "$1").trim();

const isRule = (body) => body.includes("-") && cellsOf(body).every((c) => RULE_CELL_RE.test(c));

/**
 * Every table in the Markdown, in order: { quote, start, end (its last row's
 * line), headers, rows, optionsAt (the `{: …}` line's index or -1), layout
 * (the line's other options), code (the smart setup's code or "") }.
 */
export function tablesIn(md) {
	const lines = String(md || "").split("\n");
	const out = [];
	let fence = "";
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const quote = QUOTE_RE.exec(line)[0];
		const body = line.slice(quote.length);
		const f = FENCE_RE.exec(body);
		if (fence) {
			if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = "";
			continue;
		}
		if (f) {
			fence = f[1];
			continue;
		}
		const next = lines[i + 1];
		if (!body.includes("|") || next == null) continue;
		const nextQuote = QUOTE_RE.exec(next)[0];
		if (nextQuote.replace(/\s/g, "") !== quote.replace(/\s/g, "") || !isRule(next.slice(nextQuote.length))) continue;
		const headers = cellsOf(body);
		const rows = [];
		let end = i + 1;
		while (end + 1 < lines.length) {
			const l = lines[end + 1];
			const q = QUOTE_RE.exec(l)[0];
			const b = l.slice(q.length);
			if (q.replace(/\s/g, "") !== quote.replace(/\s/g, "") || !b.includes("|") || !b.trim()) break;
			rows.push(cellsOf(b));
			end++;
		}
		// Its options: after blank lines (in the same quote), a `{: …}` line.
		let optionsAt = -1;
		let layout = "";
		let code = "";
		for (let j = end + 1; j < lines.length; j++) {
			const l = lines[j];
			const q = QUOTE_RE.exec(l)[0];
			const b = l.slice(q.length).trim();
			if (!b) continue;
			const m = TABLE_OPTIONS_RE.exec(b);
			if (m) {
				optionsAt = j;
				layout = m[1].trim();
				code = m[2] || "";
			}
			break;
		}
		out.push({ quote, start: i, end, headers, rows, optionsAt, layout, code });
		i = optionsAt >= 0 ? optionsAt : end;
	}
	return out;
}

const nameKey = (s) => cellWords(s).toLowerCase();

/** A column as an AI reads it: its name and type, with only what that type has. */
function columnOut(name, col) {
	const c = cleanColumn(col);
	return { name: cellWords(name), ...c, ...(c.options ? { options: c.options.map((o) => (o.color === "default" ? { name: o.name } : o)) } : {}) };
}

/** The smart tables in a note: [{ table (1 for the first table of any kind), columns }]. */
export function smartTablesOf(md) {
	const out = [];
	tablesIn(md).forEach((t, i) => {
		const setup = t.code && decodeSmart(t.code);
		if (setup) out.push({ table: i + 1, columns: t.headers.map((h, c) => columnOut(h, setup.cols[c] || { type: "text" })) });
	});
	return out;
}

/** A column for a type an AI asked for, or one guessed from its cells. */
function columnFor(texts, wanted) {
	if (wanted) {
		const col = cleanColumn(typeof wanted === "string" ? { type: wanted } : wanted);
		// Options it didn't list are taken from the cells, so a pick never shows blank.
		if (col.type === "select" || col.type === "multi") col.options = optionsFrom(texts, col.type === "multi", col.options);
		return col;
	}
	const type = guessType(texts);
	return { type };
}

/** A checkbox column's cells, written the way the app writes them (`\[x\]`). */
function checkboxCells(lines, t, cols) {
	t.rows.forEach((row, r) => {
		let changed = false;
		const cells = row.map((cell, c) => {
			if (!cols[c] || cols[c].type !== "checkbox") return cell;
			const want = checkboxText(isChecked(cellWords(cell))).replace(/\[/g, "\\[").replace(/\]/g, "\\]");
			if (cell === want) return cell;
			changed = true;
			return want;
		});
		if (changed) lines[t.start + 2 + r] = `${t.quote}| ${cells.join(" | ")} |`;
	});
}

/**
 * The new Markdown with its smart tables kept smart. `given` is what an AI
 * said about the tables ([{ table, columns } | { table, smart: false }],
 * `table` counting every table from 1): it wins. A table sent back without
 * its setup, or with columns added, dropped or moved, takes the setup of the
 * old note's smart table with the same column names; a new column gets a
 * type from its cells. Throws an Error that says what is wrong with `given`.
 */
export function keepSmartTables(oldMd, newMd, given = []) {
	const tables = tablesIn(newMd);
	if (!tables.length && !given.length) return newMd;
	const asked = new Map();
	for (const g of Array.isArray(given) ? given : []) {
		const n = g && Number(g.table);
		if (!Number.isInteger(n) || n < 1 || n > tables.length) throw new Error(`There is no table ${g && g.table} in the content: it has ${tables.length}.`);
		if (g.smart !== false && !Array.isArray(g.columns)) throw new Error(`Table ${n}: send columns (one per column, in order), or smart: false.`);
		if (g.smart !== false && g.columns.length !== tables[n - 1].headers.length) throw new Error(`Table ${n} has ${tables[n - 1].headers.length} columns, but ${g.columns.length} were described.`);
		asked.set(n, g);
	}
	// The old note's smart columns by name, table by table.
	const before = tablesIn(oldMd)
		.map((t) => ({ t, setup: t.code && decodeSmart(t.code) }))
		.filter((x) => x.setup)
		.map(({ t, setup }) => ({ icons: setup.icons, byName: new Map(t.headers.map((h, c) => [nameKey(h), setup.cols[c] || { type: "text" }])) }));
	const lines = String(newMd).split("\n");
	const inserts = [];
	tables.forEach((t, i) => {
		const ask = asked.get(i + 1);
		const columnTexts = (c) => t.rows.map((row) => cellWords(row[c]));
		const had = t.code ? decodeSmart(t.code) : null;
		let setup = null;
		if (ask && ask.smart === false) setup = null;
		else if (ask) setup = { icons: had ? had.icons : true, cols: ask.columns.map((col, c) => columnFor(columnTexts(c), col || "text")) };
		else if (had && had.cols.length === t.headers.length) setup = had;
		else {
			// Sent back with no setup (or one that no longer fits): the old table whose names match best.
			const keys = t.headers.map(nameKey);
			let best = null;
			let score = 0;
			for (const b of before) {
				const s = keys.filter((k) => b.byName.has(k)).length;
				if (s > score) [best, score] = [b, s];
			}
			if (!best && had) best = { icons: had.icons, byName: new Map() };
			if (best && (had || score >= Math.max(1, Math.ceil(keys.length / 2)))) setup = { icons: best.icons, cols: keys.map((k, c) => best.byName.get(k) || columnFor(columnTexts(c))) };
		}
		if (setup) checkboxCells(lines, t, setup.cols);
		const code = setup ? encodeSmart(setup) : "";
		if (code === t.code) return;
		const options = [t.layout, code ? `smart=${code}` : ""].filter(Boolean).join(" ");
		if (t.optionsAt >= 0) lines[t.optionsAt] = options ? `${t.quote}{: ${options}}` : t.quote.trimEnd();
		else if (options) inserts.push({ after: t.end, text: [t.quote.trimEnd(), `${t.quote}{: ${options}}`] });
	});
	for (const { after, text } of inserts.reverse()) lines.splice(after + 1, 0, ...text);
	return lines.join("\n");
}

// ── Pictures pasted in the text ───────────────────────────────────────────

const PICTURE_RE = /!\[[^\]\n]*\]\((data:image\/[^)\s]+)/g;
const PLACE_RE = /(!?)\[([^\]\n]*)\]\(#picture-(\d+)((?:\s+"[^"]*")?)\)/g;

/** The pictures kept in the text as data: links, in order. */
export const picturesIn = (md) => [...String(md || "").matchAll(PICTURE_RE)].map((m) => m[1]);

/** The text with each pasted picture's data: link as `#picture-N` (1 first). */
export function withPicturePlaces(md) {
	let n = 0;
	return String(md || "").replace(PICTURE_RE, (all, url) => all.slice(0, -url.length) + `#picture-${++n}`);
}

/**
 * The text with `#picture-N` back as the old note's pictures. Throws an Error
 * naming a place that the old note has no picture for.
 */
export function withPicturesBack(oldMd, md) {
	const pics = picturesIn(oldMd);
	return String(md || "").replace(PLACE_RE, (all, bang, alt, n, title) => {
		const url = pics[Number(n) - 1];
		if (!url) throw new Error(`#picture-${n} isn't a picture on this card: it has ${pics.length}.`);
		return `![${alt}](${url}${title})`;
	});
}
