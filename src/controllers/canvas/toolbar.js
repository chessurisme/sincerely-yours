// The bar at the foot of the Canvas: hidden until something is picked, then
// the options for what it is, as icons. Each opens a small panel above it
// (shape, color, weight, size, fonts, text style, line type, alignment, export, more).
// With the Draw tool in hand it holds the pen, the eraser and their sizes.
import { boundsOf, bounds, moveBy } from "../../models/canvas-boxes.js";
import { COLOR_LABEL, isHex, TEXT_STYLE_LABEL, TEXT_STYLES, FRAME_GAPS, FRAME_LAYOUTS, COLORS, FONT_LABEL, FONTS, isLinear, LOOK_LABEL, LOOKS, PEN_LABEL, PENS, ROUTE_LABEL, TEXT_ALIGN_LABEL, TEXT_ALIGNS, ROUTES, SHAPE_LABEL, SHAPES, TEXT_SIZE_LABEL, WEIGHT_LABEL, WEIGHTS, newId } from "../../models/canvas.js";
import { cloneElements, groupInto, peelGroup, withHeld } from "../../models/canvas-groups.js";
import { copyStep, inView } from "../../models/canvas-spot.js";
import { openPopMenu } from "../../views/components/pop-menu.js";
import { toast } from "../../views/components/sheet.js";
import { cv } from "../../models/canvas-session.js";
import { colorIcon, ICONS } from "../../views/canvas/icons.js";
import { esc, FONT_STACK, lineBox, paint, textBox } from "../../views/canvas/render.js";
import { $ } from "../../views/dom.js";
import { phone } from "../../views/media-queries.js";
import { begin, change, dom, els, elsById, end, folded, hooks, openRoom, schedule, select, selectedEls, showBox, theme, touchAll } from "./core.js";
import { copyPicture, exportPicture } from "./io.js";
import { lastStyle, pointerHooks } from "./hand.js";
import { toggleTextStyle } from "./typing.js";

const bar = () => $("#cv-bar");
const pop = () => $("#cv-pop");
let shownKey = "";
let openFor = ""; // the button whose panel is open

const kindOf = (el) => (isLinear(el) ? "line" : el.type);

// What each kind of thing offers, in order.
const OFFERS = {
	shape: ["shape", "color", "weight", "dash", "size", "fonts", "textStyle", "textAlign", "more"],
	text: ["color", "size", "fonts", "textStyle", "textAlign", "export", "more"],
	draw: ["pen", "eraser", "pens", "color", "export", "more"],
	line: ["color", "route", "weight", "dash", "|", "heads", "|", "export", "more"],
	icon: ["changeIcon", "color", "export", "more"],
	frame: ["rename", "layout", "export", "more"],
	card: ["openCard", "appearance", "export", "more"],
	box: ["openBox", "appearance", "export", "more"],
	comment: ["openComment", "more"],
	image: ["export", "more"],
};
const ORDER = ["organize", "align", "shape", "changeIcon", "openCard", "openBox", "appearance", "openComment", "rename", "layout", "gap", "pen", "eraser", "pens", "color", "route", "weight", "dash", "size", "fonts", "textStyle", "textAlign", "|", "heads", "export", "more"];

const LABEL = {
	align: "Alignment",
	shape: "Shape",
	color: "Color",
	weight: "Weight",
	dash: "Dash",
	size: "Size",
	fonts: "Fonts",
	textStyle: "Text style",
	textAlign: "Text alignment",
	route: "Line type",
	organize: "Organize branches",
	heads: "Arrowheads",
	export: "Export selection",
	more: "More",
	appearance: "Card design",
	changeIcon: "Change icon",
	rename: "Rename frame",
	layout: "Auto layout",
	gap: "Gap",
	openCard: "Show card",
	openBox: "Show box",
	openComment: "Open comment",
	pen: "Pen",
	eraser: "Eraser",
};

function offersFor(sel) {
	if (!sel.length) return cv.tool === "draw" ? ["pen", "eraser", "pens", "color"] : [];
	const kinds = new Set(sel.map(kindOf));
	const set = new Set();
	for (const k of kinds) for (const o of OFFERS[k]) set.add(o);
	if (sel.length > 1) {
		set.add("align");
		// One of a kind only: what opens a single thing.
		for (const o of ["changeIcon", "openCard", "openBox", "openComment", "rename", "pen", "eraser", "pens"]) set.delete(o);
		set.add("export");
	}
	// One thing that lines leave: its branches can be set in order, as a mind map.
	if (sel.length === 1 && folded().sides.has(sel[0].id) && sel[0].type !== "frame") set.add("organize");
	// A frame that keeps its things in order can say how far apart.
	if (sel.some((e) => e.type === "frame" && e.layout)) set.add("gap");
	if (kinds.size > 1) set.delete("|");
	if (set.has("more") && !set.has("export") && !kinds.has("shape")) set.add("export");
	// A shape keeps Export under More, as asked; other kinds show it on the bar.
	if (kinds.size === 1 && kinds.has("shape") && sel.length === 1) set.delete("export");
	return ORDER.filter((o) => set.has(o)).filter((o, i, a) => !(o === "|" && (i === 0 || a[i - 1] === "|" || i === a.length - 1)));
}

// ---- Painting the bar ------------------------------------------------------------------

