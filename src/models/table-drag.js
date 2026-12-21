// What a mouse drag across a table's cells picks. It starts as words picked
// in one cell; once it reaches another cell straight up or down it picks that
// whole column, and once it also goes sideways into another column it picks the
// whole table. Used by views/editor/table-drag-select.js.

/**
 * What to pick for a drag from cell `from` to cell `to`, each { left, right }
 * (the grid columns a cell covers, right not included, as TableMap gives them)
 * with `same` true while the pointer is still in the cell it started in.
 * @returns {"words" | "column" | "table"}
 */
export function dragPick(from, to, same) {
	if (same || !from || !to) return "words";
	const inColumn = to.left >= from.left && to.right <= from.right;
	return inColumn ? "column" : "table";
}
