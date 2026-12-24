// What a cell's words become when they move to a column of another kind, so a copied
// table reads right wherever it lands. Plain rules, no DOM; the pasting itself is
// views/editor/table-clipboard.js.
import { convertText, dateLabel, formatNumber, isChecked, optionName, optionsFrom, readDate, readNumber, readTypedDate } from "./smart-table.js";

/** A smart cell's words as the person sees them: "$1,200.00", "Dec 2, 2026", "Yes". For a plain table, or another app. */
export function shownText(col, text) {
	const t = String(text ?? "").trim();
	if (!t || !col) return t;
	if (col.type === "number") {
		const n = readNumber(t);
		return Number.isFinite(n) ? formatNumber(n, col) : t;
	}
	if (col.type === "date") return readDate(t) ? dateLabel(t) : t;
	if (col.type === "checkbox") return isChecked(t) ? "Yes" : "No";
	return t;
}

/**
 * The words for a cell going from column `from` (null: a plain table's) to column
 * `to` (null: a plain table's). Null when they can stay just as they are, with
 * their bold, links and pictures.
 */
export function movedText(text, from, to) {
	const source = from?.type || "text";
	const target = to?.type || "text";
	if (source === target && (from || target === "text")) return null;
	if (target === "text" || target === "file") return ["number", "date", "checkbox"].includes(source) ? shownText(from, text) : null;
	const t = String(text ?? "").trim();
	if (target === "date") return readDate(t) || readTypedDate(t) || t;
	return convertText(t, source, target);
}

/** A select column's options once `texts` are pasted in it; a new one keeps the color it had in the table it came from. */
export function pastedOptions(to, texts, from) {
	const colors = new Map((from?.options || []).map((o) => [o.name.toLowerCase(), o.color]));
	const had = new Set((to.options || []).map((o) => o.name.toLowerCase()));
	return optionsFrom(texts, to.type === "multi", to.options || []).map((o) => {
		const key = optionName(o.name).toLowerCase();
		return had.has(key) || !colors.has(key) ? o : { ...o, color: colors.get(key) };
	});
}

/**
 * Cells copied as words alone, tabs between them (a spreadsheet, or an app that
 * drops the rest): rows of words, or null when it isn't a grid. A spreadsheet
 * puts quotes around a cell with a line break in it.
 */
export function readTabbed(text) {
	const src = String(text ?? "").replace(/\r\n?/g, "\n").replace(/\n$/, "");
	if (!src.includes("\t")) return null;
	const rows = [[]];
	const cell = /(?:"((?:[^"]|"")*)"(?=[\t\n]|$)|([^\t\n]*))([\t\n]|$)/y;
	while (cell.lastIndex <= src.length) {
		const m = cell.exec(src);
		if (!m) return null;
		rows.at(-1).push(m[1] != null ? m[1].replace(/""/g, '"') : m[2]);
		if (!m[3]) break;
		if (m[3] === "\n") rows.push([]);
	}
	return rows.length && rows.every((r) => r.length === rows[0].length) ? rows : null;
}

/** Rows of words with tabs between them, quoted where a cell has a tab, a quote at its start or a line break. */
export function writeTabbed(rows) {
	return rows.map((row) => row.map((t) => (/[\t\n]|^"/.test(t) ? `"${t.replace(/"/g, '""')}"` : t)).join("\t")).join("\n");
}
