// A mouse, fingers or a key on the map: dragging a star, moving the sky, zooming, choosing.
export function wireHands(el, { canvas, buttons, starAt }, nodes, camera, motion, choice) {
	const pointers = new Map();
	let press = null; // { star, x, y, moved }
	let pinch = null;
	const under = (e) => starAt(e.clientX - camera.screen.left, e.clientY - camera.screen.top, camera);
	canvas.addEventListener("pointermove", (e) => {
		if (motion.held() || pointers.size || e.pointerType !== "mouse") return;
		const star = under(e);
		if (star >= 0) choice.highlight(star);
		else choice.settle();
	});
	canvas.addEventListener("pointerleave", () => { if (!motion.held()) choice.settle(); });

	canvas.addEventListener("pointerdown", (e) => {
		canvas.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: camera.view.k };
			motion.hold(null);
			press = null;
			return;
		}
		press = { star: under(e), x: e.clientX, y: e.clientY, moved: false };
	});
	canvas.addEventListener("pointermove", (e) => {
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
	canvas.addEventListener("pointerup", up);
	canvas.addEventListener("pointercancel", up);
	canvas.addEventListener(
		"wheel",
		(e) => {
			e.preventDefault();
			camera.wheel(e.deltaY, e.clientX, e.clientY);
			motion.wake();
		},
		{ passive: false },
	);
	// The keyboard's stars: one reached with Tab lights up, and is brought into view.
	const starOf = (e) => Number(e.target.dataset.star);
	buttons.addEventListener("focusin", (e) => {
		choice.highlight(starOf(e));
		camera.reveal(nodes[starOf(e)]);
		motion.wake();
	});
	buttons.addEventListener("focusout", () => choice.settle());
	buttons.addEventListener("click", (e) => {
		if (e.target.dataset.star) choice.choose(starOf(e));
	});
}
