// A dialog temporarily owns keyboard focus. On a computer the side panel and
// the tabs ([data-beside]) sit beside an open card, not under it, so they stay
// in reach.
//
// What is behind is not made inert: inert changes the style of every element
// under it, and #app holds thousands (the cards, the pages), so
// opening and closing a card each made the browser style the whole app again.
// The dialog covers what is behind (a tap can't reach it), aria-modal keeps
// screen readers in it, and focus that lands behind it (Shift+Tab from the
// address bar, say) is brought back in.
import { computer } from "./media-queries.js";

export function trapFocus(root, { active = () => true } = {}) {
	const behind = new Set();
	const beside = computer.matches;
	for (const child of document.body.children) {
		if (child === root || child.contains(root) || child.hidden || ["sheet", "sheet-backdrop", "toast"].includes(child.id)) continue;
		if (beside && child.hasAttribute("data-beside")) continue;
		behind.add(child);
	}
	const reachable = () => [...root.querySelectorAll('button,a[href],input,textarea,select,[tabindex],[contenteditable="true"]')].filter((node) => node.tabIndex >= 0 && !node.disabled && !node.closest("[inert]") && node.getClientRects().length && getComputedStyle(node).visibility !== "hidden");
	const key = (e) => {
		if (e.key !== "Tab" || !active()) return;
		const items = reachable();
		const first = items[0] || root, last = items.at(-1) || root;
		if (!items.length || (e.shiftKey && document.activeElement === first) || (!e.shiftKey && document.activeElement === last)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
	};
	const guard = (e) => {
		if (!active()) return;
		const t = e.target;
		if (!(t instanceof Node) || root.contains(t)) return;
		for (const child of behind) if (child.contains(t)) {
			(reachable()[0] || root).focus({ preventScroll: true });
			return;
		}
	};
	root.addEventListener("keydown", key);
	document.addEventListener("focusin", guard, true);
	return () => { root.removeEventListener("keydown", key); document.removeEventListener("focusin", guard, true); };
}
