// Back and Forward at the start of the tabs (views/strip.js draws them), and
// Alt+Left and Alt+Right anywhere but where words are typed. They step through
// the app's own history, as the browser's buttons do, and the router follows
// (a step can bring another tab to the front: strip.js: restoreHistoryTab).
// Each is off when there is nowhere to go. The Navigation API knows that, and
// never counts pages before the app; without it, both stay on.
import { markHistory } from "../views/strip.js";

const nav = globalThis.navigation;

function step(way) {
	if (way === "back" ? !canBack() : !canForward()) return;
	if (way === "back") history.back();
	else history.forward();
}

const canBack = () => (nav ? nav.canGoBack : history.length > 1);
const canForward = () => (nav ? nav.canGoForward : true);

const mark = () => markHistory(canBack(), canForward());

// Alt+Left in a text box moves the cursor (by a word on a Mac), so it is left alone there.
const typing = (el) => !!el?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable='false'])");

export function initHistoryNav(strip) {
	strip.addEventListener("click", (e) => {
		const btn = e.target.closest("[data-history]");
		if (btn) step(btn.dataset.history);
	});
	addEventListener("keydown", (e) => {
		if (e.defaultPrevented || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
		if (typing(e.target)) return;
		// The browser would also step on its own (on Windows and Linux): one step, not two.
		e.preventDefault();
		step(e.key === "ArrowLeft" ? "back" : "forward");
	});
	if (nav) nav.addEventListener("currententrychange", mark);
	else addEventListener("popstate", mark);
	addEventListener("hashchange", mark);
	addEventListener("pageshow", mark);
	mark();
}