function colorsShown(sel) {
	const shape = sel.find((e) => e.type === "shape");
	if (shape) return [shape.fill === "none" ? "none" : paint(shape.fill, shape.tone === "bold" ? 2 : 1, theme()), paint(shape.stroke, 0, theme())];
	const el = sel[0];
	if (!el) return ["none", paint(cv.pen.color, 0, theme())];
	const key = el.type === "text" ? el.textColor : el.type === "icon" ? el.color : el.stroke;
	return [paint(key || "ink", 0, theme()), paint(key || "ink", 0, theme())];
}

const ALIGN_ICON = { left: "textLeft", center: "textCenter", right: "textRight" };
/** A text's or label's alignment (a label starts in the middle, a text at the left). */
const alignOf = (el) => (el && el.textAlign) || (el && el.type === "shape" ? "center" : "left");

// The buttons that open a panel of their own.
const POPS = ["align", "shape", "color", "weight", "size", "fonts", "textStyle", "textAlign", "route", "export", "more"];

function button(id, inner, { pressed, label = LABEL[id], data = "" } = {}) {
	return `<button type="button" class="cv-btn" data-bar="${id}" ${data} title="${esc(label)}" aria-label="${esc(label)}"${pressed !== undefined ? ` aria-pressed="${pressed}"` : ""}${POPS.includes(id) ? ` aria-haspopup="true" aria-expanded="${openFor === id}"` : ""}>${inner}</button>`;
}

function barMarkup(offers, sel) {
	const allLines = sel.filter(isLinear);
	return offers
		.map((o) => {
			if (o === "|") return '<span class="cv-bar__sep" aria-hidden="true"></span>';
			if (o === "color") {
				const [f, s] = colorsShown(sel);
				return button(o, colorIcon(f, s));
			}
			if (o === "layout") {
				const m = sel.find((e) => e.type === "frame")?.layout || "";
				return button(o, ICONS[m ? `layout${m[0].toUpperCase()}${m.slice(1)}` : "layoutOff"], { pressed: !!m, label: `Auto layout: ${m || "off"}` });
			}
			if (o === "gap") return button(o, ICONS.gap, { label: `Gap: ${sel.find((e) => e.type === "frame" && e.layout).gap || 16}` });
			if (o === "dash") return button(o, ICONS.dash, { pressed: sel.length ? sel.filter((e) => "dash" in e).every((e) => e.dash) : false });
			if (o === "shape") return button(o, ICONS[(sel.find((e) => e.type === "shape") || {}).shape] || ICONS.shape);
			if (o === "heads") {
				const start = allLines.length && allLines.every((e) => e.startHead);
				const endH = allLines.length && allLines.every((e) => e.endHead);
				return `<span class="cv-bar__group" role="group" aria-label="Arrowheads">${button("headStart", ICONS.arrowLeft, { pressed: !!start, label: "Arrowhead at the start" })}${button("headEnd", ICONS.arrowRight, { pressed: !!endH, label: "Arrowhead at the end" })}</span>`;
			}
			if (o === "pen" || o === "eraser") return button(o, ICONS[o], { pressed: cv.tool === "draw" ? cv.pen.mode === o : o === "pen" });
			if (o === "pens") {
				const cur = sel.length && sel.every((e) => e.type === "draw") ? sel[0].pen : cv.pen.size;
				return `<span class="cv-bar__group" role="group" aria-label="Pen size">${Object.keys(PENS)
					.map((k) => button("pen-size", `<span class="cv-dot" style="--d:${Math.min(16, PENS[k] + 2)}px"></span>`, { pressed: cur === k, label: PEN_LABEL[k], data: `data-v="${k}"` }))
					.join("")}</span>`;
			}
			if (o === "route") return button(o, ICONS[(allLines[0] || {}).route || "straight"]);
			if (o === "organize") return button(o, ICONS.distributeV);
			if (o === "changeIcon") return button(o, ICONS.icon);
			if (o === "openCard" || o === "openBox") return button(o, ICONS.open);
			if (o === "openComment") return button(o, ICONS.comment);
			if (o === "rename") return button(o, ICONS.text);
			if (o === "appearance") return button(o, ICONS.card);
			if (o === "size") return button(o, ICONS.size);
			// Pressed while the first styled thing wears any style.
			if (o === "textStyle") {
				const t = sel.find((e) => e.type === "text" || e.type === "shape") || {};
				return button(o, ICONS.bold, { pressed: TEXT_STYLES.some((k) => t[k]) });
			}
			// Shows how the first text or label lines up now.
			if (o === "textAlign") return button(o, ICONS[ALIGN_ICON[alignOf(sel.find((e) => "textAlign" in e))]]);
			return button(o, ICONS[o === "export" ? "download" : o]);
		})
		.join("");
}

function paintBar() {
	const sel = selectedEls();
	const offers = offersFor(sel);
	const el = bar();
	if (!offers.length) {
		if (!el.hidden) {
			el.hidden = true;
			closePop();
		}
		shownKey = "";
		return;
	}
	const key = JSON.stringify([offers, cv.tool, cv.pen, openFor, sel.map((e) => [e.id, e.shape, e.fill, e.tone, e.stroke, e.textColor, e.color, e.dash, e.route, e.startHead, e.endHead, e.pen, e.weight, e.size, e.font, e.look, e.bold, e.italic, e.underline, e.strike]), theme()]);
	if (key === shownKey && !el.hidden) return;
	shownKey = key;
	el.innerHTML = barMarkup(offers, sel);
	el.hidden = false;
}

