// A table's merged cells and colors, kept on the `{: …}` line under a
// markdown table (models/markdown-schema.js writes it). Shared by the editor
// and the card renderer (utils/markdown.js):
//   `.merge-R-C-ROWS-COLS`  the cell at row R, column C covers ROWS x COLS
//   `.row-R-blue`           every cell in row R is blue
//   `.col-C-blue`           every cell in column C is blue (over a row's color)
//   `.cell-R-C-blue`        that one cell (over both)
//   `.w-C-180`              column C is 180px wide (dragged in the editor)
//   `.full`                 the table takes the page's whole width
//   `.alrow-R-center`       every cell in row R is centered (a column's own
//                           alignment is the Markdown `:---:`, over a row's)
//   `.al-R-C-right`         that one cell (over both)
// R and C count from 0 over the table's own rows; an all-empty header row
// (a table without one) isn't counted.

/** A table cell's colors (styles: [data-color] on th/td). */
export const TABLE_COLORS = ["gray", "orange", "yellow", "green", "blue", "purple", "pink"];

/** How a cell's words can sit. */
export const TABLE_ALIGNS = ["left", "center", "right"];

/**
 * `{: .header-col .pin-row}` under a table: its options (group 1), and a
 * smart table's column setup, `smart=<code>` (group 2, models/smart-table.js).
 */
export const TABLE_OPTIONS_RE = /^\{:\s*(?=\.|smart=)((?:\.[a-z0-9-]+\s*)*)(?:smart=([A-Za-z0-9.-]+)\s*)?\}$/;

// GFM needs a single source line per row. The comment marks cells that hold
// blocks, and the visible breaks also work in other Markdown readers.
const CELL_BLOCKS = "<!--sy-cell-->";
const CELL_ESCAPES = { "&": "&amp;", "<": "&lt;", "|": "&#124;", "\n": "<br />" };
const CELL_UNESCAPES = Object.fromEntries(Object.entries(CELL_ESCAPES).map(([key, value]) => [value, key]));

export function packTableCell(markdown) {
	return CELL_BLOCKS + markdown.replace(/[&<|\n]/g, (ch) => CELL_ESCAPES[ch]);
}

export function unpackTableCell(markdown) {
	return markdown.startsWith(CELL_BLOCKS)
		? markdown.slice(CELL_BLOCKS.length).replace(/&amp;|&lt;|&#124;|<br \/>/g, (mark) => CELL_UNESCAPES[mark])
		: null;
}

/** A table's merges and colors from its option names (`.merge-0-0-1-2`, `.row-1-blue`, …). */
export function readTableLayout(names) {
	const layout = { merges: [], rows: {}, cols: {}, cells: {}, widths: {}, full: false, rowAligns: {}, cellAligns: {} };
	for (const name of names) {
		let m = /^\.merge-(\d+)-(\d+)-(\d+)-(\d+)$/.exec(name);
		if (m) {
			const [r, c, h, w] = m.slice(1).map(Number);
			if (h >= 1 && w >= 1 && h * w > 1) layout.merges.push({ r, c, h, w });
			continue;
		}
		m = /^\.(row|col)-(\d+)-([a-z]+)$/.exec(name);
		if (m && TABLE_COLORS.includes(m[3])) {
			layout[m[1] === "row" ? "rows" : "cols"][m[2]] = m[3];
			continue;
		}
		m = /^\.w-(\d+)-(\d+)$/.exec(name);
		if (m && +m[2] >= 20 && +m[2] <= 4000) {
			layout.widths[m[1]] = +m[2];
			continue;
		}
		m = /^\.alrow-(\d+)-([a-z]+)$/.exec(name);
		if (m && TABLE_ALIGNS.includes(m[2])) {
			layout.rowAligns[m[1]] = m[2];
			continue;
		}
		m = /^\.al-(\d+)-(\d+)-([a-z]+)$/.exec(name);
		if (m && TABLE_ALIGNS.includes(m[3])) {
			layout.cellAligns[`${m[1]}-${m[2]}`] = m[3];
			continue;
		}
		if (name === ".full") {
			layout.full = true;
			continue;
		}
		m = /^\.cell-(\d+)-(\d+)-([a-z]+)$/.exec(name);
		if (m && TABLE_COLORS.includes(m[3])) layout.cells[`${m[1]}-${m[2]}`] = m[3];
	}
	return layout;
}

/** Whether a layout changes anything. */
export function hasTableLayout({ merges, rows, cols, cells, widths = {}, rowAligns = {}, cellAligns = {} }) {
	return [rows, cols, cells, widths, rowAligns, cellAligns].some((o) => Object.keys(o).length > 0) || merges.length > 0;
}

/**
 * Where the cell at (r, c) sits: its own alignment, else its column's (the
 * Markdown's, `colAlign`), else its row's; null for the table's usual left.
 */
export function layoutAlign({ rowAligns = {}, cellAligns = {} }, r, c, colAlign) {
	return cellAligns[`${r}-${c}`] || colAlign || rowAligns[r] || null;
}

/**
 * Lays the merges over a `height` x `width` grid: `owner[r][c]` is the merge
 * ({ r, c, h, w }) covering that spot, or null. Merges that run off the grid
 * are cut to fit; one that overlaps an earlier merge is dropped.
 */
export function mergeOwners({ merges }, height, width) {
	const owner = Array.from({ length: height }, () => Array(width).fill(null));
	for (const merge of merges) {
		const { r, c } = merge;
		if (r >= height || c >= width) continue;
		const h = Math.min(merge.h, height - r);
		const w = Math.min(merge.w, width - c);
		if (h * w < 2) continue;
		let free = true;
		for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (owner[y][x]) free = false;
		if (!free) continue;
		const span = { r, c, h, w };
		for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) owner[y][x] = span;
	}
	return owner;
}

/** The color of the cell at (r, c) covering h x w spots: its own, else its column's, else its row's. */
export function layoutColor({ rows, cols, cells }, r, c, h = 1, w = 1) {
	if (cells[`${r}-${c}`]) return cells[`${r}-${c}`];
	for (let x = c; x < c + w; x++) if (cols[x]) return cols[x];
	for (let y = r; y < r + h; y++) if (rows[y]) return rows[y];
	return null;
}
