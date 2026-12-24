// What the table menus list, for a row, a column or cells.
import { addRowBefore, CellSelection, deleteCellSelection, deleteTable, mergeCells, setCellAttr, splitCell, toggleHeader } from "prosemirror-tables";
import { tableHeaders } from "../../models/markdown-schema.js";
import { TABLE_COLORS } from "../../utils/table-layout.js";
import { toast } from "../components/sheet.js";
import { colItems, tableItems } from "./smart-table-menu.js";
import { sortRows, tableAt } from "./smart-table-cells.js";
import { alignCenterIcon, alignLeftIcon, alignRightIcon, arrowDownIcon, arrowDownWideNarrowIcon, arrowLeftIcon, arrowRightIcon, arrowUpIcon, arrowUpNarrowWideIcon, circleXIcon, clipboardPasteIcon, copyIcon, dollarSignIcon, ellipsisIcon, paintRollerIcon, panelLeftIcon, panelTopIcon, pinIcon, plusIcon, sheetIcon, sigmaIcon, smileIcon, tableCellsMergeIcon, tableCellsSplitIcon, trashIcon } from "../icons/lucide.js";
import { deleteColumns, deleteRows, duplicateColumns, duplicateRows, insertColumn, insertRowBelow, nodes, sortColumns } from "./table-edits.js";

const PASTE_KEYS = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘V" : "Ctrl+V";

/**
 * The menus' Paste: what was copied goes into the picked cells, as Ctrl+V
 * would put it (a copied table fills the cells, Markdown is read as Markdown).
 * The browser asks once before it lets the page read what was copied.
 */
async function pasteClipboard(view) {
	let text = "";
	let html = "";
	try {
		if (navigator.clipboard?.read) {
			for (const item of await navigator.clipboard.read()) {
				if (!html && item.types.includes("text/html")) html = await (await item.getType("text/html")).text();
				if (!text && item.types.includes("text/plain")) text = await (await item.getType("text/plain")).text();
			}
		} else text = await navigator.clipboard.readText();
	} catch {
		try {
			text = await navigator.clipboard.readText();
		} catch {
			toast(`The browser kept what you copied to itself. Press ${PASTE_KEYS} to paste.`);
			return;
		}
	}
	if (!text && !html) {
		toast("There's nothing copied to paste.");
		return;
	}
	view.focus();
	// Sent as a real paste, so every paste rule (tables, Markdown, pictures' cells) has its say.
	const data = new DataTransfer();
	if (text) data.setData("text/plain", text);
	if (html) data.setData("text/html", html);
	const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
	if (event.clipboardData) view.dom.dispatchEvent(event);
	else if (html) view.pasteHTML(html);
	else view.pasteText(text);
}

const COLOR_NAMES = { gray: "Gray", orange: "Orange", yellow: "Yellow", green: "Green", blue: "Blue", purple: "Purple", pink: "Pink" };

