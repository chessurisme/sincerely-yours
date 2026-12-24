// A phone's drawer pushed shut by a finger: it follows the finger, and the page
// behind grows back with it; let go, it shuts or eases open again.
import { drawerOpen, isDrawer, placeDrawer, setDrawer, side, sideBackdrop } from "../views/side.js";

const START_PX = 8;
const FLICK = 0.35; // px per ms: a quick push decides, wherever it stops
const root = document.documentElement;

export function initSideDrag() {
	let dragged = false;
	const down = (e) => {
		dragged = false;
		if (e.pointerType === "mouse" || !e.isPrimary || !isDrawer() || !drawerOpen() || e.target.closest("input")) return;
		const id = e.pointerId;
		const downX = e.clientX;
		const downY = e.clientY;
		let from = null; // where the finger was when the drag began
		let width = 0;
		let p = 1;
		let speed = 0;
		let last = { x: downX, t: e.timeStamp };
		const move = (ev) => {
			if (ev.pointerId !== id) return;
			if (from === null) {
				const dx = Math.abs(ev.clientX - downX);
				const dy = Math.abs(ev.clientY - downY);
				if (Math.max(dx, dy) < START_PX) return;
				// Up or down scrolls the list, and a pin held and lifted is being moved (pin-order.js).
				if (dy > dx || root.classList.contains("pin-dragging")) return stop();
				from = ev.clientX;
				width = side.offsetWidth;
				dragged = true;
			}
			const dt = ev.timeStamp - last.t;
			if (dt > 0) {
				speed = (ev.clientX - last.x) / dt;
				last = { x: ev.clientX, t: ev.timeStamp };
			}
			p = Math.min(1, Math.max(0, 1 + (ev.clientX - from) / width));
			placeDrawer(p);
		};
		const up = (ev) => {
			if (ev.pointerId !== id) return;
			stop();
			if (from === null) return;
			// A finger that stopped before it lifted isn't a flick.
			if (ev.timeStamp - last.t > 80) speed = 0;
			const shut = ev.type === "pointerup" && (Math.abs(speed) > FLICK ? speed < 0 : p < 0.5);
			placeDrawer(null);
			if (shut) setDrawer(false);
		};
		function stop() {
			removeEventListener("pointermove", move);
			removeEventListener("pointerup", up);
			removeEventListener("pointercancel", up);
		}
		addEventListener("pointermove", move);
		addEventListener("pointerup", up);
		addEventListener("pointercancel", up);
	};
	for (const el of [side, sideBackdrop]) {
		el.addEventListener("pointerdown", down);
		// The end of a drag is not a tap on what lay under the finger.
		el.addEventListener("click", (e) => {
			if (!dragged) return;
			dragged = false;
			e.stopImmediatePropagation();
			e.preventDefault();
		}, true);
	}
}
