// A pinch never zooms the app: a finger's is stopped by touch-action on <html>
// (styles/base/elements.css), a touchpad's here. The canvas, the star map and the
// picture viewer read their own pinches first. Ctrl with + or the wheel still
// makes everything bigger, for eyes that need it.
let ctrlHeld = false;

export function initNoZoom() {
	const held = (e) => (ctrlHeld = e.ctrlKey);
	window.addEventListener("keydown", held, true);
	window.addEventListener("keyup", held, true);
	window.addEventListener("blur", () => (ctrlHeld = false));
	// A touchpad's pinch arrives as a wheel with ctrlKey set and no key pressed.
	window.addEventListener("wheel", (e) => e.ctrlKey && !ctrlHeld && e.preventDefault(), { passive: false });
	// Safari on a Mac has its own event for it.
	window.addEventListener("gesturestart", (e) => e.preventDefault());
}
