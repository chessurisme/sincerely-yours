// No page zoom.
//
// The viewport meta and `touch-action` stop pinch and double-tap zoom on most
// browsers; Safari needs its gesture events cancelled, and a trackpad pinch on a
// computer arrives as ctrl+wheel. Text Size in Display settings is the way to
// make the app bigger. The image viewer handles its own zoom (controllers/image-viewer.js).
import { viewerStage } from "../views/image-viewer.js";

export function initNoZoom() {
	for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
		document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
	}
	document.addEventListener(
		"wheel",
		(e) => {
			if (e.ctrlKey && !viewerStage.contains(e.target)) e.preventDefault();
		},
		{ passive: false },
	);
}