// ---- Panels -----------------------------------------------------------------------------

export function closePop() {
	const p = pop();
	if (p.hidden) return;
	p.hidden = true;
	openFor = "";
	shownKey = "";
	schedule();
}

function openPop(id, html, anchor) {
	const p = pop();
	p.innerHTML = html;
	p.hidden = false;
	p.dataset.for = id;
	p.style.maxHeight = "";
	openFor = id;
	const root = dom.root.getBoundingClientRect();
	const a = anchor.getBoundingClientRect();
	const w = p.offsetWidth;
	const left = Math.max(8, Math.min(root.width - w - 8, a.left - root.left + a.width / 2 - w / 2));
	p.style.left = `${left}px`;
	const above = a.top - root.top - p.offsetHeight - 8;
	const below = (a.bottom ?? a.top) - root.top + 8;
	p.style.top = `${Math.max(8, Math.min(root.height - p.offsetHeight - 8, above >= 8 ? above : below))}px`;
	p.style.bottom = "";
	shownKey = "";
	schedule();
}

const opt = (act, v, inner, { on = false, label = "" } = {}) => `<button type="button" class="cv-opt${on ? " is-on" : ""}" data-act="${act}" data-v="${esc(v)}" aria-pressed="${on}"${label ? ` title="${esc(label)}" aria-label="${esc(label)}"` : ""}>${inner}</button>`;
const swatch = (act, key, which, on) => opt(act, key, `<span class="cv-swatch" style="--c:${key === "none" ? "transparent" : paint(key, which, theme())}"${key === "none" ? ' data-none="1"' : ""}></span>`, { on, label: key === "none" ? "No fill" : COLOR_LABEL[key] });

/**
 * The last spot in a row of swatches: any color, from the system's own picker.
 * It shows the color picked by hand, when that is what is on now.
 */
function picker(act, cur, which = 0) {
	const own = isHex(cur);
	const start = own ? cur : paint(cur && cur !== "none" ? cur : "ink", which, "light");
	return `<label class="cv-opt cv-pick${own ? " is-on" : ""}" title="More colors" aria-label="More colors"><span class="cv-swatch cv-swatch--pick"${own ? ` style="--c:${paint(cur, which, theme())}"` : ""}>${own ? "" : ICONS.pipette}</span><input type="color" data-pick="${act}" value="${esc(start)}"></label>`;
}
const row = (act, keys, which, cur, lead = "") => `<div class="cv-pop__swatches">${lead}${keys.map((k) => swatch(act, k, which, cur === k)).join("")}${picker(act, cur, which)}</div>`;

function colorPanel(sel) {
	const shapes = sel.filter((e) => e.type === "shape");
	const texts = sel.filter((e) => e.type === "text");
	const lines = sel.filter((e) => isLinear(e) || e.type === "draw" || e.type === "icon");
	let out = "";
	if (!sel.length) {
		// The Draw tool's pen.
		return `<p class="cv-pop__label">Pen color</p>${row("pen-color", COLORS, 0, cv.pen.color)}`;
	}
	if (shapes.length) {
		const s = shapes[0];
		out += `<p class="cv-pop__label">Background</p>${row("fill", COLORS, s.tone === "bold" ? 2 : 1, s.fill, swatch("fill", "none", 1, s.fill === "none"))}`;
		out += `<div class="cv-seg" role="group" aria-label="Background tone">${opt("tone", "light", "Light", { on: s.tone !== "bold" })}${opt("tone", "bold", "Bold", { on: s.tone === "bold" })}</div>`;
		out += `<p class="cv-pop__label">Border</p>${row("stroke", COLORS, 0, s.stroke)}`;
		out += `<div class="cv-seg" role="group" aria-label="Border look">${LOOKS.map((l) => opt("look", l, LOOK_LABEL[l], { on: s.look === l })).join("")}</div>`;
		if (shapes.some((e) => e.text)) out += `<p class="cv-pop__label">Text</p>${row("textColor", COLORS, 0, s.textColor)}`;
	}
	if (texts.length) {
		const t = texts[0];
		out += `<p class="cv-pop__label">Text color</p>${row("textColor", COLORS, 0, t.textColor)}`;
	}
	if (lines.length) {
		const l = lines[0];
		const cur = l.type === "icon" ? l.color : l.stroke;
		out += `<p class="cv-pop__label">${shapes.length || texts.length ? "Lines and icons" : "Color"}</p>${row("stroke", COLORS, 0, cur)}`;
	}
	return out;
}

