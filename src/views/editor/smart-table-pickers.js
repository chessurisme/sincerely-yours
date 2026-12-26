// The panels a smart cell opens: options, a calendar, files, Calculate. Fixed on
// <body>, like the table menus.
import { report } from "../../models/problems.js";
import { TextSelection } from "prosemirror-state";
import { schema } from "../../models/markdown-schema.js";
import { calcGroups, checkboxText, dateLabel, isChecked, nextOptionColor, OPTION_COLORS, optionName, PICKED_TYPES, readDate, readPicks, readTypedDate } from "../../models/smart-table.js";
import { fileToDataURL } from "../../utils/image-compress.js";
import { toast } from "../components/sheet.js";
import { chipEl, TYPE_ICONS } from "../smart-cells.js";
import { cellPicked, cellRef, columnsOf, el, filesOf, nodes, setCell, setColumn, tableAt } from "./smart-table-cells.js";

const COLOR_NAMES = { default: "Default", gray: "Gray", brown: "Brown", orange: "Orange", yellow: "Yellow", green: "Green", blue: "Blue", purple: "Purple", pink: "Pink", red: "Red" };
const canHover = () => window.matchMedia("(hover: hover)").matches;

export class Pickers {
	constructor(view) {
		this.view = view;
		this.pop = el("div", "pm-table-menu sm-pop");
		this.pop.hidden = true;
		this.pop.setAttribute("role", "dialog");
		// Calculate's lists beside its menu, and the card that says what an option does.
		this.side = el("div", "pm-table-menu sm-pop sm-pop--side");
		this.side.setAttribute("role", "menu");
		this.tip = el("div", "sm-tip");
		this.tip.setAttribute("role", "tooltip");
		this.side.hidden = this.tip.hidden = true;
		document.body.append(this.pop, this.side, this.tip);
		this.where = null;
		this.onDown = (e) => {
			if (this.pop.hidden || [this.pop, this.side, this.tip].some((p) => p.contains(e.target))) return;
			if (e.target instanceof Element && e.target.closest(".sm-widget, .sm-foot")) return;
			// A press in the note gives the editor its focus back first: taking it
			// from the picker's search box afterwards, the editor would put its old
			// selection back over the spot pressed (it does that ~20ms after a focus).
			this.close(this.view.dom.contains(e.target));
		};
		this.onKey = (e) => {
			// Escape closes the picker only: never the Notepad around it too.
			if (e.key === "Escape" && !this.pop.hidden) {
				e.preventDefault();
				e.stopImmediatePropagation();
				this.close();
			}
		};
		document.addEventListener("pointerdown", this.onDown, true);
		window.addEventListener("keydown", this.onKey, true);
	}

	close(refocus = true) {
		if (this.pop.hidden) return;
		this.pop.hidden = true;
		this.pop.replaceChildren();
		this.hideSide();
		this.where = null;
		if (refocus && !this.view.isDestroyed) this.view.focus();
	}

	/** Shows the panel under `anchor` (an element or a { left, top, bottom } box). */
	place(anchor) {
		this.pop.hidden = false;
		const r = anchor instanceof Element ? anchor.getBoundingClientRect() : anchor;
		const { width, height } = this.pop.getBoundingClientRect();
		const vw = document.documentElement.clientWidth;
		const vh = document.documentElement.clientHeight;
		let left = Math.min(Math.max(8, r.left), vw - width - 8);
		let top = r.bottom + 4;
		if (top + height > vh - 8) top = Math.max(8, r.top - height - 4);
		this.pop.style.left = `${Math.round(left)}px`;
		this.pop.style.top = `${Math.round(top)}px`;
	}

	/** The current words of the picked cell. */
	text(where = this.where) {
		const t = tableAt(this.view.state.doc, where.tablePos);
		return t && where.r < t.map.height && where.c < t.map.width ? cellRef(t, where.r, where.c).node.textContent : "";
	}

