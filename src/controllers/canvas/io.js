// The Canvas out: what's picked (or a whole page) as a picture, copied or
// saved as PNG or SVG.
import { noted, report } from "../../models/problems.js";
import { cv } from "../../models/canvas-session.js";
import { picture } from "../../views/canvas/render.js";
import { toast } from "../../views/components/sheet.js";
import { saveBlob } from "../../utils/download.js";
import { boxesMap, els, elsById, notesMap, selectedEls, theme } from "./core.js";

/** The elements to export: what's picked, with what's inside picked frames; else the page. */
function exportEls(all) {
	if (all || !cv.selected.size) return els();
	const sel = selectedEls();
	const frames = sel.filter((e) => e.type === "frame");
	if (!frames.length) return sel;
	const ids = new Set(sel.map((e) => e.id));
	for (const f of frames) {
		for (const el of els()) {
			if (ids.has(el.id) || el.type === "frame") continue;
			const inside = el.x >= f.x && el.y >= f.y && el.x + el.w <= f.x + f.w && el.y + el.h <= f.y + f.h;
			if (inside) ids.add(el.id);
		}
	}
	return els().filter((e) => ids.has(e.id));
}

function svgOf(all) {
	const list = exportEls(all);
	// In the canvas's own theme: a dark board is copied and saved dark.
	return picture(list, { theme: theme(), byId: elsById(), notes: notesMap(), boxes: boxesMap() });
}

/** An SVG picture as a PNG, twice its size for sharp screens. */
async function pngOf(pic, scale = 2) {
	const max = 8192;
	const k = Math.min(scale, max / Math.max(pic.w, pic.h));
	const url = URL.createObjectURL(new Blob([pic.svg], { type: "image/svg+xml" }));
	try {
		const img = new Image();
		img.decoding = "async";
		img.src = url;
		await img.decode();
		const c = document.createElement("canvas");
		c.width = Math.max(1, Math.round(pic.w * k));
		c.height = Math.max(1, Math.round(pic.h * k));
		const g = c.getContext("2d");
		g.drawImage(img, 0, 0, c.width, c.height);
		return await new Promise((resolve) => c.toBlob(resolve, "image/png"));
	} finally {
		URL.revokeObjectURL(url);
	}
}

const fileName = (ext) => `${(cv.title || "canvas").replace(/[\\/:*?"<>|]+/g, " ").trim() || "canvas"}${cv.selected.size ? " (selection)" : ""}.${ext}`;

/** Saves what's picked (or the page) as a file. */
export async function exportPicture(format = "png", { all = false } = {}) {
	const pic = svgOf(all);
	if (!pic) return toast("Nothing to export yet");
	if (format === "svg") return saveBlob(fileName("svg"), new Blob([pic.svg], { type: "image/svg+xml" }));
	const blob = await pngOf(pic).catch(noted("The canvas picture could not be made", { part: "Canvas" }, null));
	if (!blob) return toast("Couldn't make the picture");
	saveBlob(fileName("png"), blob);
}

/** Copies what's picked as a PNG picture or as SVG text. */
export async function copyPicture(format = "png") {
	const pic = svgOf(false);
	if (!pic) return toast("Nothing to copy");
	try {
		if (format === "svg") {
			await navigator.clipboard.writeText(pic.svg);
			toast("Copied as SVG");
			return;
		}
		if (!window.ClipboardItem) throw new Error("no ClipboardItem");
		// Safari wants the item made right away, with the picture still to come.
		await navigator.clipboard.write([new ClipboardItem({ "image/png": pngOf(pic) })]);
		toast("Copied as PNG");
	} catch (e) {
		report("The canvas could not be copied", e, { level: "warn", part: "Copy" });
		toast(format === "svg" ? "Couldn't copy here" : "This browser can't copy pictures; try Export instead");
	}
}
