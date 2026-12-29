// Putting things on the board: icons, cards, pictures, words, copies.
import { report } from "../../models/problems.js";
import { boundsOf, snap } from "../../models/canvas-boxes.js";
import { cloneElements } from "../../models/canvas-groups.js";
import { freeSpot } from "../../models/canvas-spot.js";
import { GRID, makeElement } from "../../models/canvas.js";
import { currentPage, cv } from "../../models/canvas-session.js";
import { fileToDataURL } from "../../utils/image-compress.js";
import { CANVAS_IMAGE_CHARS } from "../../config/images.js";
import { loadBrands } from "../../views/canvas/brand-icons.js";
import { iconFinderOpen, openIconFinder } from "../../views/canvas/icon-picker.js";
import { realHeight } from "../../views/canvas/real.js";
import { textBox } from "../../views/canvas/render.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { iconNodesNow, loadIconSet } from "../../views/icons/lucide-set.js";
import { boxesMap, change, dom, els, notesMap, saveNow, select, slideTo, svgRect, toBoard, touchAll, visibleEls } from "./core.js";
import { lastStyle } from "./hand.js";
import { setTool } from "./tools.js";

/** The middle of the board on screen, as a board point. */
export function middle() {
	const b = svgRect();
	return toBoard(b.left + b.width / 2, b.top + b.height / 2);
}

function place(el, at = middle()) {
	el.x = snap(at[0] - el.w / 2, cv.snap);
	el.y = snap(at[1] - el.h / 2, cv.snap);
	change(() => els().push(el));
	select([el.id]);
}

let iconSpot = null; // where a new icon goes
export function openIcon(at, el) {
	iconSpot = at || null;
	const current = el && el.type === "icon" ? el : null;
	openIconFinder({
		current: current ? current.icon : "",
		onPick: ({ icon, nodes, filled }) => {
			if (cv.tool === "icon") setTool("select");
			if (current) {
				change(() => Object.assign(current, { icon, nodes, filled }));
				return;
			}
			const elNew = makeElement("icon", { icon, nodes, filled, w: 48, h: 48, ...lastStyle.icon });
			place(elNew, iconSpot || middle());
		},
	});
	setTimeout(() => {
		// Closed without a pick: the tool goes back.
		const check = () => {
			if (iconFinderOpen()) return setTimeout(check, 300);
			if (cv.tool === "icon") setTool("select");
		};
		check();
	}, 300);
}

// Cards and boxes go on the board in their own design, as tall as they stand at that width.
export const REAL_SIZE = 224;
export function realSize(kind, id) {
	const h = realHeight(kind, id, { notes: notesMap(), boxes: boxesMap() }, dom.root, REAL_SIZE);
	return h || (kind === "card" ? 160 : 260);
}

/** The part of the board in view beside the tools and the open cards drawer, in board units. */
function openRoom() {
	const b = svgRect();
	let left = b.left, right = b.right;
	if (b.width > 640) {
		left += 72; // the tools
		const drawer = $("#cv-cards");
		if (!drawer.hidden) right = Math.min(right, drawer.getBoundingClientRect().left - 8);
	}
	// Hardly any room beside the drawer: cards go in the middle, under it.
	if (right - left < 260) [left, right] = [b.left, b.right];
	const [x, y] = toBoard(left, b.top), [x2, y2] = toBoard(right, b.bottom);
	return { x, y, w: x2 - x, h: y2 - y };
}

/** Puts a card at `at`, or, with none given, in a free spot in view, beside the cards already there. */
export function addCard(id, at) {
	const appearance = $("#cv-appearance").value;
	const el = makeElement("card", { noteId: id, appearance, w: REAL_SIZE, h: appearance === "compact" ? 150 : realSize("card", id) });
	if (at) return place(el, at);
	const [x, y] = freeSpot(el, openRoom(), visibleEls());
	place(el, [x + el.w / 2, y + el.h / 2]);
	slideTo(el);
}