function panelFor(id, sel) {
	const first = sel[0] || {};
	switch (id) {
		case "appearance":
			return `<p class="cv-pop__label">Design</p><div class="cv-pop__list">${["original", "compact"].map((v) => opt("appearance", v, v === "original" ? "Original design" : "Compact icon and label", { on: (first.appearance || "original") === v })).join("")}</div>`;
		case "shape":
			return `<p class="cv-pop__label">Shape</p><div class="cv-pop__grid">${SHAPES.map((s) => opt("shape", s, ICONS[s], { on: first.shape === s, label: SHAPE_LABEL[s] })).join("")}</div>`;
		case "color":
			return colorPanel(sel);
		case "weight":
			return `<p class="cv-pop__label">Weight</p><div class="cv-pop__list">${Object.keys(WEIGHTS)
				.map((k) => opt("weight", k, `<span class="cv-weight" style="--w:${WEIGHTS[k]}px"></span><span>${WEIGHT_LABEL[k]}</span>`, { on: (sel.find((e) => "weight" in e) || {}).weight === k }))
				.join("")}</div>`;
		case "size":
			return `<p class="cv-pop__label">Size</p><div class="cv-pop__list">${Object.keys(TEXT_SIZE_LABEL)
				.map((k) => opt("size", k, `<span class="cv-size cv-size--${k}">Aa</span><span>${TEXT_SIZE_LABEL[k]}</span>`, { on: first.size === k }))
				.join("")}</div>`;
		case "textAlign": {
			const cur = alignOf(sel.find((e) => "textAlign" in e));
			return `<p class="cv-pop__label">Text alignment</p><div class="cv-pop__list">${TEXT_ALIGNS.map((a) => opt("textAlign", a, `${ICONS[ALIGN_ICON[a]]}<span>${TEXT_ALIGN_LABEL[a]}</span>`, { on: cur === a })).join("")}</div>`;
		}
		case "textStyle": {
			const t = sel.find((e) => e.type === "text" || e.type === "shape") || {};
			const keys = { bold: "Ctrl B", italic: "Ctrl I", underline: "Ctrl U", strike: "Ctrl Shift X" };
			return `<p class="cv-pop__label">Text style</p><div class="cv-pop__grid cv-pop__grid--4">${TEXT_STYLES.map((k) => opt("textStyle", k, ICONS[k], { on: !!t[k], label: `${TEXT_STYLE_LABEL[k]} (${keys[k]})` })).join("")}</div>`;
		}
		case "fonts":
			return `<p class="cv-pop__label">Font</p><div class="cv-pop__list">${FONTS.map((f) => opt("font", f, `<span class="cv-font" style="font-family:${esc(FONT_STACK[f])}">Aa</span><span>${FONT_LABEL[f]}</span>`, { on: first.font === f })).join("")}</div>`;
		case "route":
			return `<p class="cv-pop__label">Line type</p><div class="cv-pop__list">${ROUTES.map((r) => opt("route", r, `${ICONS[r]}<span>${ROUTE_LABEL[r]}</span>`, { on: (sel.find(isLinear) || {}).route === r })).join("")}</div>`;
		case "align":
			return `<p class="cv-pop__label">Align</p><div class="cv-pop__grid cv-pop__grid--4">${[
				["left", "alignLeft", "Align left"],
				["center", "alignCenter", "Align centers"],
				["right", "alignRight", "Align right"],
				["top", "alignTop", "Align top"],
				["middle", "alignMiddle", "Align middles"],
				["bottom", "alignBottom", "Align bottom"],
				["spread-x", "distributeH", "Space evenly across"],
				["spread-y", "distributeV", "Space evenly down"],
			]
				.map(([v, icon, label]) => opt("align", v, ICONS[icon], { label }))
				.join("")}</div>`;
		case "export":
			return `<p class="cv-pop__label">Export ${cv.selected.size ? "selection" : "page"}</p><div class="cv-pop__list">${opt("export", "png", `${ICONS.image}<span>PNG picture</span>`)}${opt("export", "svg", `${ICONS.code}<span>SVG file</span>`)}</div>`;
		case "more":
			return `<div class="cv-pop__list">${opt("copy", "png", `${ICONS.copy}<span>Copy as PNG</span>`)}${opt("copy", "svg", `${ICONS.code}<span>Copy as SVG</span>`)}${opt("export", "png", `${ICONS.download}<span>Export selection</span>`)}<p class="cv-pop__label">${ICONS.order} Change order</p>${opt("order", "front", `${ICONS.front}<span>Bring to front</span>`)}${opt("order", "forward", `${ICONS.forward}<span>Bring forward</span>`)}${opt("order", "backward", `${ICONS.backward}<span>Send backward</span>`)}${opt("order", "back", `${ICONS.back}<span>Send to back</span>`)}<hr />${foldOpt(sel)}${opt("duplicate", "1", `${ICONS.duplicate}<span>Duplicate</span><kbd>Ctrl D</kbd>`)}${groupOpts(sel)}${opt("component", "1", `${ICONS.component}<span>Create component</span><kbd>Ctrl K</kbd>`)}${opt("lock", "1", `${ICONS.lock}<span>${sel.length && sel.every((e) => e.locked) ? "Unlock" : "Lock"}</span><kbd>Alt L</kbd>`)}${opt("delete", "1", `${ICONS.trash}<span>Delete</span><kbd>Del</kbd>`)}</div>`;
	}
	return "";
}

/** Collapse or Expand, for one thing that lines leave. */
function foldOpt(sel) {
	if (sel.length !== 1 || !folded().sides.has(sel[0].id)) return "";
	return sel[0].collapsed ? opt("fold", "1", `${ICONS.unfold}<span>Expand</span>`) : opt("fold", "1", `${ICONS.fold}<span>Collapse</span>`);
}

// ---- Doing it --------------------------------------------------------------------------

function apply(fn) {
	const sel = selectedEls();
	change(() => sel.forEach(fn));
	shownKey = "";
}

