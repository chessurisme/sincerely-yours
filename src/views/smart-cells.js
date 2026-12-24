// How a smart table's cells look (models/smart-table.js has the rules):
// chips for selects, links, emails and phones, a box for a checkbox, a
// friendly date, a formatted number, files as chips and pictures as
// pictures. The editor draws these over its cells (views/editor/smart-table-decorations.js)
// and cards and the reader draw a saved table with them (utils/markdown.js:
// drawSmartTable), so both look the same.
import { calculate, checkboxText, dateLabel, formatNumber, isChecked, LINK_TYPES, moneyParts, isEmail, isPhone, readDate, readNumber, readPicks, urlHref } from "../models/smart-table.js";

const svg = (paths) =>
	`<svg class="sm-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

/** Each column type's icon (Lucide, ISC license). */
export const TYPE_ICONS = {
	text: svg('<path d="M17 6.1H3"/><path d="M21 12.1H3"/><path d="M15.1 18H3"/>'),
	number: svg('<line x1="4" x2="20" y1="9" y2="9"/><line x1="4" x2="20" y1="15" y2="15"/><line x1="10" x2="8" y1="3" y2="21"/><line x1="16" x2="14" y1="3" y2="21"/>'),
	file: svg('<path d="m16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551"/>'),
	select: svg('<circle cx="12" cy="12" r="10"/><path d="m16 10-4 4-4-4"/>'),
	multi: svg('<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>'),
	date: svg('<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>'),
	checkbox: svg('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 12 2 2 4-4"/>'),
	url: svg('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
	email: svg('<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>'),
	phone: svg(
		'<path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/>',
	),
};
const FILE_ICON = svg('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>');
const TICK = svg('<path d="M20 6 9 17l-5-5"/>');

function el(doc, tag, className, text) {
	const node = doc.createElement(tag);
	if (className) node.className = className;
	if (text != null) node.textContent = text;
	return node;
}

/** A chip: rounded words in an option's color. */
export function chipEl(doc, text, color = "default", icon = "") {
	const chip = el(doc, "span", "sm-chip");
	chip.dataset.color = color || "default";
	if (icon) chip.insertAdjacentHTML("afterbegin", icon);
	chip.append(el(doc, "span", "sm-chip__text", text));
	return chip;
}

const colorOf = (col, name) => (col.options || []).find((o) => o.name.toLowerCase() === String(name).trim().toLowerCase())?.color || "default";

/**
 * What a cell shows: an element, or null where the words show as typed.
 * `files` are a file cell's pieces: [{ image: true, src, name } | { name, href }].
 * `links`: whether URLs, emails and phones are real links (cards and the
 * reader) or only chips (the editor, where a tap edits them).
 */
export function cellDisplay(doc, col, text, { files = [], links = false } = {}) {
	const t = String(text ?? "").trim();
	const wrap = (...kids) => {
		const box = el(doc, "span", "sm-show");
		box.append(...kids);
		return box;
	};
	switch (col.type) {
		case "number": {
			if (!t) return null;
			const n = readNumber(t);
			if (!Number.isFinite(n)) return null;
			// Money lines up like a ledger: the sign at the cell's edge, the amount at the right.
			const money = moneyParts(n, col);
			if (!money) return wrap(el(doc, "span", "sm-num", formatNumber(n, col)));
			const box = el(doc, "span", `sm-num sm-money${money.first ? "" : " sm-money--after"}`);
			box.setAttribute("aria-label", formatNumber(n, col));
			const sign = el(doc, "span", "sm-money__sign", money.sign);
			const amount = el(doc, "span", "sm-money__amount", money.amount);
			sign.setAttribute("aria-hidden", "true");
			amount.setAttribute("aria-hidden", "true");
			box.append(...(money.first ? [sign, amount] : [amount, sign]));
			return wrap(box);
		}
		case "select":
			return wrap(...(t ? [chipEl(doc, t, colorOf(col, t))] : []));
		case "multi":
			return wrap(...readPicks(t).map((name) => chipEl(doc, name, colorOf(col, name))));
		case "date":
			return wrap(...(t ? [el(doc, "span", readDate(t) ? "sm-date" : "sm-date sm-date--odd", dateLabel(t))] : []));
		case "checkbox": {
			const box = el(doc, "span", "sm-check");
			box.setAttribute("role", "img");
			box.setAttribute("aria-label", isChecked(t) ? "Checked" : "Not checked");
			box.dataset.checked = String(isChecked(t));
			box.innerHTML = TICK;
			return wrap(box);
		}
		case "file":
			return wrap(
				...files.map((f) => {
					if (f.image) {
						const img = el(doc, "img", "sm-pic");
						img.src = f.src;
						img.alt = f.name || "";
						img.loading = "lazy";
						return img;
					}
					const chip = chipEl(doc, f.name || "File", "default", FILE_ICON);
					// A file kept with the note opens in the file viewer (controllers/attachments.js: attachmentClick).
					const id = links && /^#file-(.+)$/.exec(f.href || "")?.[1];
					if (id) {
						chip.dataset.download = id;
						chip.setAttribute("role", "button");
						chip.tabIndex = 0;
					}
					return chip;
				}),
			);
		case "url":
		case "email":
		case "phone": {
			if (!t) return null;
			const fits = col.type === "email" ? isEmail(t) : col.type === "phone" ? isPhone(t) : true;
			const chip = chipEl(doc, t, fits ? "default" : "red", TYPE_ICONS[col.type]);
			if (!links || !fits) return wrap(chip);
			const a = el(doc, "a", "sm-link");
			a.href = col.type === "email" ? `mailto:${t}` : col.type === "phone" ? `tel:${t.replace(/[^\d+]/g, "")}` : urlHref(t);
			if (col.type === "url") {
				a.target = "_blank";
				a.rel = "noopener noreferrer";
			}
			a.append(chip);
			return wrap(a);
		}
		default:
			return null;
	}
}

/** A Calculate name's initials: "SUM" is "S", "NOT EMPTY" is "NE". */
export const calcInitials = (name) =>
	String(name)
		.split(/\s+/)
		.filter(Boolean)
		.map((w) => w[0])
		.join("");

/** A Calculate cell's words: "SUM" small and gray, then the value. */
export function calcEl(doc, col, texts) {
	const result = calculate(col, texts);
	const box = el(doc, "span", "sm-calc");
	if (!result) return box;
	// Both names: a narrow column shows the initials ("S 10" for "SUM 10", "NE" for
	// "NOT EMPTY"), chosen by a container query in the CSS, so nothing is measured.
	const name = el(doc, "span", "sm-calc__name");
	name.append(el(doc, "span", "sm-calc__full", result.short), el(doc, "span", "sm-calc__initials", calcInitials(result.short)));
	box.title = `${result.short} ${result.value}`;
	box.append(name, " ", el(doc, "span", "sm-calc__value", result.value));
	return box;
}

/** A header's type icon. */
export function typeIconEl(doc, type, icon = "") {
	const span = el(doc, "span", "sm-type");
	span.setAttribute("aria-hidden", "true");
	// A column's own icon: a Lucide name is drawn by views/icons/lucide-set.js, an emoji as it is.
	if (icon && /^[a-z0-9-]+$/.test(icon)) {
		span.classList.add("sm-type--own");
		span.dataset.lucide = icon;
	} else if (icon) {
		span.classList.add("sm-type--own", "sm-type--emoji");
		span.textContent = icon;
	} else span.innerHTML = TYPE_ICONS[type] || TYPE_ICONS.text;
	return span;
}

/** A rendered file cell's pieces: its pictures and its links. */
function filesIn(cell) {
	const out = [];
	for (const node of cell.querySelectorAll("img, a[href]")) {
		if (node.tagName === "IMG") out.push({ image: true, src: node.getAttribute("src"), name: node.getAttribute("alt") || "" });
		else out.push({ name: node.textContent.trim(), href: node.getAttribute("href") });
	}
	return out;
}

/**
 * Each row's cells with the grid column each starts in: merged cells (rowspan,
 * colspan) push the cells after them along, so a cell's place in its row isn't its column.
 */
function gridCells(rows) {
	const taken = [];
	return rows.map((tr, r) => {
		const out = [];
		let c = 0;
		for (const cell of tr.cells) {
			while (taken[r]?.[c]) c++;
			out.push({ cell, c });
			for (let y = r; y < r + (cell.rowSpan || 1); y++) for (let x = c; x < c + (cell.colSpan || 1); x++) (taken[y] ||= [])[x] = true;
			c += cell.colSpan || 1;
		}
		return out;
	});
}

/**
 * Draws a saved smart table (cards and the reader): type icons on its header,
 * each cell as its type shows it, and the Calculate row under it.
 */
export function drawSmartTable(table, smart, editableIndex = null) {
	const doc = table.ownerDocument;
	const rows = Array.from(table.rows);
	if (!rows.length || !table.tHead) return;
	table.classList.add("table--smart");
	if (smart.icons) table.classList.add("table--smart-icons");
	const cols = smart.cols;
	const grid = gridCells(rows);
	const headings = [];
	grid[0].forEach(({ cell: th, c }) => {
		const col = cols[c] || { type: "text" };
		headings[c] = th.textContent.trim();
		th.dataset.type = col.type;
		if (smart.icons) th.prepend(typeIconEl(doc, col.type, col.icon));
	});
	const texts = cols.map(() => []);
	grid.slice(1).forEach((line, row) => {
		// A merged cell takes its leftmost column's type and counts once, there.
		const rowName = line.find(({ c }) => cols[c]?.type !== "checkbox")?.cell.textContent.trim();
		line.forEach(({ cell, c }) => {
			const col = cols[c] || { type: "text" };
			const text = cell.textContent;
			texts[c]?.push(text);
			cell.dataset.type = col.type;
			if (LINK_TYPES.includes(col.type) && cell.hasAttribute("data-markdown-cell")) return;
			if (col.type === "checkbox" && editableIndex !== null) {
				const box = el(doc, "input", "sm-checkbox");
				box.type = "checkbox";
				box.defaultChecked = isChecked(text);
				box.dataset.smartCheckbox = `${editableIndex}:${row}:${c}`;
				const label = headings[c] || `Checkbox column ${c + 1}`;
				box.setAttribute("aria-label", `${label} for ${rowName || `row ${row + 1}`}`);
				const shown = el(doc, "span", "sm-show");
				shown.append(box);
				cell.replaceChildren(shown);
				return;
			}
			const shown = cellDisplay(doc, col, text, { files: col.type === "file" ? filesIn(cell) : [], links: true });
			if (shown) cell.replaceChildren(shown);
		});
	});
	if (!cols.some((col) => col.calc)) return;
	const foot = doc.createElement("tfoot");
	const tr = doc.createElement("tr");
	cols.forEach((col, c) => {
		const td = doc.createElement("td");
		td.className = "sm-foot";
		td.append(calcEl(doc, col, texts[c] || []));
		tr.append(td);
	});
	foot.append(tr);
	table.append(foot);
}

export function refreshCheckboxCalculation(box, index, column) {
	const table = box.closest("table");
	const cell = table?.tFoot?.rows[0]?.cells[index];
	if (!cell || !column.calc) return;
	const inputs = table.querySelectorAll(`input[data-smart-checkbox$=":${index}"]`);
	cell.replaceChildren(calcEl(table.ownerDocument, column, Array.from(inputs, (input) => checkboxText(input.defaultChecked))));
}