export async function addPictures(files, at = middle()) {
	const pics = [...files].filter((f) => f.type.startsWith("image/"));
	const doc = cv.doc, page = currentPage();
	let x = 0;
	for (const f of pics) {
		let src;
		try {
			src = await fileToDataURL(f, { profile: "canvas" });
			// Vectors are rasterized for the board; animation keeps its original frames.
			if (/^data:image\/svg\+xml[;,]/i.test(src)) {
				const png = await rasterize(src);
				if (!png) throw new Error("This picture couldn't be read");
				const blob = await (await fetch(png)).blob();
				src = await fileToDataURL(blob, { profile: "canvas" });
			}
			if (!src || src.length > CANVAS_IMAGE_CHARS || !/^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(src)) throw new Error("This picture couldn't be made small enough for the canvas");
		} catch (error) {
			report("A picture could not be put on the canvas", error, { level: "warn", part: "Canvas" });
			toast(error.message || "This picture couldn't be inserted");
			continue;
		}
		if (!cv.active || cv.doc !== doc || currentPage() !== page) return;
		const size = await imageSize(src);
		if (!cv.active || cv.doc !== doc || currentPage() !== page) return;
		const k = Math.min(1, 420 / Math.max(size.w, size.h, 1));
		const el = makeElement("image", { src, w: Math.round(size.w * k), h: Math.round(size.h * k), iw: size.w, ih: size.h });
		place(el, [at[0] + x, at[1]]);
		x += el.w + GRID;
	}
}

function imageSize(src) {
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => resolve({ w: img.naturalWidth || 200, h: img.naturalHeight || 200 });
		img.onerror = () => resolve({ w: 200, h: 200 });
		img.src = src;
	});
}

async function rasterize(src) {
	const img = new Image();
	img.src = src;
	try {
		await img.decode();
	} catch (_) {
		return "";
	}
	const k = Math.min(1, 1600 / Math.max(img.naturalWidth || 400, img.naturalHeight || 400));
	const c = document.createElement("canvas");
	c.width = Math.max(1, Math.round((img.naturalWidth || 400) * k));
	c.height = Math.max(1, Math.round((img.naturalHeight || 400) * k));
	c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
	return c.toDataURL("image/png");
}

export function addText(text, at = middle()) {
	const el = makeElement("text", { text: text.slice(0, 4000), ...lastStyle.text });
	Object.assign(el, textBox(el));
	place(el, at);
}

/** Pastes elements (copies, with new ids) around a point. */
export function pasteEls(list, at) {
	const box = boundsOf(list);
	if (!box) return;
	const dx = at ? snap(at[0] - box.w / 2, cv.snap) - box.x : 0;
	const dy = at ? snap(at[1] - box.h / 2, cv.snap) - box.y : 0;
	const copies = cloneElements(list, dx, dy);
	change(() => els().push(...copies));
	select(copies.map((c) => c.id));
	fillIcons(copies);
}

/** Icons from code or a paste that have only a name get their drawing. */
export async function fillIcons(list) {
	const need = list.filter((e) => e.type === "icon" && e.icon && !e.nodes.length);
	if (!need.length) return;
	try {
		if (need.some((e) => e.icon.startsWith("lucide:"))) await loadIconSet();
		const brands = need.some((e) => e.icon.startsWith("brand:")) ? await loadBrands() : [];
		for (const e of need) {
			if (e.icon.startsWith("lucide:")) e.nodes = iconNodesNow(e.icon.slice(7));
			else {
				const b = brands.find((x) => x.slug === e.icon.slice(6));
				if (b) {
					e.nodes = [["path", { d: b.path }]];
					e.filled = true;
				}
			}
		}
		touchAll();
		cv.unsaved = true;
		saveNow();
	} catch (e) {
		report("Some canvas icons did not load", e, { level: "warn", part: "Canvas" });
		/* offline: they show as a dashed box until online */
	}
}