/** Brings the picked things to the front or back, or one step. */
export function reorder(how) {
	change(() => {
		const list = els();
		const picked = list.filter((e) => cv.selected.has(e.id));
		if (!picked.length) return;
		if (how === "front" || how === "back") {
			const rest = list.filter((e) => !cv.selected.has(e.id));
			list.splice(0, list.length, ...(how === "front" ? [...rest, ...picked] : [...picked, ...rest]));
			return;
		}
		if (how === "forward") {
			for (let i = list.length - 2; i >= 0; i--) if (cv.selected.has(list[i].id) && !cv.selected.has(list[i + 1].id)) [list[i], list[i + 1]] = [list[i + 1], list[i]];
		} else {
			for (let i = 1; i < list.length; i++) if (cv.selected.has(list[i].id) && !cv.selected.has(list[i - 1].id)) [list[i], list[i - 1]] = [list[i - 1], list[i]];
		}
	});
}

// A group lines up as one block: its things keep their places beside each
// other and the box around them all is what gets moved. Only when everything
// picked is a single group do its own things line up with each other.
function align(how) {
	const sel = selectedEls().filter((e) => !(isLinear(e) && (e.from || e.to)));
	const byId = elsById();
	const boxOf = (e) => (isLinear(e) ? lineBox(e, byId) : bounds(e));
	const around = (boxes) => boundsOf(boxes.map((b) => ({ ...b, type: "shape" })));
	const blocks = new Map();
	for (const e of sel) {
		const key = e.group || e.id;
		if (!blocks.has(key)) blocks.set(key, []);
		blocks.get(key).push(e);
	}
	const parts = blocks.size > 1 ? [...blocks.values()] : sel.map((e) => [e]);
	const units = parts.map((list) => ({ list, box: around(list.map(boxOf)) }));
	const all = around(units.map((u) => u.box));
	if (!all || units.length < 2) return;
	const move = (u, dx, dy) => u.list.forEach((e) => moveBy(e, dx, dy));
	change(() => {
		if (how === "spread-x" || how === "spread-y") {
			const x = how === "spread-x";
			const list = [...units].sort((p, q) => (x ? p.box.x - q.box.x : p.box.y - q.box.y));
			const total = list.reduce((k, u) => k + (x ? u.box.w : u.box.h), 0);
			const gap = ((x ? all.w : all.h) - total) / Math.max(1, list.length - 1);
			let at = x ? all.x : all.y;
			for (const u of list) {
				move(u, x ? at - u.box.x : 0, x ? 0 : at - u.box.y);
				at += (x ? u.box.w : u.box.h) + gap;
			}
			return;
		}
		for (const u of units) {
			const b = u.box;
			const dx = how === "left" ? all.x - b.x : how === "right" ? all.x + all.w - b.x - b.w : how === "center" ? all.x + all.w / 2 - b.x - b.w / 2 : 0;
			const dy = how === "top" ? all.y - b.y : how === "bottom" ? all.y + all.h - b.y - b.h : how === "middle" ? all.y + all.h / 2 - b.y - b.h / 2 : 0;
			move(u, dx, dy);
		}
	});
}

/** Copies of the picked things, a step down and to the right (lines between copies held to the copies). */
export function duplicate(list = selectedEls()) {
	if (!list.length) return [];
	// A frame comes with what is inside it.
	list = withHeld(els(), list);
	// Duplicating the copies again repeats the step you moved them by, so a row or a
	// stair can be made by pressing Ctrl+D over and over, as long as it stays in view.
	const from = boundsOf(list);
	const again = lastDuplicate && list.length === lastDuplicate.ids.size && list.every((e) => lastDuplicate.ids.has(e.id));
	const [dx, dy] = copyStep(from, again && [from.x - lastDuplicate.from.x, from.y - lastDuplicate.from.y], openRoom());
	const copies = cloneElements(list, dx, dy);
	change(() => els().push(...copies));
	select(copies.map((c) => c.id));
	lastDuplicate = { ids: new Set(copies.map((c) => c.id)), from };
	// The original itself was out of view: the board goes to the copy.
	const at = boundsOf(copies);
	if (!inView(at, openRoom(), 0)) showBox(at, { max: cv.view.z });
	return copies;
}
// The last duplicate: its copies' ids and the box they were copied from.
let lastDuplicate = null;

// ---- Groups --------------------------------------------------------------------------
// Things grouped share a `group` id: a tap on one picks them all, and they
// move, copy and delete together. Grouping things that are already in groups
// keeps each of them inside the new one as a smaller group (`sub`: it is what
// folds as a unit); Ungroup takes off one level at a time.

/** Whether the picked things could be grouped: two or more that aren't already one group. */
export const canGroup = (sel = selectedEls()) => sel.length > 1 && !(sel[0].group && sel.every((e) => e.group === sel[0].group));
/** Whether any picked thing is in a group. */
export const canUngroup = (sel = selectedEls()) => sel.some((e) => e.group);

/** The menu's Group and Ungroup, as far as they'd do something. */
function groupOpts(sel) {
	return `${canGroup(sel) ? opt("group", "1", `${ICONS.group}<span>Group</span><kbd>Ctrl G</kbd>`) : ""}${canUngroup(sel) ? opt("ungroup", "1", `${ICONS.ungroup}<span>Ungroup</span><kbd>Ctrl Shift G</kbd>`) : ""}`;
}

