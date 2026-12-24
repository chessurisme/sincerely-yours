// Sorting an Index: its words, its menu, and doing it.
import { sortOf, SORTS } from "../models/index-rules.js";
import { rememberIndexes, sortIndex } from "../models/indexes.js";
import { toast } from "../views/components/sheet.js";
import { changed } from "./index-parts.js";

const SORT_NAMES = { manual: "My order", added: "Date added", modified: "Date modified", name: "Name", type: "Type" };
const DIR_NAMES = { added: ["Oldest first", "Newest first"], modified: ["Oldest first", "Newest first"], name: ["A to Z", "Z to A"], type: ["A to Z", "Z to A"] };

/** The sort in a few words, for the line under the name: "Newest first", "Name, A to Z", "My order". */
export function sortWords(index) {
	const { by, dir } = sortOf(index);
	if (by === "manual") return "My order";
	const way = DIR_NAMES[by][dir === "asc" ? 0 : 1];
	return by === "added" ? way : `${SORT_NAMES[by]}, ${way}`;
}

/** The Sort ▸ menu: the orders, then which way they go (in the "…" of the Index and of each section). */
export function sortItems(index) {
	const cur = sortOf(index);
	const items = [{ head: "Sort by" }, ...Object.keys(SORTS).map((k) => ({ id: `sort:by:${k}`, label: SORT_NAMES[k], checked: cur.by === k }))];
	if (cur.by !== "manual") {
		const [up, down] = DIR_NAMES[cur.by];
		items.push("-", { id: "sort:dir:asc", label: up, checked: cur.dir === "asc" }, { id: "sort:dir:desc", label: down, checked: cur.dir === "desc" });
	}
	return items;
}

export async function applySort(index, id) {
	const cur = sortOf(index);
	const [, what, value] = id.split(":");
	const next = what === "by" ? { by: value, dir: value === cur.by ? cur.dir : SORTS[value] } : { by: cur.by, dir: value };
	rememberIndexes([index.id], "sort");
	await sortIndex(index.id, next);
	changed();
	if (next.by === "manual" && cur.by !== "manual") toast("My order: hold a card or section, then drag it");
}
