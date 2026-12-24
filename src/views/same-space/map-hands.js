// A mouse, fingers or a key on the map: dragging a star, moving the sky, zooming, choosing.
export function wireHands(el, { svg, stars }, nodes, camera, motion, choice) {
	const pointers = new Map();
	let press = null; // { star, x, y, moved }
	let pinch = null;
	stars.addEventListener("pointermove", (e) => { const star = e.target.closest("[data-star]"); if (star && !motion.held() && !pointers.size && e.pointerType === "mouse") choice.highlight(Number(star.dataset.star)); });
	stars.addEventListener("pointerleave", () => { if (!motion.held()) choice.settle(); });

	svg.addEventListener("pointerdown", (e) => {
		svg.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: camera.view.k };
			motion.hold(null);
			press = null;
			return;
		}
		const s = e.target.closest("[data-star]");
		press = { star: s ? Number(s.dataset.star) : -1, x: e.clientX, y: e.clientY, moved: false };
	});
	svg.addEventListener("pointermove", (e) => {
		const last = pointers.get(e.pointerId);
		if (!last) return;
		const now = { x: e.clientX, y: e.clientY };
		pointers.set(e.pointerId, now);
		if (pointers.size === 2 && pinch) {
			const [a, b] = [...pointers.values()];
			camera.zoomAt((pinch.k * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
			motion.wake();
			return;
		}
		if (!press) return;
		if (!press.moved && Math.hypot(now.x - press.x, now.y - press.y) > 4) {
			press.moved = true;
			if (press.star >= 0) {
				motion.hold(nodes[press.star]);
				el.classList.add("constellation--dragging");
				// The held star and its threads stay lit while the rest fade back.
				choice.highlight(press.star);
			}
		}
		if (!press.moved) return;
		if (motion.held()) return motion.carry(now);
		motion.wake();
		camera.pan(now.x - last.x, now.y - last.y);
	});
	const up = (e) => {
		pointers.delete(e.pointerId);
		if (pointers.size < 2) pinch = null;
		if (press && !press.moved && e.type === "pointerup") {
			if (press.star >= 0) choice.choose(press.star);
			else if (choice.chosen()) choice.unchoose();
		}
		if (motion.held()) {
			choice.settle(); // the faded stars come back up
			motion.drop();
		}
		press = null;
		el.classList.remove("constellation--dragging");
	};
	svg.addEventListener("pointerup", up);
	svg.addEventListener("pointercancel", up);
	svg.addEventListener(
		"wheel",
		(e) => {
			e.preventDefault();
			camera.wheel(e.deltaY, e.clientX, e.clientY);
			motion.wake();
		},
		{ passive: false },
	);
	stars.addEventListener("keydown", (e) => {
		const s = e.target.closest("[data-star]");
		if (s && (e.key === "Enter" || e.key === " ")) {
			e.preventDefault();
			choice.choose(Number(s.dataset.star));
		}
	});
}