/** Makes the picked things one group (Ctrl+G). Resolves whether it did. */
export function groupSelected() {
	const sel = selectedEls();
	if (!canGroup(sel)) {
		toast(sel.length > 1 ? "Already one group" : "Pick two or more elements to group", 1200);
		return false;
	}
	const group = newId("g");
	change(() => groupInto(sel, group));
	select(sel.map((e) => e.id));
	shownKey = "";
	toast(`Grouped ${sel.length} elements (Ctrl+Shift+G to ungroup)`, 1400);
	return true;
}

/** Sets the picked things free of their groups (Ctrl+Shift+G). Resolves whether it did. */
export function ungroupSelected() {
	const sel = selectedEls();
	if (!canUngroup(sel)) {
		if (sel.length) toast("Not in a group", 1000);
		return false;
	}
	change(() => peelGroup(sel));
	shownKey = "";
	toast(sel.some((e) => e.group) ? "Took one level off the group" : "Ungrouped: each one moves on its own now", 1400);
	return true;
}

/** Locks the picked things, or unlocks them when all are locked (Alt+L). */
export function toggleLock() {
	const sel = selectedEls();
	if (!sel.length) return false;
	const lock = !sel.every((e) => e.locked);
	change(() =>
		sel.forEach((e) => {
			if (lock) e.locked = true;
			else delete e.locked;
		}),
	);
	shownKey = "";
	return lock;
}

/** Deletes the picked things (and lets go of lines held to them). */
export function deleteSelected() {
	const gone = new Set(selectedEls().filter((e) => !e.locked).map((e) => e.id));
	if (!gone.size) {
		if (cv.selected.size) toast("Locked: unlock it first (Alt+L)");
		return;
	}
	change(() => {
		const list = els();
		const keep = list.filter((e) => !gone.has(e.id));
		for (const e of keep) {
			if (!isLinear(e)) continue;
			if (e.from && gone.has(e.from.id)) e.from = null;
			if (e.to && gone.has(e.to.id)) e.to = null;
		}
		list.splice(0, list.length, ...keep);
	});
	cv.selected.clear();
	closePop();
	touchAll();
}

function onBar(e) {
	const b = e.target.closest("[data-bar]");
	if (!b) return;
	const id = b.dataset.bar;
	const sel = selectedEls();
	if (id === "more" && phone.matches) return openElementSheet(sel);
	if (POPS.includes(id) || id === "appearance") {
		if (openFor === id) return closePop();
		openPop(id, panelFor(id, sel), b);
		return;
	}
	closePop();
	switch (id) {
		case "dash": {
			const on = !sel.filter((x) => "dash" in x).every((x) => x.dash);
			apply((x) => "dash" in x && (x.dash = on));
			if (sel.some((x) => x.type === "shape")) lastStyle.shape.dash = on;
			if (sel.some(isLinear)) lastStyle.line.dash = on;
			break;
		}
		case "headStart":
		case "headEnd": {
			const k = id === "headStart" ? "startHead" : "endHead";
			const lines = sel.filter(isLinear);
			const on = !lines.every((x) => x[k]);
			change(() =>
				lines.forEach((x) => {
					x[k] = on;
					// An arrow is a line with a head; a line with one is an arrow.
					x.type = x.startHead || x.endHead ? "arrow" : "line";
				}),
			);
			lastStyle.line[k] = on;
			break;
		}
		case "pen":
		case "eraser":
			cv.pen.mode = id;
			if (cv.tool !== "draw") pointerHooks.setTool("draw");
			shownKey = "";
			schedule();
			break;
		case "pen-size": {
			const v = b.dataset.v;
			cv.pen.size = v;
			const draws = sel.filter((x) => x.type === "draw");
			if (draws.length) change(() => draws.forEach((x) => (x.pen = v)));
			shownKey = "";
			schedule();
			break;
		}
		case "changeIcon":
			pointerHooks.openIcon(null, sel[0]);
			break;
		case "openCard":
		case "openBox":
			pointerHooks.openCard(sel[0]);
			break;
		case "openComment":
			pointerHooks.openComment(sel[0]);
			break;
		case "rename":
			hooks.rename(sel[0]);
			break;
		case "organize":
			pointerHooks.organize(sel[0].id);
			break;
		case "gap": {
			// Tight to wide, one press at a time.
			const frames = sel.filter((x) => x.type === "frame" && x.layout);
			const next = FRAME_GAPS[(FRAME_GAPS.indexOf(frames[0]?.gap || 16) + 1) % FRAME_GAPS.length];
			toast(`Gap: ${next}`, 1000);
			Promise.resolve(pointerHooks.layout(frames.map((x) => x.id), undefined, next)).then(() => {
				shownKey = "";
				schedule();
			});
			break;
		}
		case "layout": {
			// Off, then row, column and grid, one press at a time.
			const frames = sel.filter((x) => x.type === "frame");
			const order = ["", ...FRAME_LAYOUTS];
			const next = order[(order.indexOf(frames[0]?.layout || "") + 1) % order.length];
			toast(next ? `Auto layout: ${next}` : "Auto layout off", 1000);
			// The button shows the new layout once it is set.
			Promise.resolve(pointerHooks.layout(frames.map((x) => x.id), next)).then(() => {
				shownKey = "";
				schedule();
			});
			break;
		}
	}
}

