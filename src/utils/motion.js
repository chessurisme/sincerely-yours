// The app's motion helpers: the parts of the animation rules (base/motion.css)
// that need script. Every helper does nothing, or the plain end state, when
// the system asks for reduced motion.

// Outside a browser (the tests), there's no motion to reduce.
export const reduceMotion = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: true };

export const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)"; // entrances and exits
export const EASE_IN_OUT = "cubic-bezier(0.645, 0.045, 0.355, 1)"; // moves on screen
export const STAGGER_MS = 30;
export const MENU_MS = 200; // dropdowns: 150–250ms
/** An exit takes 20% less time than the entrance it undoes. */
export const exitMs = (ms) => Math.round(ms * 0.8);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Point a popover's transform-origin at the trigger that opened it, so it
 * grows out of the trigger and shrinks back into it (rules 11 and 12).
 * Call it once the popover is placed.
 */
export function originFrom(pop, trigger) {
	if (!pop || !trigger) return;
	const t = trigger.getBoundingClientRect();
	const p = pop.getBoundingClientRect();
	if (!p.width || !p.height) return;
	const x = clamp(t.left + t.width / 2 - p.left, 0, p.width);
	const y = clamp(t.top + t.height / 2 - p.top, 0, p.height);
	pop.style.transformOrigin = `${Math.round(x)}px ${Math.round(y)}px`;
}

/**
 * Close a popover by shrinking it back into its trigger, then run `done`
 * (which should hide or remove it). The exit is 20% shorter than the entrance.
 */
export function popOut(pop, done, ms = MENU_MS) {
	if (!pop || reduceMotion.matches || !pop.isConnected || !pop.getClientRects().length) {
		done?.();
		return;
	}
	const a = pop.animate(
		[
			{ scale: 1, opacity: 1 },
			{ scale: 0.95, opacity: 0 },
		],
		{ duration: exitMs(ms), easing: EASE_OUT, fill: "forwards" },
	);
	let finished = false;
	const end = () => {
		if (finished) return;
		finished = true;
		done?.();
		a.cancel();
	};
	a.onfinish = end;
	a.oncancel = end;
}

/** Give each child of `list` its place (--i) so `.stagger` rows arrive 30ms apart (rule 3). */
export function stagger(list, cls = "stagger") {
	if (!list) return;
	let i = 0;
	for (const child of list.children) child.style.setProperty("--i", String(i++));
	list.classList.remove(cls);
	if (reduceMotion.matches) return;
	void list.offsetWidth; // restart the rows' animation on a re-render
	list.classList.add(cls);
	// Once everyone has arrived, take the class off so later changes don't replay it.
	clearTimeout(list._staggerDone);
	list._staggerDone = setTimeout(() => list.classList.remove(cls), 400 + Math.min(i, 12) * STAGGER_MS + 200);
}

/** The details inside a panel settle in one by one, just after it opens (rule 6). */
export const settle = (panel) => stagger(panel, "settle");

/** A quick swell to say "that worked" (rule 8). */
export function pulse(el, color) {
	if (!el || reduceMotion.matches) return;
	if (color) el.style.setProperty("--pulse-color", color);
	el.classList.remove("is-pulsing");
	void el.offsetWidth;
	el.classList.add("is-pulsing");
	el.addEventListener("animationend", () => el.classList.remove("is-pulsing"), { once: true });
}

/**
 * Swap the icon inside `host` for `html` (an <svg> or markup that holds
 * one): the old icon blurs out while the new one sharpens in, in the same
 * spot, both at once (rules 16 and 18).
 */
export function swapIcon(host, html) {
	if (!host) return;
	if (reduceMotion.matches || !host.isConnected) {
		host.innerHTML = html;
		return;
	}
	const old = host.querySelector(":scope > .icon-swap") ? host.querySelector(":scope > .icon-swap > .icon-swap__in") : null;
	const before = old ? old.innerHTML : host.innerHTML;
	const stack = document.createElement("span");
	stack.className = "icon-swap";
	stack.setAttribute("aria-hidden", "true");
	const out = document.createElement("span");
	out.className = "icon-swap__out";
	out.innerHTML = before;
	const inn = document.createElement("span");
	inn.className = "icon-swap__in";
	inn.innerHTML = html;
	stack.append(out, inn);
	host.replaceChildren(stack);
	clearTimeout(host._swapDone);
	host._swapDone = setTimeout(() => {
		if (stack.isConnected) host.innerHTML = html;
	}, 260);
}

