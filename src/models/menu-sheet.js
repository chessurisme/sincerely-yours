// How a menu's rows are laid out on the phone's sheet (views/components/menu-sheet.js):
// the few things done most go in a row of icons on top, and the rest under them in groups.
//
// An item says so itself: `quick` is its short name in the row of icons, and
// `spread` puts what is inside a ▸ row straight into the sheet, which has room for it.

/** The rows whose words have `query` in them, for a long list with a search box; heads and lines go while searching. */
export function sheetMatches(items, query) {
	const q = query.trim().toLowerCase();
	return q ? items.filter((i) => i !== "-" && !i.head && `${i.label} ${i.keys || ""}`.toLowerCase().includes(q)) : items;
}

/** { quick, rows }: `quick` holds the icons' items, `rows` the others with "-" between groups. */
export function sheetParts(items) {
	const quick = [];
	const rows = [];
	const take = (list) => {
		for (const item of list) {
			if (item !== "-" && item.spread && item.sub) {
				rows.push("-");
				take(item.sub);
				rows.push("-");
			} else if (item !== "-" && item.quick) quick.push(item);
			else rows.push(item);
		}
	};
	take(items);
	// What went up to the icons can leave two lines together, or one at an end.
	return { quick, rows: rows.filter((r, i) => r !== "-" || (rows.slice(0, i).some((x) => x !== "-") && rows[i + 1] !== undefined && rows[i + 1] !== "-")) };
}