/** The rows of a table menu: `kind` is "row", "col" or "cell", `target` the table, row and column it is for. */
export function menuItems(view, kind, target) {
	const { state } = view;
	const t = tableAt(state.doc, target.tablePos);
	const { headerRow, headerCol } = t ? tableHeaders(t.table) : {};
	const setPin = (key) => (s, dispatch) => {
		const at = target.tablePos;
		const table = s.doc.nodeAt(at);
		if (table && table.type === nodes.table) dispatch(s.tr.setNodeMarkup(at, null, { ...table.attrs, [key]: !table.attrs[key] }));
		return true;
	};
	const color = { label: "Color", icon: paintRollerIcon, submenu: () => colorSub(view) };
	// Where the words sit in the picked cells, a whole row or column, or one cell.
	const align = { label: "Align", keys: "left center right alignment", icon: alignLeftIcon, submenu: () => alignSub(view) };
	const { tablePos, row: rowAt, col: colAt } = target;
	const smart = !!t?.table.attrs.smart;
	const smartIcons = { format: dollarSignIcon, smart: sheetIcon, calc: sigmaIcon, icon: smileIcon };
	const paste = { label: "Paste", keys: "clipboard insert", icon: clipboardPasteIcon, shortcut: PASTE_KEYS, run: () => void pasteClipboard(view) };
	const clear = { label: "Clear contents", keys: "empty erase", icon: circleXIcon, command: deleteCellSelection };
	// A short list first, in small groups; the rest one step in (docs/wiki/design-laws.md).
	const insert = (...items) => (items.length > 1 ? { label: "Insert", keys: "add new", icon: plusIcon, folds: true, submenu: () => ({ title: "Insert", items }) } : { ...items[0], run: items[0].command });
	const more = (...items) => ({ label: "More", icon: ellipsisIcon, folds: true, submenu: () => ({ title: "More", items, wide: true }) });
	const duplicate = (run) => ({ label: "Duplicate", keys: "copy", icon: copyIcon, shortcut: "Ctrl+D", run });
	const pin = (label, key) => ({ label, keys: "sticky freeze", icon: pinIcon, toggle: !!t.table.attrs[key], command: setPin(key) });
	// The end of every menu, under one line: turning the table smart or plain, then
	// the deletes together, so none is met by surprise among the other actions.
	const end = (...deletes) => [...tableItems(view, tablePos, smartIcons), ...deletes.filter(Boolean), { label: "Delete table", keys: "remove", icon: trashIcon, danger: true, run: deleteTable }];
	const remove = (label, run) => ({ label, keys: "remove", icon: trashIcon, run });
	// A smart table names its columns in its header row: it stays, on top.
	const smartHead = smart && rowAt === 0;
	const insertAbove = { label: "Insert above", keys: "add new row", icon: arrowUpIcon, command: addRowBefore };
	const insertBelow = { label: "Insert below", keys: "add new row", icon: arrowDownIcon, command: insertRowBelow };
	if (kind === "row") {
		const sort = (dir) => () => {
			const problem = sortColumns(view, tablePos, rowAt, dir);
			if (problem) toast(problem);
		};
		return grouped(
			[paste, insert(...(smartHead ? [] : [insertAbove]), insertBelow), duplicate(duplicateRows)],
			[
				color,
				sortItem("Sort columns by this row", sort),
				align,
				more(
					...(smart ? [] : [{ label: "Header row", icon: panelTopIcon, toggle: headerRow, command: toggleHeader("row") }]),
					...(headerRow ? [pin("Pin header row", "pinRow")] : []),
					clear,
				),
			],
			end(!smartHead && remove("Delete row", deleteRows)),
		);
	}
	if (kind === "col") {
		const col = colItems(view, tablePos, colAt, smartIcons);
		return grouped(
			[
				paste,
				insert(
					{ label: "Insert left", keys: "add new column", icon: arrowLeftIcon, command: insertColumn(-1) },
					{ label: "Insert right", keys: "add new column", icon: arrowRightIcon, command: insertColumn(1) },
				),
				duplicate(duplicateColumns),
			],
			col.first,
			[
				color,
				sortItem("Sort rows by this column", (dir) => () => void sortRows(view, tablePos, colAt, dir)),
				align,
				more(
					...col.more,
					{ label: "Header column", icon: panelLeftIcon, toggle: headerCol, command: toggleHeader("column") },
					...(headerCol ? [pin("Pin header column", "pinCol")] : []),
					clear,
				),
			],
			end(remove("Delete column", deleteColumns)),
		);
	}
	const { sel } = target;
	const rows = sel ? sel.bottom - sel.top : 1;
	const cols = sel ? sel.right - sel.left : 1;
	// Whole columns picked: a delete is for them, not for every row they cross.
	const wholeCols = !!t && rows === t.map.height && cols < t.map.width && rows > 1;
	return grouped(
		[paste, insert(...(smartHead ? [] : [insertAbove]), insertBelow), { ...clear, run: clear.command }],
		[
			color,
			align,
			...(!smart && mergeCells(state) ? [{ label: "Merge cells", icon: tableCellsMergeIcon, run: mergeCells }] : []),
			...(splitCell(state) ? [{ label: "Unmerge cells", keys: "split", icon: tableCellsSplitIcon, run: splitCell }] : []),
		],
		end(wholeCols ? remove(cols > 1 ? "Delete columns" : "Delete column", deleteColumns) : !smartHead && remove(rows > 1 ? "Delete rows" : "Delete row", deleteRows)),
	);
}

/** The groups as one list, a line between each two; an empty group leaves no line. */
function grouped(...groups) {
	return groups
		.filter((group) => group.length)
		.flatMap((group, g) => group.map((item, i) => (g && !i ? { ...item, divided: true } : item)));
}

/** The Sort row: a list of its two directions. `run(dir)` gives the action. */
function sortItem(title, run) {
	return {
		label: "Sort",
		keys: "order ascending descending a-z z-a 1-9",
		icon: arrowUpNarrowWideIcon,
		submenu: () => ({
			title,
			items: [
				{ label: "Ascending", end: "A → Z", icon: arrowUpNarrowWideIcon, run: run(1) },
				{ label: "Descending", end: "Z → A", icon: arrowDownWideNarrowIcon, run: run(-1) },
			],
		}),
	};
}

/** The Color list: the selected cells' background. */
function colorSub(view) {
	const { state } = view;
	const current = new Set();
	if (state.selection instanceof CellSelection) state.selection.forEachCell((cell) => current.add(cell.attrs.background || null));
	const only = current.size === 1 ? [...current][0] : undefined;
	return {
		title: "Background",
		items: [null, ...TABLE_COLORS].map((name) => ({
			label: name ? COLOR_NAMES[name] : "Default",
			icon: `<span class="pm-table-swatch"${name ? ` data-color="${name}"` : ""}></span>`,
			checked: only === name,
			command: setCellAttr("background", name),
		})),
	};
}

/** A plain table column's alignment (kept as `:---:` in the Markdown). */
function alignSub(view) {
	const { state } = view;
	const current = new Set();
	if (state.selection instanceof CellSelection) state.selection.forEachCell((cell) => current.add(cell.attrs.align || "left"));
	const only = current.size === 1 ? [...current][0] : undefined;
	return {
		title: "Align",
		items: [
			["left", "Left", alignLeftIcon],
			["center", "Center", alignCenterIcon],
			["right", "Right", alignRightIcon],
		].map(([value, label, icon]) => ({ label, icon, checked: only === value, command: setCellAttr("align", value) })),
	};
}