/** Change the icon a <use> points at, crossfading the two (rule 18). */
export function swapUse(svg, id) {
	if (!svg) return;
	// Still mid-swap from a moment ago: settle that one first.
	const busy = svg.closest(".icon-swap");
	if (busy) {
		const inn = busy.querySelector(".icon-swap__in") || busy.lastElementChild;
		inn.classList.remove("icon-swap__in");
		busy.replaceWith(inn);
		svg = inn;
	}
	const use = svg.querySelector("use");
	if (!use || use.getAttribute("href") === id) return;
	const next = svg.cloneNode(true);
	next.querySelector("use").setAttribute("href", id);
	if (reduceMotion.matches || !svg.isConnected) {
		use.setAttribute("href", id);
		return;
	}
	const host = svg.parentElement;
	const stack = document.createElement("span");
	stack.className = "icon-swap";
	const out = svg.cloneNode(true);
	out.classList.add("icon-swap__out");
	out.setAttribute("aria-hidden", "true");
	next.classList.add("icon-swap__in");
	svg.replaceWith(stack);
	stack.append(out, next);
	setTimeout(() => {
		if (!stack.isConnected) return;
		next.classList.remove("icon-swap__in");
		stack.replaceWith(next);
	}, 260);
	return host;
}

/**
 * Rubber band (rule 19): past the end of what can be dragged, the thing
 * still follows the finger, but less and less the further it goes.
 * `over` is how far past the end the finger is; `size` the room it has.
 */
export function rubberBand(over, size = 300, k = 0.55) {
	if (!over) return 0;
	const sign = Math.sign(over);
	const d = Math.abs(over);
	return sign * (1 - 1 / ((d * k) / size + 1)) * size;
}

/** Clamp `v` to [min, max], rubber-banding whatever lies beyond. */
export function rubberClamp(v, min, max, size) {
	if (v < min) return min + rubberBand(v - min, size);
	if (v > max) return max + rubberBand(v - max, size);
	return v;
}

/**
 * Glide `el` from `from` (a DOMRect of where it was) to where it is now,
 * along a gentle arc rather than a straight line (rule 7), easing in and out
 * since it's already on screen (rule 9).
 */
export function arcFrom(el, from, { duration = 500, lift = 0.18 } = {}) {
	if (!el || !from || reduceMotion.matches) return null;
	const now = el.getBoundingClientRect();
	const dx = from.left - now.left;
	const dy = from.top - now.top;
	const dist = Math.hypot(dx, dy);
	if (dist < 1) return null;
	// The bend: sideways to the path, a share of its length, bowing upward.
	const bend = Math.min(dist * lift, 80);
	let nx = (-dy / dist) * bend;
	let ny = (dx / dist) * bend;
	if (ny > 0) {
		nx = -nx;
		ny = -ny;
	}
	const sx = from.width && now.width ? from.width / now.width : 1;
	const sy = from.height && now.height ? from.height / now.height : 1;
	const steps = 12;
	const frames = [];
	for (let s = 0; s <= steps; s++) {
		const t = s / steps;
		const curve = 4 * t * (1 - t); // 0 → 1 → 0: furthest from the straight line midway
		const x = dx * (1 - t) + nx * curve;
		const y = dy * (1 - t) + ny * curve;
		frames.push({
			transform: `translate(${x}px, ${y}px) scale(${sx + (1 - sx) * t}, ${sy + (1 - sy) * t})`,
			transformOrigin: "0 0",
		});
	}
	return el.animate(frames, { duration, easing: EASE_IN_OUT });
}

/**
 * Move one thing to its new place as the same thing (rule 20), the way a
 * shared layoutId would: the old element and the new one (which `change`
 * returns, or the same element if it returns nothing) share one name for a
 * view transition, and the browser eases one into the other. Without view
 * transitions, the change alone.
 */
