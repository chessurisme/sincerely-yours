// Pull to sync: the star that follows the finger.
import { home } from "../elements.js";

export const pull = { startY: 0, startX: 0, dist: 0, active: false, busy: false };
export const PULL_MAX = 110;
export const PULL_TRIGGER = 70;
export const PULL_HOLD = 56; // where the star rests while syncing

export function setPull(px) {
	home.style.setProperty("--pull", px + "px");
	home.style.setProperty("--pull-p", String(Math.min(1, px / PULL_TRIGGER)));
}

export function releasePull(to) {
	home.classList.add("home--pull-release");
	setPull(to);
	if (!to) setTimeout(() => home.classList.remove("home--pull-release"), 550);
}