/** Colors the picked things (or the pen): what a swatch or the picker does. No undo step of its own. */
function colorize(act, v) {
	const sel = selectedEls();
	switch (act) {
		case "fill":
			for (const x of sel) if (x.type === "shape") x.fill = v;
			lastStyle.shape.fill = v;
			// A color picked by hand shows as picked, not washed light.
			if (isHex(v)) {
				for (const x of sel) if (x.type === "shape") x.tone = "bold";
				lastStyle.shape.tone = "bold";
			}
			break;
		case "stroke":
			for (const x of sel) {
				if (x.type === "icon") x.color = v;
				else if ("stroke" in x) x.stroke = v;
			}
			if (sel.some((x) => x.type === "shape")) lastStyle.shape.stroke = v;
			if (sel.some(isLinear)) lastStyle.line.stroke = v;
			if (sel.some((x) => x.type === "icon")) lastStyle.icon.color = v;
			if (sel.some((x) => x.type === "draw")) cv.pen.color = v;
			break;
		case "textColor":
			for (const x of sel) if ("textColor" in x) x.textColor = v;
			if (sel.some((x) => x.type === "text")) lastStyle.text.textColor = v;
			break;
		case "pen-color":
			cv.pen.color = v;
			break;
	}
	shownKey = "";
}

function onPop(e) {
	const b = e.target.closest("[data-act]");
	if (!b) return;
	runAct(b.dataset.act, b.dataset.v);
}

/** What a panel's button, or a row of the phone's sheet, does. */
function runAct(act, v) {
	const sel = selectedEls();
	const keepOpen = ["fill", "tone", "stroke", "look", "textColor", "pen-color", "textStyle"].includes(act);
	switch (act) {
		case "appearance":
			apply((x) => { if (x.type === "card" || x.type === "box") hooks.appearance(x, v); });
			break;
		case "shape":
			apply((x) => x.type === "shape" && (x.shape = v));
			break;
		case "fill":
		case "stroke":
		case "textColor":
		case "pen-color":
			change(() => colorize(act, v));
			break;
		case "tone":
			apply((x) => x.type === "shape" && (x.tone = v));
			lastStyle.shape.tone = v;
			break;
		case "look":
			apply((x) => x.type === "shape" && (x.look = v));
			lastStyle.shape.look = v;
			break;
		case "weight":
			apply((x) => "weight" in x && (x.weight = v));
			if (sel.some((x) => x.type === "shape")) lastStyle.shape.weight = v;
			if (sel.some(isLinear)) lastStyle.line.weight = v;
			break;
		case "size":
			apply((x) => {
				if (!("size" in x)) return;
				x.size = v;
				if (x.type === "text") Object.assign(x, textBox(x));
			});
			lastStyle.text.size = v;
			break;
		case "textStyle":
			toggleTextStyle(v);
			shownKey = "";
			break;
		case "textAlign":
			apply((x) => "textAlign" in x && TEXT_ALIGNS.includes(v) && (x.textAlign = v));
			break;
		case "font":
			apply((x) => {
				if (!("font" in x)) return;
				x.font = v;
				if (x.type === "text") Object.assign(x, textBox(x));
			});
			lastStyle.text.font = v;
			break;
		case "route":
			apply((x) => {
				if (!isLinear(x)) return;
				x.route = v;
				// Elbow, chosen again, lets go of the pieces shaped by hand.
				if (v === "elbow") Object.assign(x, { runs: [], runsFrom: "" });
			});
			lastStyle.line.route = v;
			break;
		case "align":
			align(v);
			break;
		case "export":
			exportPicture(v);
			break;
		case "copy":
			copyPicture(v);
			break;
		case "order":
			reorder(v);
			break;
		case "duplicate":
			duplicate();
			break;
		case "lock":
			toggleLock();
			break;
		case "group":
			groupSelected();
			break;
		case "ungroup":
			ungroupSelected();
			break;
		case "component":
			hooks.component();
			break;
		case "fold":
			if (sel[0]) pointerHooks.fold(sel[0].id);
			break;
		case "delete":
			deleteSelected();
			return;
		case "paste": {
			const run = pasteHere;
			pasteHere = null;
			closePop();
			run?.();
			return;
		}
	}
	if (keepOpen) refreshPop();
	else closePop();
}

/** Swatches stay open, showing the new pick. */
function refreshPop() {
	const p = pop();
	if (p.hidden || !openFor) return;
	const scroll = p.scrollTop;
	p.innerHTML = panelFor(openFor, selectedEls());
	p.scrollTop = scroll;
	shownKey = "";
	schedule();
}

// The picker: each move of it shows at once; letting go of it is one undo step.
function onPick(e) {
	const input = e.target instanceof HTMLInputElement && e.target.dataset.pick ? e.target : null;
	if (!input || !isHex(input.value)) return;
	begin();
	colorize(input.dataset.pick, input.value.toLowerCase());
	touchAll();
	if (e.type === "change") {
		end();
		refreshPop();
	}
}

export function initToolbar() {
	hooks.bar = paintBar;
	bar().addEventListener("click", onBar);
	pop().addEventListener("click", (e) => e.target.closest("[data-bar]") ? onBar(e) : onPop(e));
	pop().addEventListener("input", onPick);
	pop().addEventListener("change", onPick);
	// The bar doesn't take the board's pointer: a tap on it stays on it.
	for (const el of [bar(), pop()]) el.addEventListener("pointerdown", (e) => e.stopPropagation());
	pop().addEventListener("pointerdown", (e) => {
		if (e.target instanceof Element && e.target.hasAttribute("data-pop-grip")) dragPop(e);
	});
}