export function sharedMove(name, oldEl, change) {
	if (!document.startViewTransition || reduceMotion.matches || !oldEl) {
		change();
		return Promise.resolve();
	}
	let newEl = oldEl;
	oldEl.style.viewTransitionName = name;
	const vt = document.startViewTransition(() => {
		oldEl.style.viewTransitionName = "";
		newEl = change() || oldEl;
		newEl.style.viewTransitionName = name;
	});
	return vt.finished.finally(() => {
		oldEl.style.viewTransitionName = "";
		newEl.style.viewTransitionName = "";
	});
}

/**
 * A change revealed through a growing circle from (x, y) (rule 17): used for
 * colour changes such as the theme, so the new colours wipe over the old.
 */
// Where the last press was: masked reveals grow from there.
const lastPress = { x: null, y: null };

export function maskedSwap(change, x = lastPress.x, y = lastPress.y) {
	if (!document.startViewTransition || reduceMotion.matches) {
		change();
		return;
	}
	const root = document.documentElement;
	root.style.setProperty("--vt-x", x == null ? "50%" : `${x}px`);
	root.style.setProperty("--vt-y", y == null ? "50%" : `${y}px`);
	root.classList.add("vt-mask");
	const vt = document.startViewTransition(change);
	vt.finished.finally(() => root.classList.remove("vt-mask"));
}

/**
 * One pill behind the selected tab of `bar`, slid from tab to tab (rule 20:
 * the same thing moved), easing in and out (rule 9). Call it whenever the
 * selection changes; the first call places it without moving.
 */
export function slidePill(bar, selector = '[aria-selected="true"]') {
	if (!bar) return;
	let pill = bar.querySelector(":scope > .slide-pill");
	const fresh = !pill;
	if (fresh) {
		pill = document.createElement("span");
		pill.className = "slide-pill";
		pill.setAttribute("aria-hidden", "true");
		bar.prepend(pill);
		bar.classList.add("has-slide-pill");
		// Shown, hidden or resized (a tab appears, the text grows): follow it.
		if (window.ResizeObserver) new ResizeObserver(() => slidePill(bar, selector)).observe(bar);
	}
	const on = bar.querySelector(selector);
	if (!on || !on.offsetWidth) {
		pill.style.opacity = "0";
		return;
	}
	if (fresh) pill.style.transition = "none";
	pill.style.opacity = "1";
	pill.style.width = `${on.offsetWidth}px`;
	pill.style.height = `${on.offsetHeight}px`;
	pill.style.translate = `${on.offsetLeft}px ${on.offsetTop}px`;
	if (fresh) {
		void pill.offsetWidth;
		pill.style.transition = "";
	}
}

/**
 * Switches (role="switch") stretch their knob 12% along the way as they
 * slide (rule 5); added for one run whenever one is pressed.
 */
function stretchKnob(e) {
	const sw = e.target.closest('[role="switch"], .pm-table-menu__switch');
	if (!sw || sw.disabled || reduceMotion.matches) return;
	sw.classList.remove("knob-stretch");
	void sw.offsetWidth;
	sw.classList.add("knob-stretch");
	clearTimeout(sw._knob);
	sw._knob = setTimeout(() => sw.classList.remove("knob-stretch"), 400);
}

export function initMotion() {
	document.addEventListener("click", stretchKnob, true);
	document.addEventListener(
		"pointerdown",
		(e) => {
			lastPress.x = e.clientX;
			lastPress.y = e.clientY;
		},
		{ capture: true, passive: true },
	);
}

// Endless motion held still while it can't be seen: home behind an open card,
// a closed page off the screen. Running there kept a tab busy nearly all the
// time. Only endless animations are held (a fade that ends is left to end, or
// it would wait half done), and only the ones held here are let go again, so
// one meant to start paused (a record's spin) stays as its CSS says.
const held = new Map(); // element -> the animations held in it

/** Holds (`on`) or lets go of the endless animations in `el` and below. */
export function holdEndless(el, on) {
	if (!el || typeof el.getAnimations !== "function") return;
	if (on) {
		const now = el.getAnimations({ subtree: true }).filter((a) => a.playState === "running" && a.effect?.getComputedTiming?.().iterations === Infinity);
		if (!now.length) return;
		now.forEach((a) => a.pause());
		held.set(el, new Set([...(held.get(el) || []), ...now]));
	} else {
		for (const a of held.get(el) || []) if (a.playState === "paused") a.play();
		held.delete(el);
	}
}
