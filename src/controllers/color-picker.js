// Picking a color from the open picture: a finger or the mouse moves the loupe
// (views/color-loupe.js), the arrows move it one square, the check picks. A
// mouse's click picks at once. Loaded on the first tap of the dropper.
import { CELLS, cellSize, onPicture, toHex } from "../models/color-loupe.js";
import { sharedCopy } from "../utils/palette.js";
import { drawLoupe, loupeEl, moveLoupe, sayLoupe } from "../views/color-loupe.js";
import { toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { viewer, viewerImg, viewerStage } from "../views/image-viewer.js";

const STEPS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const KEYS = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

const cells = document.createElement("canvas");
cells.width = cells.height = CELLS;
const ctx = cells.getContext("2d", { willReadFrequently: true });

let now = null; // the picking under way: { el, source, spot, hex, onPick, off }
let asked = 0; // the newest tap on the dropper: a slow copy never opens an older one

/** Whether a picture's pixels can be read (another site's can't, unless it shares them). */
function readable(img) {
	try {
		ctx.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
		ctx.getImageData(0, 0, 1, 1);
		return true;
	} catch (_) {
		// A canvas that held such a picture stays closed until it is made again.
		cells.width = CELLS;
		return false;
	}
}

/** How many of the source's pixels one square covers, as the picture shows now. */
const squareOf = () => cellSize(now.source.naturalWidth, viewerImg.getBoundingClientRect().width);

let frame = 0;
function draw() {
	frame = 0;
	if (!now) return;
	const { el, source, spot } = now;
	const rect = viewerImg.getBoundingClientRect();
	const room = viewer.getBoundingClientRect();
	moveLoupe(el, rect.left - room.left + (spot.x / source.naturalWidth) * rect.width, rect.top - room.top + (spot.y / source.naturalHeight) * rect.height);
	const size = squareOf();
	// See-through parts, and past the picture's edge, show the room behind it.
	ctx.fillStyle = getComputedStyle(viewer).backgroundColor;
	ctx.fillRect(0, 0, CELLS, CELLS);
	ctx.drawImage(source, spot.x - (size * CELLS) / 2, spot.y - (size * CELLS) / 2, size * CELLS, size * CELLS, 0, 0, CELLS, CELLS);
	const middle = (CELLS - 1) / 2;
	now.hex = toHex(ctx.getImageData(middle, middle, 1, 1).data);
	drawLoupe(el, cells, now.hex);
	clearTimeout(now.saying);
	now.saying = setTimeout(() => now && sayLoupe(now.el, now.hex), 400);
}
const redraw = () => (frame ||= requestAnimationFrame(draw));

function moveTo(e) {
	const rect = viewerImg.getBoundingClientRect();
	const { naturalWidth: width, naturalHeight: height } = now.source;
	now.spot = onPicture({ x: ((e.clientX - rect.left) / rect.width) * width, y: ((e.clientY - rect.top) / rect.height) * height }, width, height);
	redraw();
}

function nudge(dir) {
	const size = squareOf();
	const [x, y] = STEPS[dir];
	now.spot = onPicture({ x: now.spot.x + x * size, y: now.spot.y + y * size }, now.source.naturalWidth, now.source.naturalHeight);
	redraw();
}

function stop() {
	asked++;
	if (!now) return;
	const { el, off, saying } = now;
	now = null;
	off.abort();
	clearTimeout(saying);
	const held = el.contains(document.activeElement);
	el.remove();
	viewer.classList.remove("viewer--picking");
	const dropper = $("#viewer-dropper");
	dropper.setAttribute("aria-pressed", "false");
	if (held && !viewer.hidden) dropper.focus({ preventScroll: true });
}

function pick() {
	if (frame) cancelAnimationFrame(frame);
	draw(); // the spot as it is now, not a frame ago
	const { hex, onPick } = now;
	stop();
	onPick(hex);
}

function onKey(e) {
	const dir = KEYS[e.key];
	if (!dir && e.key !== "Escape") return;
	// Taken before the viewer's own keys: they step to the next picture, or close it.
	e.preventDefault();
	e.stopImmediatePropagation();
	if (dir) nudge(dir);
	else stop();
}

function start(source, onPick) {
	const el = loupeEl();
	const off = new AbortController();
	const { signal } = off;
	now = { el, source, spot: { x: source.naturalWidth / 2, y: source.naturalHeight / 2 }, hex: "", onPick, off, saying: 0 };
	viewer.classList.remove("viewer--pinning");
	$("#viewer-pin").setAttribute("aria-pressed", "false");
	$("#viewer-picked").hidden = true;
	viewer.classList.add("viewer--picking");
	$("#viewer-dropper").setAttribute("aria-pressed", "true");
	viewer.append(el);
	draw();
	el.querySelector("[data-loupe=pick]").focus({ preventScroll: true });

	el.addEventListener("click", (e) => {
		const act = e.target.closest("[data-loupe]")?.dataset.loupe;
		if (act === "pick") pick();
		else if (act === "cancel") stop();
		else if (act) nudge(act);
	});
	let held = false;
	viewerStage.addEventListener("pointerdown", (e) => {
		if (e.button > 0 || !e.isPrimary) return;
		held = true;
		viewerStage.setPointerCapture(e.pointerId);
		moveTo(e);
	}, { signal });
	viewerStage.addEventListener("pointermove", (e) => {
		if (!e.isPrimary || (e.pointerType !== "mouse" && !held)) return;
		// With a mouse the pill would run from the pointer: its click picks instead.
		el.classList.toggle("loupe--mouse", e.pointerType === "mouse");
		moveTo(e);
	}, { signal });
	viewerStage.addEventListener("pointerup", (e) => {
		if (!held || !e.isPrimary) return;
		held = false;
		if (e.pointerType === "mouse") pick();
	}, { signal });
	viewerStage.addEventListener("pointercancel", () => (held = false), { signal });
	// Zoomed or resized under it, the loupe stays on its spot.
	new MutationObserver((_, watch) => (signal.aborted ? watch.disconnect() : redraw())).observe(viewerImg, { attributes: true, attributeFilter: ["style"] });
	viewerImg.addEventListener("transitionend", redraw, { signal });
	window.addEventListener("resize", redraw, { signal });
	window.addEventListener("keydown", onKey, { signal, capture: true });
	$("#viewer-pin").addEventListener("click", stop, { signal, capture: true });
	for (const gone of ["sy-viewer-picture", "sy-viewer-closed"]) viewer.addEventListener(gone, stop, { signal });
}

/** Opens the picker on the picture in the viewer, or puts it away. `onPick(hex)` gets the color. */
export async function togglePicker(onPick) {
	if (now) return stop();
	const turn = ++asked;
	if (!viewerImg.naturalWidth) return;
	const { src } = viewerImg;
	const source = readable(viewerImg) ? viewerImg : await sharedCopy(src);
	// Another picture, or none, by the time the copy is in.
	if (turn !== asked || viewer.hidden || viewerImg.src !== src) return;
	if (source) return start(source, onPick);
	// Its site won't share it: the browser's own dropper reads the screen, where there is one.
	if (!window.EyeDropper) return void toast("This picture's colors can't be read here");
	try {
		onPick((await new window.EyeDropper().open()).sRGBHex);
	} catch (_) {
		// Escape: nothing picked.
	}
}
