// Reads the main colors of every card's picture, a card at a time while the
// browser is idle, so the search can find pictures by color
// (models/picture-colors.js). A picture kept in the note, pasted into it, or
// a link's cover is made tiny and its pixels counted; a link whose site
// won't share its picture is left without colors.
//
// It starts when the search box is first used and after the app has
// settled, picks up where it left off, and reads a card again only when its
// picture changes.
import { report } from "../models/problems.js";
import * as attFiles from "./attachments.js";
import { db } from "../models/db.js";
import { loadPictureColors, mainColors, pictureColorsData, pictureColorsFor, prunePictureColors, setPictureColors } from "../models/picture-colors.js";
import { pictureHash, pictureSources } from "../models/space.js";
import { state } from "../models/state.js";

const KEY = "pictureColors";
const SIDE = 24; // the tiny copy's side, in pixels
const SAVE_EVERY = 12; // cards read between saves
const SLICE_MS = 8; // the most the check runs before letting the page answer

let loaded = null;
let running = false;

/** The colors as stored, once. */
export function loadColors() {
	if (!loaded) loaded = db.getSetting(KEY, {}).then(loadPictureColors, () => loadPictureColors({}));
	return loaded;
}

async function blobOf(src) {
	if (src.startsWith("file:")) return attFiles.blobFor(src.slice(5));
	if (src.startsWith("data:")) return (await fetch(src)).blob();
	const res = await fetch(src, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
	if (!res.ok) throw new Error("picture");
	return res.blob();
}

async function colorsOf(src) {
	const blob = await blobOf(src);
	if (!blob) return [];
	// Made tiny while it's decoded, off the page's own thread: drawing a whole
	// 1600 px picture down to 24 px here held the page up for each card.
	const bitmap = await createImageBitmap(blob, { resizeWidth: SIDE, resizeHeight: SIDE, resizeQuality: "low" }).catch(() => createImageBitmap(blob));
	const canvas = document.createElement("canvas");
	canvas.width = SIDE;
	canvas.height = SIDE;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	ctx.drawImage(bitmap, 0, 0, SIDE, SIDE);
	bitmap.close?.();
	return mainColors(ctx.getImageData(0, 0, SIDE, SIDE).data);
}

const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 1500 }) : setTimeout(r, 60)));

/**
 * Reads the colors of every card's first picture that hasn't been read (or
 * whose picture changed). Safe to call often: one run at a time, and a run
 * with nothing to do ends at once.
 */
export async function indexPictureColors() {
	if (running) return;
	running = true;
	try {
		await loadColors();
		let unsaved = prunePictureColors(new Set(state.notes.map((n) => n.id))) ? 1 : 0;
		let since = performance.now();
		for (const n of state.notes.slice()) {
			// The first look at a pasted picture reads all of it: a break now
			// and then, so a tap on the search box never waits for every card.
			if (performance.now() - since > SLICE_MS) {
				await idle();
				since = performance.now();
			}
			const src = pictureSources(n)[0];
			if (!src) continue;
			const hash = pictureHash(n);
			if (pictureColorsFor(n.id) === hash) continue;
			// A link's picture can't be fetched offline: left for next time.
			if (src.startsWith("https:") && !navigator.onLine) continue;
			await idle();
			let colors = [];
			try {
				colors = await colorsOf(src);
			} catch (e) {
				report("A picture's colors could not be read", e, { level: "warn", part: "Files" });
				// Can't be read (a site that won't share it, or offline): no colors, and not asked again for this picture.
			}
			setPictureColors(n.id, hash, colors);
			since = performance.now();
			if (++unsaved >= SAVE_EVERY) {
				await db.setSetting(KEY, pictureColorsData());
				unsaved = 0;
			}
		}
		if (unsaved) await db.setSetting(KEY, pictureColorsData());
	} finally {
		running = false;
	}
}
