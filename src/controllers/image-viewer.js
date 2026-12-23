// The image viewer's gestures: pinch, wheel, drag, double-tap and swipe, and
// its buttons and keys.
import { noteFileName } from "../models/note-text.js";
import { session } from "../models/reader-session.js";
import { downloadImage } from "../utils/image-compress.js";
import { toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { applyView, clampView, closeViewer, gesture, pointers, shapeViewer, stageCenter, stepViewer, view, viewer, viewerImg, viewerIndex, viewerLevel, viewerSet, viewerStage, zoomAt } from "../views/image-viewer.js";
import { colorName } from "../utils/palette.js";
import { rubberBand } from "../utils/motion.js";

function endPointer(e) {
	if (!pointers.has(e.pointerId)) return;
	pointers.delete(e.pointerId);
	viewer.classList.remove("viewer--dragging");
	if (pointers.size < 2) gesture.pinch = null;
	// A zoomed picture pulled past its edge springs back inside on release.
	if (gesture.pan && gesture.pan.moved && !gesture.pan.swipe && pointers.size === 0) {
		const x = view.x;
		const y = view.y;
		clampView();
		if (x !== view.x || y !== view.y) applyView(true);
	}
	if (gesture.pan && gesture.pan.swipe && pointers.size === 0) {
		const dx = e.clientX - gesture.pan.x;
		// A long drag, or a short quick flick, turns the page.
		const far = Math.abs(dx) > viewerStage.clientWidth * 0.2 || (Math.abs(dx) > 40 && Date.now() - gesture.pan.t < 300);
		if (!(e.type === "pointerup" && far && stepViewer(dx < 0 ? 1 : -1))) {
			view.x = 0;
			applyView(true);
		}
		gesture.pan = null;
		return;
	}
	if (e.type === "pointerup" && gesture.pan && !gesture.pan.moved && pointers.size === 0) {
		const now = Date.now();
		if (now - gesture.lastTap < 300) {
			// Double tap / click: zoom in on that spot, or back out.
			zoomAt(view.scale > 1.001 ? 1 : 2.5, e.clientX, e.clientY, true);
			gesture.lastTap = 0;
		} else {
			gesture.lastTap = now;
			// A single tap on the dark backdrop (not the image) closes the viewer.
			const onImage = e.target === viewerImg;
			if (!onImage && view.scale <= 1.001) {
				setTimeout(() => {
					if (gesture.lastTap === now) closeViewer();
				}, 300);
			}
		}
	}
	if (pointers.size === 1) {
		const [rest] = [...pointers.values()];
		gesture.pan = { x: rest.x, y: rest.y, vx: view.x, vy: view.y, moved: true };
	} else if (pointers.size === 0) {
		gesture.pan = null;
	}
}

// ---- The color dropper ------------------------------------------------------
//
// Chrome and Edge have a dropper that picks from anywhere on screen; elsewhere
// the next tap on the picture reads that pixel (pictures from another site
// that won't share their pixels can't be read).

function stopPicking() {
	viewer.classList.remove("viewer--picking");
	$("#viewer-dropper").setAttribute("aria-pressed", "false");
}

async function startPicking() {
	if (window.EyeDropper) {
		try {
			const { sRGBHex } = await new window.EyeDropper().open();
			showPicked(sRGBHex);
		} catch (_) {
			// Escape: nothing picked.
		}
		return;
	}
	const on = !viewer.classList.contains("viewer--picking");
	viewer.classList.toggle("viewer--picking", on);
	$("#viewer-dropper").setAttribute("aria-pressed", String(on));
	if (on) toast("Tap the picture to pick a color");
}

/** The color of the picture's pixel under (x, y) on screen, as #rrggbb; "" if it can't be read. */
function pixelAt(x, y) {
	const r = viewerImg.getBoundingClientRect();
	const px = Math.floor(((x - r.left) / r.width) * viewerImg.naturalWidth);
	const py = Math.floor(((y - r.top) / r.height) * viewerImg.naturalHeight);
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 1;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	try {
		ctx.drawImage(viewerImg, px, py, 1, 1, 0, 0, 1, 1);
		const [red, green, blue] = ctx.getImageData(0, 0, 1, 1).data;
		return `#${[red, green, blue].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
	} catch (_) {
		return "";
	}
}

/** Shows the picked color (swatch, name, value) and copies it. */
async function showPicked(hex) {
	hex = hex.toLowerCase();
	const out = $("#viewer-picked");
	out.innerHTML = `<span class="viewer__picked-dot"></span><span class="viewer__picked-text"></span>`;
	out.firstElementChild.style.setProperty("--c", hex);
	out.lastElementChild.textContent = hex;
	const words = out.lastElementChild;
	out.hidden = false;
	// The chip says it was copied: a toast would sit on top of it.
	const copied = navigator.clipboard ? navigator.clipboard.writeText(hex).then(() => true, () => false) : false;
	const name = await colorName(hex).catch(() => "");
	words.textContent = [name, hex].filter(Boolean).join(" · ") + ((await copied) ? " copied" : "");
}

export function initImageViewer() {
	$("#viewer-close").addEventListener("click", closeViewer);
	$("#viewer-download").addEventListener("click", () => {
		if (!viewerImg.src) return;
		const base = session.note ? noteFileName(session.note) : "image";
		downloadImage(viewerImg.src, base).catch(() => toast("Could not save this image"));
	});

	// Pictures never bring up the browser's own press menu (save, share, open in
	// a new tab) or drag out of the page: the app's long-press menu, the viewer's
	// download button and the editor's image buttons do those jobs. In the
	// editor (ProseMirror) a picture still drags, to move it in the note.
	document.addEventListener("contextmenu", (e) => {
		if (e.target.closest && e.target.closest("img")) e.preventDefault();
	});
	document.addEventListener("dragstart", (e) => {
		if (e.target.closest && e.target.closest("img") && !e.target.closest(".ProseMirror")) e.preventDefault();
	});
	$("#viewer-in").addEventListener("click", () => zoomAt(view.scale * 1.5, ...stageCenter(), true));
	$("#viewer-out").addEventListener("click", () => zoomAt(view.scale / 1.5, ...stageCenter(), true));
	viewerLevel.addEventListener("click", () => zoomAt(1, ...stageCenter(), true));
	viewerImg.addEventListener("load", () => {
		applyView();
		shapeViewer();
	});
	$("#viewer-dropper").addEventListener("click", startPicking);
	// Picking a color where the browser has no screen-wide dropper: a tap on the picture.
	viewerImg.addEventListener("click", (e) => {
		if (!viewer.classList.contains("viewer--picking")) return;
		e.stopPropagation();
		const hex = pixelAt(e.clientX, e.clientY);
		stopPicking();
		if (hex) showPicked(hex);
		else toast("This picture's colors can't be read here");
	});
	$("#viewer-prev").addEventListener("click", () => stepViewer(-1));
	$("#viewer-next").addEventListener("click", () => stepViewer(1));
	document.addEventListener("keydown", (e) => {
		if (viewer.hidden || !location.hash.startsWith("#/note/") || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
		e.preventDefault();
		stepViewer(e.key === "ArrowLeft" ? -1 : 1);
	});

	viewerStage.addEventListener(
		"wheel",
		(e) => {
			e.preventDefault();
			// Trackpad pinch arrives as ctrl+wheel with small deltas; a mouse wheel as larger steps.
			const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
			zoomAt(view.scale * factor, e.clientX, e.clientY);
		},
		{ passive: false },
	);

	viewerStage.addEventListener("pointerdown", (e) => {
		// Picking a color, or a spot for a pin, waits for the tap.
		if (viewer.classList.contains("viewer--picking") || viewer.classList.contains("viewer--pinning")) return;
		viewerStage.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			gesture.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale: view.scale };
			gesture.pan = null;
		} else if (pointers.size === 1) {
			gesture.pan = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false, t: Date.now() };
		}
	});
	viewerStage.addEventListener("pointermove", (e) => {
		if (!pointers.has(e.pointerId)) return;
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (gesture.pinch && pointers.size >= 2) {
			const [a, b] = [...pointers.values()];
			const dist = Math.hypot(a.x - b.x, a.y - b.y);
			zoomAt(gesture.pinch.scale * (dist / gesture.pinch.dist), (a.x + b.x) / 2, (a.y + b.y) / 2);
		} else if (gesture.pan) {
			const dx = e.clientX - gesture.pan.x;
			const dy = e.clientY - gesture.pan.y;
			if (Math.hypot(dx, dy) > 4 && !gesture.pan.moved) {
				gesture.pan.moved = true;
				// At 100%, a sideways drag is a swipe to the next / previous image.
				gesture.pan.swipe = view.scale <= 1.001 && viewerSet.length > 1 && Math.abs(dx) > Math.abs(dy);
			}
			if (gesture.pan.swipe) {
				// The image follows the finger; past either end it drags with resistance.
				const blocked = dx > 0 ? viewerIndex === 0 : viewerIndex === viewerSet.length - 1;
				view.x = blocked ? rubberBand(dx, viewerStage.clientWidth / 2) : dx;
				applyView();
			} else if (view.scale > 1.001 && gesture.pan.moved) {
				viewer.classList.add("viewer--dragging");
				view.x = gesture.pan.vx + dx;
				view.y = gesture.pan.vy + dy;
				clampView(true);
				applyView();
			}
		}
	});
	// The room around the picture closes it too, like the backdrop beside it.
	viewer.addEventListener("click", (e) => {
		if (e.target === viewer && view.scale <= 1.001 && !viewer.matches(".viewer--picking, .viewer--pinning")) closeViewer();
	});
	// The picture takes the room the foot leaves: a caption or the colors make it taller.
	new ResizeObserver(([entry]) => {
		const height = entry.borderBoxSize[0].blockSize;
		if (viewer.hidden || !height) return;
		viewer.style.setProperty("--foot-h", `${Math.ceil(height)}px`);
		clampView();
		applyView();
	}).observe($("#viewer-foot"));
	viewerStage.addEventListener("pointerup", endPointer);
	viewerStage.addEventListener("pointercancel", endPointer);
	window.addEventListener("resize", () => {
		if (!viewer.hidden) {
			clampView();
			applyView();
		}
	});
}