	/** A tap (or Enter, or a letter) on a smart cell. */
	act(where, anchor, e, query = "") {
		const { type } = where.col;
		if (type === "checkbox") {
			setCell(this.view, where, checkboxText(!isChecked(this.text(where))));
			return;
		}
		if (!PICKED_TYPES.includes(type)) {
			// A typed cell: show its words to change them, unless a link is opened.
			if (e && (e.metaKey || e.ctrlKey)) {
				const link = anchor.querySelector?.("a[href]");
				if (link) window.open(link.href, "_blank", "noopener");
			}
			const t = tableAt(this.view.state.doc, where.tablePos);
			if (!t) return;
			const { pos, node } = cellRef(t, where.r, where.c);
			this.view.dispatch(this.view.state.tr.setSelection(TextSelection.near(this.view.state.doc.resolve(pos + node.nodeSize - 2), -1)));
			this.view.focus();
			return;
		}
		this.where = where;
		// The cursor goes into the cell, so a column picked in a menu before isn't typed over.
		const t = tableAt(this.view.state.doc, where.tablePos);
		if (t) this.view.dispatch(this.view.state.tr.setSelection(cellPicked(this.view.state.doc, cellRef(t, where.r, where.c).pos)));
		const cell = anchor instanceof Element ? anchor.closest("td, th") || anchor : anchor;
		if (type === "select" || type === "multi") this.openOptions(cell, query);
		else if (type === "date") this.openDate(cell, query);
		else if (type === "file") this.openFiles(cell);
	}

	/** The column's setup as it is now. */
	col() {
		const t = tableAt(this.view.state.doc, this.where.tablePos);
		return t ? columnsOf(t)[this.where.c] : this.where.col;
	}

	// ── Select and multi-select ──────────────────────────────────────────