/** Right-click (or a long press) keeps the selection and offers its own tools beside the usual actions. */
export function openElementMenu(x, y) {
	const sel = selectedEls();
	if (!sel.length) return;
	if (phone.matches) return openElementSheet(sel);
	const tools = offersFor(sel).filter((o) => o !== "more" && o !== "|");
	openPopAt("context", `<div class="cv-context-tools">${barMarkup(tools, sel)}</div>${panelFor("more", sel)}`, x, y);
}

const KIND_LABEL = { shape: "Shape", text: "Text", draw: "Drawing", line: "Line", arrow: "Arrow", icon: "Icon", frame: "Frame", card: "Card", box: "Box", comment: "Comment", image: "Picture" };

/**
 * On a phone, More and a long press open the menu as a sheet from the bottom
 * (views/components/menu-sheet.js). The bar keeps the looks: color, size, font.
 */
function openElementSheet(sel) {
	closePop();
	const locked = sel.every((e) => e.locked);
	const row = (id, label, icon, more = {}) => ({ id, label, svg: ICONS[icon], ...more });
	const fold = sel.length === 1 && folded().sides.has(sel[0].id);
	const items = [
		row("take", "Copy", "copy", { quick: "Copy" }),
		row("put", "Paste", "paste", { quick: "Paste", disabled: !pointerHooks.canPaste() }),
		row("duplicate:1", "Duplicate", "duplicate", { quick: "Duplicate" }),
		row("delete:1", "Delete", "trash", { quick: "Delete", danger: true }),
		row("component:1", "Create component", "component"),
		...(canGroup(sel) ? [row("group:1", "Group", "group")] : []),
		...(canUngroup(sel) ? [row("ungroup:1", "Ungroup", "ungroup")] : []),
		...(fold ? [row("fold:1", sel[0].collapsed ? "Expand" : "Collapse", sel[0].collapsed ? "unfold" : "fold")] : []),
		"-",
		row("order", "Change order", "order", { sub: [row("order:front", "Bring to front", "front"), row("order:forward", "Bring forward", "forward"), row("order:backward", "Send backward", "backward"), row("order:back", "Send to back", "back")] }),
		"-",
		row("lock:1", locked ? "Unlock" : "Lock", "lock"),
		"-",
		row("copy:png", "Copy as PNG", "image"),
		row("copy:svg", "Copy as SVG", "code"),
		row("export:png", "Export selection", "download"),
	];
	openPopMenu({
		items,
		label: sel.length > 1 ? `${sel.length} things` : KIND_LABEL[sel[0].type] || "Selection",
		onPick: (id) => {
			if (id === "take") {
				if (pointerHooks.copy()) toast("Copied", 1200);
			} else if (id === "put") pointerHooks.paste();
			else runAct(...id.split(":"));
		},
	});
}

let pasteHere = null; // what the empty spot's Paste does

/** Right-click (or a long press) on an empty spot: Paste, which puts the copy there. */
export function openPlaceMenu(x, y, paste) {
	if (phone.matches) return openPopMenu({ items: [{ id: "paste", label: "Paste", svg: ICONS.paste }], label: "Canvas", onPick: paste });
	pasteHere = paste;
	openPopAt("place", `<div class="cv-pop__list">${opt("paste", "1", `${ICONS.paste}<span>Paste</span><kbd>Ctrl V</kbd>`)}</div>`, x, y);
}

// The grab bar on top of a right-click or long-press menu, as the editor's
// table menus have: drag it to move the menu off what it covers.
const GRIP = '<div class="cv-pop__grip" data-pop-grip title="Drag to move" aria-hidden="true"></div>';

/** Moves the pop with a drag on its grip, kept inside the board. */
function dragPop(e) {
	if (e.button !== 0) return;
	e.preventDefault();
	const grip = e.target;
	const p = pop();
	grip.setPointerCapture?.(e.pointerId);
	const root = dom.root.getBoundingClientRect();
	const box = p.getBoundingClientRect();
	const dx = e.clientX - box.left;
	const dy = e.clientY - box.top;
	p.classList.add("is-moving");
	const move = (ev) => {
		const left = Math.max(8, Math.min(root.width - box.width - 8, ev.clientX - dx - root.left));
		const top = Math.max(8, Math.min(root.height - box.height - 8, ev.clientY - dy - root.top));
		p.style.left = `${Math.round(left)}px`;
		p.style.top = `${Math.round(top)}px`;
	};
	const end = () => {
		p.classList.remove("is-moving");
		grip.removeEventListener("pointermove", move);
		grip.removeEventListener("pointerup", end);
		grip.removeEventListener("pointercancel", end);
	};
	grip.addEventListener("pointermove", move);
	grip.addEventListener("pointerup", end);
	grip.addEventListener("pointercancel", end);
}

/** A pop at a point on the screen, its top there, kept on the board. */
function openPopAt(id, html, x, y) {
	openPop(id, GRIP + html, { getBoundingClientRect: () => ({ left: x, top: y, width: 0 }) });
	const root = dom.root.getBoundingClientRect();
	const p = pop();
	p.style.maxHeight = `${root.height - 16}px`;
	p.style.top = `${Math.max(8, Math.min(root.height - p.offsetHeight - 8, y - root.top))}px`;
	p.style.bottom = "auto";
}
