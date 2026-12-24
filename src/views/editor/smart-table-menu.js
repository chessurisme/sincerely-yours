// What a smart table adds to the table menus (views/editor/table-menu-items.js).
import { calcGroups, cleanIcon, currencies, currencyName, currencySymbol, DECIMALS, NUMBER_FORMATS, SMART_TYPES } from "../../models/smart-table.js";
import { recentCurrencies, rememberCurrency } from "../../models/recent-currencies.js";
import { openIconPicker } from "./icon-picker.js";
import { TYPE_ICONS } from "../smart-cells.js";
import { cellRef, columnsOf, nodes, setColumn, setType, tableAt, toggleSmart } from "./smart-table-cells.js";

/** The column menu's smart items: `first` (Type, Number format, Calculate), and `more`, for its More list. */
export function colItems(view, tablePos, c, icons) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t || !t.table.attrs.smart) return { first: [], more: [] };
	const col = columnsOf(t)[c];
	// The column's own icon, picked like a callout's: any Lucide icon or an emoji.
	const pickIcon = () => {
		const head = cellRef(t, 0, c);
		const anchor = view.nodeDOM(head.pos);
		if (!(anchor instanceof Element)) return;
		openIconPicker(
			anchor,
			col.icon || "",
			(icon) => {
				const now = tableAt(view.state.doc, tablePos);
				if (!now) return;
				setColumn(view, tablePos, c, { ...columnsOf(now)[c], icon: cleanIcon(icon) || undefined });
				// An icon picked shows: the table's Column icons go on.
				const table = view.state.doc.nodeAt(tablePos);
				if (table && !table.attrs.icons) view.dispatch(view.state.tr.setNodeMarkup(tablePos, null, { ...table.attrs, icons: true }));
				view.focus();
			},
			() => {},
			// Only icons and emoji: the callout presets are no use on a column.
			{ presets: false },
		);
	};
	const more = [
		{
			label: "Icon",
			keys: "emoji symbol picture header",
			icon: icons.icon,
			run: pickIcon,
		},
		...(col.icon ? [{ label: "Reset icon", keys: "type default remove", icon: TYPE_ICONS[col.type], run: () => setColumn(view, tablePos, c, { ...col, icon: undefined }) }] : []),
		{ label: "Column icons", keys: "icons header type", icon: TYPE_ICONS.text, toggle: t.table.attrs.icons, command: tableSwitch(tablePos, "icons") },
	];
	const items = [
		{
			label: "Type",
			keys: "kind number select date checkbox file url email phone",
			icon: TYPE_ICONS[col.type],
			submenu: () => ({
				title: "Type",
				items: SMART_TYPES.map((type) => ({ label: type.label, icon: TYPE_ICONS[type.id], checked: col.type === type.id, run: () => setType(view, tablePos, c, type.id) })),
			}),
		},
	];
	const calculate = {
		label: "Calculate",
		keys: "sum count average percent total",
		icon: icons.calc,
		submenu: () => ({
			title: "Calculate",
			items: [
				{ label: "None", checked: !col.calc, run: () => setColumn(view, tablePos, c, { ...col, calc: undefined }) },
				...calcGroups(col.type).flatMap((g) => [
					{ rule: true, label: g.label },
					...g.items.map((k) => ({ label: k.label, keys: k.help, checked: col.calc === k.id, run: () => setColumn(view, tablePos, c, { ...col, calc: k.id }) })),
				]),
			],
		}),
	};
	const recent = recentCurrencies();
	// Its sign beside its code ("₱ PHP"); a currency with no sign shows its code alone.
	const currencyItem = (code) => ({
		label: currencyName(code),
		end: [currencySymbol(code), code].filter(Boolean).join("  "),
		keys: `${code} ${currencySymbol(code)}`,
		checked: col.format === "currency" && col.currency === code,
		run: () => {
			rememberCurrency(code);
			setColumn(view, tablePos, c, { ...col, format: "currency", currency: code });
		},
	});
	if (col.type === "number") {
		items.push({
			label: "Number format",
			keys: "currency percent commas money decimals digits places",
			icon: icons.format,
			submenu: () => ({
				title: "Number format",
				items: [
					...NUMBER_FORMATS.filter((f) => f.id !== "currency").map((f) => ({
						label: f.label,
						checked: (col.format || "plain") === f.id,
						run: () => setColumn(view, tablePos, c, { ...col, format: f.id, currency: undefined }),
					})),
					{ rule: true, label: "Decimal places" },
					...DECIMALS.map((d) => ({ label: d == null ? "No limit" : String(d), keys: "decimals digits places", checked: (col.decimals ?? null) === d, run: () => setColumn(view, tablePos, c, { ...col, decimals: d ?? undefined }) })),
					// The two picked last first, then every currency (those two not again).
					...(recent.length ? [{ rule: true, label: "Recent" }, ...recent.map(currencyItem)] : []),
					{ rule: true, label: "Currency" },
					...currencies()
						.filter((code) => !recent.includes(code))
						.map(currencyItem),
				],
				search: "Search formats…",
				wide: true,
			}),
		});
	}
	items.push(calculate);
	return { first: items, more };
}

/** A switch on the table at tablePos: flips its `key` attribute. */
function tableSwitch(tablePos, key) {
	return (state, dispatch) => {
		const table = state.doc.nodeAt(tablePos);
		if (table && table.type === nodes.table) dispatch(state.tr.setNodeMarkup(tablePos, null, { ...table.attrs, [key]: !table.attrs[key] }));
		return true;
	};
}

/** Convert to smart / plain, at the end of every table menu. */
export function tableItems(view, tablePos, icons) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t) return [];
	const smart = !!t.table.attrs.smart;
	return [{ label: smart ? "Convert to plain" : "Convert to smart", keys: "turn into table database typed columns", icon: icons.smart, run: () => toggleSmart(view, tablePos) }];
}