	openOptions(anchor, query = "") {
		const multi = this.where.col.type === "multi";
		const state = { query, index: 0 };
		const draw = () => {
			const col = this.col();
			const options = col.options || [];
			const picks = multi ? readPicks(this.text()) : [this.text().trim()].filter(Boolean);
			const lower = picks.map((p) => p.toLowerCase());
			this.pop.replaceChildren();
			// The picks so far, each with an ×.
			const top = el("div", "sm-picks");
			for (const name of picks) {
				const chip = chipEl(document, name, options.find((o) => o.name.toLowerCase() === name.toLowerCase())?.color);
				const x = el("button", "sm-chip__x");
				x.type = "button";
				x.setAttribute("aria-label", `Remove ${name}`);
				x.textContent = "×";
				x.addEventListener("click", () => {
					this.pick(picks.filter((p) => p !== name), multi);
					draw();
				});
				chip.append(x);
				top.append(chip);
			}
			const input = el("input", "pm-table-menu__search");
			input.type = "text";
			input.placeholder = picks.length && multi ? "Add another…" : "Search or add an option…";
			input.setAttribute("aria-label", "Search or add an option");
			input.value = state.query;
			top.append(input);
			this.pop.append(top, el("div", "pm-table-menu__label", "Pick an option or make one"));
			const q = state.query.trim().toLowerCase();
			const shown = options.filter((o) => !q || o.name.toLowerCase().includes(q));
			const exact = options.some((o) => o.name.toLowerCase() === q);
			const rows = shown.map((o) => ({ option: o }));
			if (q && !exact) rows.push({ create: optionName(state.query) });
			state.index = Math.min(state.index, Math.max(0, rows.length - 1));
			rows.forEach((row, i) => {
				const b = el("div", "pm-table-menu__item sm-opt");
				b.setAttribute("role", "option");
				b.classList.toggle("is-current", i === state.index && !!q);
				if (row.create) {
					b.append(el("span", "sm-opt__make", "Make"), chipEl(document, row.create, nextOptionColor(options)));
				} else {
					b.setAttribute("aria-selected", String(lower.includes(row.option.name.toLowerCase())));
					b.append(chipEl(document, row.option.name, row.option.color));
					if (lower.includes(row.option.name.toLowerCase())) b.insertAdjacentHTML("beforeend", `<span class="sm-opt__on" aria-hidden="true">✓</span>`);
					const more = el("button", "sm-opt__more");
					more.type = "button";
					more.setAttribute("aria-label", `Change ${row.option.name}`);
					more.textContent = "…";
					more.addEventListener("click", (e) => {
						e.stopPropagation();
						this.editOption(anchor, row.option, () => this.openOptions(anchor));
					});
					b.append(more);
				}
				b.addEventListener("mousedown", (e) => e.preventDefault());
				b.addEventListener("click", () => choose(row));
				this.pop.append(b);
			});
			if (!rows.length) this.pop.append(el("div", "pm-table-menu__empty", "No options yet: type one"));
			input.addEventListener("input", () => {
				state.query = input.value;
				state.index = 0;
				draw();
			});
			input.addEventListener("keydown", (e) => {
				if (e.key === "ArrowDown" || e.key === "ArrowUp") {
					e.preventDefault();
					if (rows.length) state.index = (state.index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
					state.query = input.value;
					draw();
				} else if (e.key === "Enter") {
					e.preventDefault();
					if (rows[state.index] && (q || !multi)) choose(rows[state.index]);
					else if (!q) this.close();
				} else if (e.key === "Backspace" && !input.value && picks.length) {
					e.preventDefault();
					this.pick(picks.slice(0, -1), multi);
					draw();
				}
			});
			this.place(anchor);
			if (canHover() || query) {
				input.focus();
				input.setSelectionRange(input.value.length, input.value.length);
			}
		};
		const choose = (row) => {
			let name = row.option?.name;
			if (row.create) {
				const col = this.col();
				name = row.create;
				if (!name) return;
				setColumn(this.view, this.where.tablePos, this.where.c, { ...col, options: [...(col.options || []), { name, color: nextOptionColor(col.options) }] });
			}
			const picks = multi ? readPicks(this.text()) : [];
			const has = picks.some((p) => p.toLowerCase() === name.toLowerCase());
			if (multi) {
				this.pick(has ? picks.filter((p) => p.toLowerCase() !== name.toLowerCase()) : [...picks, name], true);
				state.query = "";
				draw();
			} else {
				this.pick([name], false);
				this.close();
			}
		};
		draw();
	}

	pick(names, multi) {
		setCell(this.view, this.where, multi ? names.join(", ") : names[0] || "");
	}

	/** An option's name, color and Delete. */
	editOption(anchor, option, back) {
		const { tablePos, c } = this.where;
		this.pop.replaceChildren();
		const name = el("input", "pm-table-menu__search");
		name.type = "text";
		name.value = option.name;
		name.setAttribute("aria-label", "Option name");
		const rename = () => {
			const next = optionName(name.value);
			const now = this.col();
			if (!next || next === option.name || (now.options || []).some((o) => o.name.toLowerCase() === next.toLowerCase() && o !== option)) return;
			const multi = now.type === "multi";
			const swap = (text) => (multi ? readPicks(text).map((p) => (p.toLowerCase() === option.name.toLowerCase() ? next : p)).join(", ") : text.trim().toLowerCase() === option.name.toLowerCase() ? next : null);
			setColumn(this.view, tablePos, c, { ...now, options: now.options.map((o) => (o.name === option.name ? { ...o, name: next } : o)) }, swap);
			option = { ...option, name: next };
		};
		name.addEventListener("change", rename);
		name.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				rename();
				back();
			}
		});
		this.pop.append(name);
		const del = el("button", "pm-table-menu__item is-danger", "Delete option");
		del.type = "button";
		del.addEventListener("click", () => {
			const now = this.col();
			const multi = now.type === "multi";
			const drop = (text) => (multi ? readPicks(text).filter((p) => p.toLowerCase() !== option.name.toLowerCase()).join(", ") : text.trim().toLowerCase() === option.name.toLowerCase() ? "" : null);
			setColumn(this.view, tablePos, c, { ...now, options: now.options.filter((o) => o.name !== option.name) }, drop);
			back();
		});
		this.pop.append(del, el("div", "pm-table-menu__rule"), el("div", "pm-table-menu__label", "Color"));
		for (const color of OPTION_COLORS) {
			const b = el("button", "pm-table-menu__item");
			b.type = "button";
			b.setAttribute("role", "menuitemradio");
			b.setAttribute("aria-checked", String(option.color === color));
			const dot = el("span", "sm-dot");
			dot.dataset.color = color;
			b.append(dot, el("span", null, COLOR_NAMES[color]));
			if (option.color === color) b.insertAdjacentHTML("beforeend", `<span class="sm-opt__on" aria-hidden="true">✓</span>`);
			b.addEventListener("mousedown", (e) => e.preventDefault());
			b.addEventListener("click", () => {
				const now = this.col();
				setColumn(this.view, tablePos, c, { ...now, options: now.options.map((o) => (o.name === option.name ? { ...o, color } : o)) });
				option = { ...option, color };
				this.editOption(anchor, option, back);
			});
			this.pop.append(b);
		}
		this.place(anchor);
		if (canHover()) name.focus();
	}

	// ── Date ─────────────────────────────────────────────────────────────

	/** The calendar, with a box on top to type the date instead ("Dec 25", "12/25/2026", "tomorrow"). */
	openDate(anchor, typed = "") {
		let picked = readDate(this.text());
		const today = new Date();
		let shown = picked ? new Date(`${picked}T12:00:00`) : today;
		shown = new Date(shown.getFullYear(), shown.getMonth(), 1);
		const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
		// Kept across redraws, so the words typed stay while the month changes under them.
		const input = el("input", "pm-table-menu__search sm-cal__input");
		input.type = "text";
		input.placeholder = "Type a date, like Dec 25";
		input.setAttribute("aria-label", "Type a date");
		input.value = typed;
		const hint = el("p", "sm-cal__hint");
		hint.setAttribute("aria-live", "polite");
		const read = () => {
			const day = readTypedDate(input.value);
			hint.textContent = !input.value.trim() ? "" : day ? dateLabel(day) : "Can't read that date yet";
			hint.classList.toggle("is-odd", !!input.value.trim() && !day);
			if (day) {
				picked = day;
				const at = new Date(`${day}T12:00:00`);
				shown = new Date(at.getFullYear(), at.getMonth(), 1);
			}
			return day;
		};
		input.addEventListener("input", () => {
			read();
			draw();
			input.focus();
		});
		input.addEventListener("keydown", (e) => {
			if (e.key !== "Enter") return;
			e.preventDefault();
			const day = read();
			if (!day) return;
			setCell(this.view, this.where, day);
			this.close();
		});
		const draw = () => {
			this.pop.replaceChildren(input, hint);
			const cal = el("div", "cal sm-cal");
			const nav = el("div", "cal__nav");
			const step = (label, by, glyph) => {
				const b = el("button", "iconbtn cal__step", glyph);
				b.type = "button";
				b.setAttribute("aria-label", label);
				b.addEventListener("mousedown", (e) => e.preventDefault());
				b.addEventListener("click", () => {
					shown = new Date(shown.getFullYear(), shown.getMonth() + by, 1);
					draw();
				});
				return b;
			};
			const month = el("p", "cal__month", shown.toLocaleDateString(undefined, { month: "long", year: "numeric" }));
			month.setAttribute("aria-live", "polite");
			nav.append(step("Previous month", -1, "‹"), month, step("Next month", 1, "›"));
			const week = el("div", "cal__week");
			week.setAttribute("aria-hidden", "true");
			for (let i = 0; i < 7; i++) week.append(el("span", null, new Date(2023, 0, 1 + i).toLocaleDateString(undefined, { weekday: "narrow" })));
			const days = el("div", "cal__days");
			for (let i = 0; i < shown.getDay(); i++) days.append(el("span", "cal__blank"));
			const count = new Date(shown.getFullYear(), shown.getMonth() + 1, 0).getDate();
			for (let day = 1; day <= count; day++) {
				const d = new Date(shown.getFullYear(), shown.getMonth(), day);
				const b = el("button", "cal__day", String(day));
				b.type = "button";
				b.setAttribute("aria-label", d.toLocaleDateString(undefined, { dateStyle: "full" }));
				b.setAttribute("aria-pressed", String(iso(d) === picked));
				if (iso(d) === iso(today)) b.classList.add("cal__day--today");
				b.addEventListener("mousedown", (e) => e.preventDefault());
				b.addEventListener("click", () => {
					setCell(this.view, this.where, iso(d));
					this.close();
				});
				days.append(b);
			}
			cal.append(nav, week, days);
			const foot = el("div", "sm-cal__foot");
			const todayBtn = el("button", "sm-cal__btn", "Today");
			todayBtn.type = "button";
			todayBtn.addEventListener("click", () => {
				setCell(this.view, this.where, iso(today));
				this.close();
			});
			const clear = el("button", "sm-cal__btn", "Clear");
			clear.type = "button";
			clear.addEventListener("click", () => {
				setCell(this.view, this.where, "");
				this.close();
			});
			foot.append(todayBtn, clear);
			this.pop.append(cal, foot);
			this.place(anchor);
		};
		if (typed) read();
		draw();
		if (canHover() || typed) {
			input.focus();
			input.setSelectionRange(input.value.length, input.value.length);
		}
	}

	// ── Files ────────────────────────────────────────────────────────────

	/** The cell's pieces as inline nodes: pictures, and names linked to their files. */
	inlineOf(items) {
		const out = [];
		items.forEach((f, i) => {
			if (i) out.push(schema.text(" "));
			if (f.image) out.push(nodes.image.create({ src: f.src, alt: f.name || "", title: "" }));
			else out.push(schema.text(f.name || "File", [schema.marks.link.create({ href: f.href, title: null })]));
		});
		return out;
	}

	cellFiles() {
		const t = tableAt(this.view.state.doc, this.where.tablePos);
		return t ? filesOf(cellRef(t, this.where.r, this.where.c).node) : [];
	}

	openFiles(anchor) {
		const draw = () => {
			const items = this.cellFiles();
			this.pop.replaceChildren(el("div", "pm-table-menu__label", items.length ? "In this cell" : "No files yet"));
			items.forEach((f, i) => {
				const row = el("div", "pm-table-menu__item sm-file-row");
				if (f.image) {
					const img = el("img", "sm-pic");
					img.src = f.src;
					img.alt = "";
					row.append(img, el("span", null, f.name || "Picture"));
				} else row.append(chipEl(document, f.name || "File"));
				const x = el("button", "sm-opt__more", "×");
				x.type = "button";
				x.setAttribute("aria-label", `Take out ${f.name || "this file"}`);
				x.addEventListener("click", () => {
					const rest = items.filter((_, k) => k !== i);
					setCell(this.view, this.where, "", this.inlineOf(rest));
					draw();
				});
				row.append(x);
				this.pop.append(row);
			});
			const add = el("button", "pm-table-menu__item sm-file-add");
			add.type = "button";
			add.innerHTML = `${TYPE_ICONS.file}<span>Add a file or picture</span>`;
			add.addEventListener("click", () => this.chooseFiles(draw));
			this.pop.append(add);
			this.place(anchor);
		};
		draw();
	}

	chooseFiles(redraw) {
		const where = this.where;
		const input = document.createElement("input");
		input.type = "file";
		input.multiple = true;
		input.addEventListener("change", async () => {
			const files = Array.from(input.files || []);
			if (!files.length) return;
			const added = [];
			for (const file of files.filter((f) => f.type.startsWith("image/"))) {
				try {
					added.push({ image: true, src: await fileToDataURL(file), name: file.name });
				} catch (e) {
					report("A file could not be put in the table", e, { part: "Files" });
					toast(`Couldn't read ${file.name}`);
				}
			}
			const others = files.filter((f) => !f.type.startsWith("image/"));
			if (others.length) {
				// The Notepad keeps other files with the note (controllers/composer/attachments.js);
				// the cell links to each by its id.
				const metas = await new Promise((resolve) => {
					const ask = new CustomEvent("sy-cell-files", { bubbles: true, detail: { files: others, done: resolve } });
					this.view.dom.dispatchEvent(ask);
					if (!ask.defaultPrevented) resolve(null);
				});
				if (!metas) toast("Only pictures can go in a cell here. Other files can in the Notepad");
				else for (const m of metas) added.push({ name: m.name, href: `#file-${m.id}` });
			}
			if (!added.length || this.view.isDestroyed) return;
			this.where = where;
			setCell(this.view, where, "", this.inlineOf([...this.cellFiles(), ...added]));
			if (!this.pop.hidden) redraw();
		});
		input.click();
	}

	// ── Calculate ────────────────────────────────────────────────────────

	/**
	 * The Calculate menu: None, then Count ›, Percent › and More options ›,
	 * each opening its list beside it (over it on a phone). Pointing at an
	 * option, or its "?", shows a card beside the list: what the row under
	 * the table would say ("COUNT 4") and what the option does.
	 */
	openCalc(tablePos, c, anchor) {
		const t = tableAt(this.view.state.doc, tablePos);
		if (!t) return;
		this.where = { tablePos, r: 0, c, col: columnsOf(t)[c] };
		const col = this.where.col;
		const current = col.calc || null;
		const set = (id) => {
			setColumn(this.view, tablePos, c, { ...this.col(), calc: id || undefined });
			this.close();
		};
		const row = (parent, label, { checked = false, more = false, onPick, onPoint } = {}) => {
			const b = el("div", "pm-table-menu__item sm-calc-row");
			b.setAttribute("role", more ? "menuitem" : "menuitemradio");
			b.tabIndex = 0;
			if (more) b.setAttribute("aria-haspopup", "menu");
			else b.setAttribute("aria-checked", String(checked));
			b.append(el("span", null, label));
			if (checked) b.insertAdjacentHTML("beforeend", `<span class="sm-opt__on" aria-hidden="true">✓</span>`);
			if (more) b.insertAdjacentHTML("beforeend", `<span class="sm-calc-row__more" aria-hidden="true">›</span>`);
			b.addEventListener("mousedown", (e) => e.preventDefault());
			b.addEventListener("click", onPick);
			b.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && onPoint?.());
			b.addEventListener("focus", () => onPoint?.());
			b.addEventListener("keydown", (e) => {
				if (e.key === "Enter" || e.key === " " || (more && e.key === "ArrowRight")) {
					e.preventDefault();
					onPick();
				} else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
					e.preventDefault();
					const rows = [...parent.querySelectorAll(".sm-calc-row")];
					rows[(rows.indexOf(b) + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length]?.focus();
				} else if (e.key === "ArrowLeft" && parent === this.side) {
					e.preventDefault();
					this.hideSide();
					this.pop.querySelector(".sm-calc-row.is-open")?.focus();
				}
			});
			parent.append(b);
			return b;
		};
		const groups = calcGroups(col.type);
		const openGroup = (g, from, focus) => {
			this.pop.querySelectorAll(".sm-calc-row").forEach((r) => r.classList.toggle("is-open", r === from));
			this.side.replaceChildren(el("div", "pm-table-menu__label", g.label));
			for (const k of g.items) {
				const b = row(this.side, k.label, { checked: current === k.id, onPick: () => set(k.id), onPoint: () => this.showTip(k, b) });
				const q = el("button", "sm-help", "?");
				q.type = "button";
				q.setAttribute("aria-label", `What ${k.label} does`);
				q.addEventListener("mousedown", (e) => e.preventDefault());
				q.addEventListener("click", (e) => {
					e.stopPropagation();
					this.showTip(k, b, true);
				});
				b.append(q);
			}
			this.side.hidden = false;
			this.beside(this.side, this.pop, from);
			if (focus) this.side.querySelector(".sm-calc-row")?.focus();
		};
		this.pop.replaceChildren(el("div", "pm-table-menu__label", "Calculate"));
		this.hideSide();
		row(this.pop, "None", { checked: !current, onPick: () => set(null), onPoint: () => this.hideSide() });
		for (const g of groups) {
			const holds = g.items.some((k) => k.id === current);
			const b = row(this.pop, g.label, { checked: holds, more: true, onPick: () => openGroup(g, b, true), onPoint: () => openGroup(g, b, false) });
		}
		this.place(anchor);
		this.pop.querySelector(".sm-calc-row")?.focus();
	}

	/** Puts `panel` beside `menu`, its top at `row`; over the menu where there's no room. */
	beside(panel, menu, row) {
		const r = row.getBoundingClientRect();
		const m = menu.getBoundingClientRect();
		const { width, height } = panel.getBoundingClientRect();
		const vw = document.documentElement.clientWidth;
		const vh = document.documentElement.clientHeight;
		let left = m.right + 4;
		if (left + width > vw - 8) left = m.left - width - 4;
		if (left < 8) left = Math.min(m.left + 16, vw - width - 8);
		panel.style.left = `${Math.round(Math.max(8, left))}px`;
		panel.style.top = `${Math.round(Math.max(8, Math.min(r.top - 6, vh - height - 8)))}px`;
	}

	/** The card beside a Calculate option: a little table with what its row would say, and what it does. */
	showTip(kind, row, toggle = false) {
		if (toggle && !this.tip.hidden && this.tip.dataset.kind === kind.id) {
			this.tip.hidden = true;
			return;
		}
		this.tip.dataset.kind = kind.id;
		const art = el("div", "sm-tip__art");
		art.setAttribute("aria-hidden", "true");
		for (const w of [80, 55, 70]) {
			const line = el("span", "sm-tip__line");
			line.style.width = `${w}%`;
			art.append(line);
		}
		const result = el("div", "sm-tip__result");
		result.append(el("span", "sm-calc__name", kind.short), el("span", "sm-tip__value", kind.example));
		art.append(result);
		this.tip.replaceChildren(art, el("p", "sm-tip__text", kind.help));
		this.tip.hidden = false;
		// Right of the list; else left of the whole menu; else under the list. Never over a menu.
		const r = row.getBoundingClientRect();
		const side = this.side.getBoundingClientRect();
		const menu = this.pop.getBoundingClientRect();
		const { width, height } = this.tip.getBoundingClientRect();
		const vw = document.documentElement.clientWidth;
		const vh = document.documentElement.clientHeight;
		const leftEdge = Math.min(side.left, menu.left);
		let left = side.right + 6;
		let top = r.top;
		if (left + width > vw - 8) left = leftEdge - width - 6;
		if (left < 8) {
			left = side.left;
			top = side.bottom + 6;
		}
		this.tip.style.left = `${Math.round(Math.max(8, Math.min(left, vw - width - 8)))}px`;
		this.tip.style.top = `${Math.round(Math.max(8, Math.min(top, vh - height - 8)))}px`;
	}

	hideSide() {
		this.side.hidden = true;
		this.tip.hidden = true;
		this.pop.querySelectorAll(".sm-calc-row.is-open").forEach((r) => r.classList.remove("is-open"));
	}

	destroy() {
		document.removeEventListener("pointerdown", this.onDown, true);
		window.removeEventListener("keydown", this.onKey, true);
		this.pop.remove();
		this.side.remove();
		this.tip.remove();
	}
}
